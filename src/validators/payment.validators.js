// server/src/validators/payment.validators.js
import { z } from 'zod';

export const initializePaymentSchema = z.object({
  body: z.object({
    orderId: z.string().min(1, 'orderId is required'),
  }),
});

export const verifyPaymentSchema = z.object({
  body: z.object({
    // Flutterwave's transaction_id query parameter from the redirect (numeric)
    transactionId: z.coerce.string().trim().regex(/^\d+$/, 'Invalid transaction id'),
  }),
});