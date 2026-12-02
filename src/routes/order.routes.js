// server/src/routes/order.routes.js
import { Router } from 'express';
import * as orderController from '../controllers/order.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import {
  createOrderSchema,
  orderIdSchema,
  updateStatusSchema,
} from '../validators/order.validators.js';

const router = Router();

// Every order route needs a logged-in user
router.use(requireAuth);

// Customer
router.post('/', validate(createOrderSchema), orderController.create);
router.get('/', orderController.listMine);

// Admin list. Must be defined BEFORE '/:id', or "admin" would be read as an id.
router.get('/admin', requireRole('admin'), orderController.listAll);

router.get('/:id', validate(orderIdSchema), orderController.getOne);
router.post('/:id/cancel', validate(orderIdSchema), orderController.cancel);

// Admin fulfilment
router.patch(
  '/:id/status',
  requireRole('admin'),
  validate(updateStatusSchema),
  orderController.updateStatus
);

export default router;