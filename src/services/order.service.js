// server/src/services/order.service.js
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import Order, { ORDER_STATUS } from '../models/Order.js';
import * as productService from './products.service.js';
import { ApiError } from '../utils/ApiError.js';

/* ------------------------------ Pricing ------------------------------ */
// Adjust these to your business. All amounts are integer cents.
const TAX_RATE = 0; // e.g. 0.075 for 7.5%
const FLAT_SHIPPING = 1000; // $10.00
const FREE_SHIPPING_THRESHOLD = 10000; // free shipping at $100.00 or more
const MAX_QUANTITY_PER_PRODUCT = 99;

/**
 * Pure function (no database), so it is easy to unit test.
 * Takes lines like { unitPrice, quantity } and returns the order totals.
 */
export const calculateTotals = (lines) => {
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : FLAT_SHIPPING;
  const tax = Math.round(subtotal * TAX_RATE);
  return { subtotal, shipping, tax, total: subtotal + shipping + tax };
};

/* ------------------------------ Helpers ------------------------------ */

// Combine duplicate products and sort by id. Sorting means concurrent orders
// lock products in the same order, which avoids write-conflict retries.
const mergeItems = (items) => {
  const quantities = new Map();
  for (const { productId, quantity } of items) {
    const key = String(productId);
    quantities.set(key, (quantities.get(key) || 0) + quantity);
  }

  return [...quantities.entries()]
    .map(([productId, quantity]) => {
      if (quantity > MAX_QUANTITY_PER_PRODUCT) {
        throw new ApiError(400, `You can order at most ${MAX_QUANTITY_PER_PRODUCT} of one product`);
      }
      return { productId, quantity };
    })
    .sort((a, b) => a.productId.localeCompare(b.productId));
};

const paginate = ({ page, limit }) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
  return { page: safePage, limit: safeLimit, skip: (safePage - 1) * safeLimit };
};

const pageResult = (items, total, { page, limit }) => ({
  items,
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

const findOrderOrThrow = async (orderId) => {
  if (!mongoose.isValidObjectId(orderId)) throw new ApiError(404, 'Order not found');
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
};

/* ------------------------------ Checkout ------------------------------ */

/**
 * Create an order. Everything happens in ONE transaction: if any product is
 * missing or out of stock, no stock is taken and no order is saved.
 *
 * Prices come from the database (via the product returned by reserveStock),
 * never from the client.
 */
export const createOrder = async ({ userId, items, shippingAddress }) => {
  const merged = mergeItems(items);
  if (merged.length === 0) throw new ApiError(400, 'Your cart is empty');

  // connection.transaction() retries on transient errors, so the callback
  // must not have side effects outside the session.
  return mongoose.connection.transaction(async (session) => {
    const lines = [];

    for (const { productId, quantity } of merged) {
      // Atomically checks stock and decrements it. Returns the updated product.
      const product = await productService.reserveStock(productId, quantity, session);

      lines.push({
        product: product._id,
        name: product.name,
        slug: product.slug,
        image: product.images?.[0]?.url,
        unitPrice: product.price,
        quantity,
        lineTotal: product.price * quantity,
      });
    }

    const pricing = calculateTotals(lines);

    const [order] = await Order.create(
      [
        {
          user: userId,
          items: lines,
          shippingAddress,
          pricing,
          currency: env.CURRENCY.toLowerCase(),
          status: ORDER_STATUS.PENDING,
        },
      ],
      { session }
    );

    return order;
  });
};

/* ------------------------------ Reading ------------------------------ */

export const listOrdersForUser = async (userId, query = {}) => {
  const p = paginate(query);
  const filter = { user: userId };

  const [items, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit),
    Order.countDocuments(filter),
  ]);

  return pageResult(items, total, p);
};

/**
 * Customers can only see their own orders; admins can see any.
 * Someone else's order returns 404 (not 403) so order ids can't be probed.
 */
export const getOrderForUser = async (orderId, user) => {
  const order = await findOrderOrThrow(orderId);

  if (user.role !== 'admin' && order.user.toString() !== user.id) {
    throw new ApiError(404, 'Order not found');
  }
  return order;
};

