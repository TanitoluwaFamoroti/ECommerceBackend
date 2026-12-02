// server/src/routes/product.routes.js
import { Router } from 'express';
import * as productController from '../controllers/product.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import {
  createProductSchema,
  updateProductSchema,
  productIdSchema,
} from '../validators/product.validators.js';

const router = Router();

// Public
router.get('/', productController.list);
router.get('/:slug', productController.getBySlug);

// Admin only
router.post(
  '/',
  requireAuth,
  requireRole('admin'),
  validate(createProductSchema),
  productController.create
);
router.put(
  '/:id',
  requireAuth,
  requireRole('admin'),
  validate(updateProductSchema),
  productController.update
);
router.delete(
  '/:id',
  requireAuth,
  requireRole('admin'),
  validate(productIdSchema),
  productController.remove
);

export default router;