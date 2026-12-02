// server/src/services/payment.service.js
import crypto from 'crypto';
import { env } from '../config/env.js';
import { flwRequest } from '../config/flutterwave.js';
import User from '../models/User.js';
import { ORDER_STATUS } from '../models/Order.js';
import * as orderService from './order.service.js';
import { ApiError } from '../utils/ApiError.js';

/* ------------------------------ Helpers ------------------------------ */

// Our database stores integer minor units (cents/kobo). Flutterwave works in
// major units (e.g. 19.99). Both conversions assume a 2-decimal currency.
const toMajor = (minor) => minor / 100;
const toMinor = (major) => Math.round(Number(major) * 100);

// The reference carries the order id, so a payment can always be traced to its order
const makeReference = (orderId) => `ord-${orderId}-${crypto.randomBytes(6).toString('hex')}`;

const REFERENCE_PATTERN = /^ord-([a-f0-9]{24})-[a-z0-9]+$/i;
const orderIdFromReference = (reference) => REFERENCE_PATTERN.exec(String(reference))?.[1] ?? null;

/* ------------------------------ Starting a payment ------------------------------ */

/**
 * Create a Flutterwave hosted checkout link for one of the user's pending orders.
 * The amount is the server-calculated order total, never anything from the client.
 */
export const initializePayment = async (orderId, user) => {
  const order = await orderService.getOrderForUser(orderId, user);

  // Only the buyer pays for their own order
  if (order.user.toString() !== user.id) throw new ApiError(404, 'Order not found');
  if (order.status !== ORDER_STATUS.PENDING) {
    throw new ApiError(409, 'This order is not awaiting payment');
  }

  const customer = await User.findById(user.id).select('name email');
  if (!customer) throw new ApiError(404, 'User not found');

  // A fresh reference per attempt: Flutterwave needs each one to be unique
  const reference = makeReference(order.id);

  const response = await flwRequest('POST', '/payments', {
    tx_ref: reference,
    amount: toMajor(order.pricing.total),
    currency: order.currency.toUpperCase(),
    redirect_url: `${env.CLIENT_URL}/checkout/complete`,
    customer: { email: customer.email, name: customer.name },
    meta: { order_id: order.id, user_id: user.id },
    customizations: { title: 'Order payment' },
  });

  const paymentUrl = response?.data?.link;
  if (!paymentUrl) throw new ApiError(502, 'The payment provider did not return a payment link');

  await orderService.attachPaymentReference(order.id, { provider: 'flutterwave', reference });

  return {
    paymentUrl,
    reference,
    orderId: order.id,
    amount: order.pricing.total,
    currency: order.currency,
  };
};

/* ------------------------------ Confirming a payment ------------------------------ */

/**
 * Ask Flutterwave what really happened to a transaction, check it against our
 * order, and mark the order paid. Used by both the webhook and the /verify
 * endpoint, so the redirect, the webhook, or both can arrive in any order
 * (and repeat) with the same result.
 *
 * `expectedUserId` is set when a customer triggers this, so nobody can settle
 * someone else's order.
 */
export const settleTransaction = async (transactionId, { expectedUserId } = {}) => {
  const response = await flwRequest(
    'GET',
    `/transactions/${encodeURIComponent(transactionId)}/verify`
  );
  const tx = response?.data;

  if (!tx || tx.status !== 'successful') {
    return { settled: false, transactionStatus: tx?.status ?? 'unknown', order: null };
  }

  const orderId = orderIdFromReference(tx.tx_ref);
  if (!orderId) {
    console.warn(`Transaction ${tx.id} has an unrecognised reference "${tx.tx_ref}", ignoring`);
    return { settled: false, transactionStatus: 'unrecognised', order: null };
  }

  let order;
  try {
    order = await orderService.getOrderById(orderId);
  } catch (err) {
    if (err.statusCode === 404) {
      console.error(`Transaction ${tx.id} refers to a missing order ${orderId}`);
      return { settled: false, transactionStatus: 'unrecognised', order: null };
    }
    throw err;
  }

  if (expectedUserId && order.user.toString() !== expectedUserId) {
    throw new ApiError(404, 'Order not found');
  }

  // Never trust the redirect or the webhook body alone: the money Flutterwave
  // confirms must match the order. A mismatch can't be fixed by retrying,
  // so log it for manual review and stop.
  if (
    toMinor(tx.amount) !== order.pricing.total ||
    String(tx.currency).toUpperCase() !== order.currency.toUpperCase()
  ) {
    console.error(
      `AMOUNT MISMATCH for order ${orderId}: paid ${tx.amount} ${tx.currency}, ` +
        `expected ${toMajor(order.pricing.total)} ${order.currency.toUpperCase()}. Needs manual review.`
    );
    return { settled: false, transactionStatus: 'mismatch', order };
  }

  // Idempotent: only a pending order changes; repeats just return it as it is
  const updated = await orderService.markOrderPaid(orderId, {
    provider: 'flutterwave',
    reference: tx.tx_ref,
    transactionId: String(tx.id),
  });

  // If this exact payment isn't the one recorded on the order, the order was
  // cancelled before the money arrived, or it was already paid by another
  // transaction (e.g. the customer used two payment links). Refund this one.
  const isThisPayment = updated.payment?.transactionId === String(tx.id);
  if (!isThisPayment) {
    try {
      await flwRequest('POST', `/transactions/${encodeURIComponent(tx.id)}/refund`, {});
      console.warn(`Refunded transaction ${tx.id}: order ${orderId} is ${updated.status}`);
    } catch (err) {
      // Don't throw: a retry loop won't help. Make it impossible to miss instead.
      console.error(
        `MANUAL REFUND REQUIRED: transaction ${tx.id} for order ${orderId} ` +
          `(order is ${updated.status}): ${err.message}`
      );
    }
    return { settled: false, transactionStatus: 'refunded', order: updated };
  }

  return { settled: true, transactionStatus: 'successful', order: updated };
};

/* ------------------------------ Webhook ------------------------------ */

/**
 * Receives the (already authenticated) webhook body. We only use it as a
 * nudge: the transaction id goes to settleTransaction, which re-checks
 * everything with Flutterwave. Throwing makes the route return 500 so
 * Flutterwave retries.
 */
export const handleWebhookEvent = async (body) => {
  if (body?.event === 'charge.completed' && body.data?.id) {
    // Failed attempts also fire this event; settleTransaction ignores them
    await settleTransaction(body.data.id);
  }
  // Other events: acknowledge and move on
};