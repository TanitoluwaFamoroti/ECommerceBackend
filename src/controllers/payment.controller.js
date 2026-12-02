// server/src/controllers/payment.controller.js
import * as paymentService from '../services/payment.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const initialize = asyncHandler(async (req, res) => {
  const result = await paymentService.initializePayment(req.body.orderId, req.user);
  res.status(201).json(result);
});

// Called by the React "payment complete" page with the transaction_id from the redirect
export const verify = asyncHandler(async (req, res) => {
  const { settled, transactionStatus, order } = await paymentService.settleTransaction(
    req.body.transactionId,
    { expectedUserId: req.user.id }
  );
  res.json({ paid: settled, transactionStatus, order });
});