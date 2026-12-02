// server/src/models/Order.js
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ORDER_STATUS = Object.freeze({
  PENDING: 'pending', // created, stock reserved, awaiting payment
  PAID: 'paid',
  PROCESSING: 'processing',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

// A snapshot of the product at purchase time. Prices and names change later,
// but past orders must keep showing what the customer actually bought.
const orderItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    slug: { type: String },
    image: { type: String },
    unitPrice: { type: Number, required: true, min: 0 }, // integer cents
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 }, // unitPrice * quantity
  },
  { _id: false }
);

// Copied from the form at checkout, not referenced from the user's saved addresses
const shippingAddressSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    line1: { type: String, required: true, trim: true },
    line2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, trim: true },
    postalCode: { type: String, trim: true },
    country: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const orderSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: {
      type: [orderItemSchema],
      validate: [(items) => items.length > 0, 'An order needs at least one item'],
    },
    shippingAddress: { type: shippingAddressSchema, required: true },

    // All amounts are integer cents
    pricing: {
      subtotal: { type: Number, required: true, min: 0 },
      shipping: { type: Number, required: true, min: 0 },
      tax: { type: Number, required: true, min: 0 },
      total: { type: Number, required: true, min: 0 },
    },
    currency: { type: String, default: 'usd', lowercase: true },

    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.PENDING,
      index: true,
    },

    payment: {
      provider: { type: String }, // e.g. 'flutterwave'
      reference: { type: String }, // our tx_ref for the latest payment attempt
      transactionId: { type: String }, // provider's id for the payment that settled the order
    },

    paidAt: Date,
    shippedAt: Date,
    deliveredAt: Date,
    cancelledAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// "My orders, newest first" and the admin list filtered by status
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
// Look up an order from a payment reference
orderSchema.index({ 'payment.reference': 1 }, { sparse: true });

const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);

export default Order;