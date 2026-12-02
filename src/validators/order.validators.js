// server/src/validators/order.validators.js
import { z } from 'zod';

const orderItemSchema = z.object({
  productId: z.string().min(1, 'productId is required'),
  quantity: z.number().int('Quantity must be a whole number').min(1).max(99),
});

const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(100),
  phone: z.string().trim().max(30).optional(),
  line1: z.string().trim().min(1, 'Address is required').max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1, 'City is required').max(100),
  state: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().min(2, 'Country is required').max(100),
});

// Note there are no price or total fields: the server calculates them.
// Unknown keys are stripped, so a client can't send its own prices.
export const createOrderSchema = z.object({
  body: z.object({
    items: z.array(orderItemSchema).min(1, 'Your cart is empty').max(50),
    shippingAddress: shippingAddressSchema,
  }),
});

export const orderIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

// Only the fulfilment steps an admin may set by hand.
// "paid" comes from the payment webhook, "cancelled" from the cancel endpoint.
export const updateStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    status: z.enum(['processing', 'shipped', 'delivered']),
  }),
});