export const listAllOrders = async ({ status, ...query } = {}) => {
  const p = paginate(query);
  const filter = {};
  if (status && Object.values(ORDER_STATUS).includes(status)) filter.status = status;

  const [items, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(p.skip)
      .limit(p.limit)
      .populate('user', 'name email'),
    Order.countDocuments(filter),
  ]);

  return pageResult(items, total, p);
};

/* ------------------------------ Cancelling ------------------------------ */

/**
 * Cancel an order and put its stock back, in one transaction.
 * Customers can cancel only unpaid (pending) orders. Admins can also cancel
 * paid or processing ones (refunds for those are not automated yet).
 */
export const cancelOrder = async (orderId, user) => {
  const order = await getOrderForUser(orderId, user);

  const cancellable =
    user.role === 'admin'
      ? [ORDER_STATUS.PENDING, ORDER_STATUS.PAID, ORDER_STATUS.PROCESSING]
      : [ORDER_STATUS.PENDING];

  return mongoose.connection.transaction(async (session) => {
    // The status condition makes this atomic: if two cancels race, only one wins,
    // so stock can never be released twice.
    const cancelled = await Order.findOneAndUpdate(
      { _id: order._id, status: { $in: cancellable } },
      { $set: { status: ORDER_STATUS.CANCELLED, cancelledAt: new Date() } },
      { returnDocument: 'after', session }
    );

    if (!cancelled) {
      throw new ApiError(409, 'This order can no longer be cancelled');
    }

    for (const item of cancelled.items) {
      await productService.releaseStock(item.product, item.quantity, session);
    }

    return cancelled;
  });
};

/* ------------------------------ Admin: fulfilment ------------------------------ */

// Which current statuses may move to each new status
const ALLOWED_TRANSITIONS = {
  [ORDER_STATUS.PROCESSING]: [ORDER_STATUS.PAID],
  [ORDER_STATUS.SHIPPED]: [ORDER_STATUS.PROCESSING],
  [ORDER_STATUS.DELIVERED]: [ORDER_STATUS.SHIPPED],
};

const TIMESTAMP_FIELD = {
  [ORDER_STATUS.SHIPPED]: 'shippedAt',
  [ORDER_STATUS.DELIVERED]: 'deliveredAt',
};

export const updateOrderStatus = async (orderId, nextStatus) => {
  const allowedFrom = ALLOWED_TRANSITIONS[nextStatus];
  if (!allowedFrom) throw new ApiError(400, `Cannot set status to "${nextStatus}"`);
  if (!mongoose.isValidObjectId(orderId)) throw new ApiError(404, 'Order not found');

  const $set = { status: nextStatus };
  if (TIMESTAMP_FIELD[nextStatus]) $set[TIMESTAMP_FIELD[nextStatus]] = new Date();

  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: { $in: allowedFrom } },
    { $set },
    { returnDocument: 'after' }
  );

  if (!order) {
    const exists = await Order.exists({ _id: orderId });
    throw new ApiError(
      exists ? 409 : 404,
      exists ? `Order cannot move to "${nextStatus}" from its current status` : 'Order not found'
    );
  }
  return order;
};

/* ------------------------------ Payments ------------------------------ */

/**
 * Called once a payment has been verified with the provider. Safe to call more
 * than once for the same payment: only a pending order is changed, and repeats
 * just return the order as it already is.
 */
export const markOrderPaid = async (orderId, { provider, reference, transactionId }) => {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: ORDER_STATUS.PENDING },
    {
      $set: {
        status: ORDER_STATUS.PAID,
        paidAt: new Date(),
        'payment.provider': provider,
        'payment.reference': reference,
        'payment.transactionId': transactionId,
      },
    },
    { returnDocument: 'after' }
  );
  if (order) return order;

  // Not pending: already processed (fine), or cancelled before the payment
  // arrived. The caller compares payment.transactionId to tell which.
  return findOrderOrThrow(orderId);
};

/* ------------------------------ Used by the payment service ------------------------------ */

// Look up an order without any user check (webhooks have no logged-in user)
export const getOrderById = (orderId) => findOrderOrThrow(orderId);

// Remember which payment belongs to this order. Only applies while still pending.
export const attachPaymentReference = async (orderId, { provider, reference }) => {
  await Order.updateOne(
    { _id: orderId, status: ORDER_STATUS.PENDING },
    { $set: { 'payment.provider': provider, 'payment.reference': reference } }
  );
};