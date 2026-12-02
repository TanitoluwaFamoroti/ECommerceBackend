// server/src/routes/payment.routes.js
import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  initializePaymentSchema,
  verifyPaymentSchema,
} from '../validators/payment.validators.js';

const router = Router();

// POST /api/payments/initialize { orderId } -> { paymentUrl, reference, ... }
router.post(
  '/initialize',
  requireAuth,
  validate(initializePaymentSchema),
  paymentController.initialize
);

// POST /api/payments/verify { transactionId } -> { paid, transactionStatus, order }
router.post('/verify', requireAuth, validate(verifyPaymentSchema), paymentController.verify);

// The webhook is not here: app.js mounts it directly so the API rate limiter
// doesn't throttle Flutterwave's servers.

export default router;