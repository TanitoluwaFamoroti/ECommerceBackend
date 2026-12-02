// server/src/validators/product.validators.js
import { z } from 'zod';

// Money is always integer cents
const cents = z.int('Must be a whole number of cents').min(0);
const wholeNumber = z.int().min(0);

const imageSchema = z.object({
  url: z.url(),
  alt: z.string().trim().max(200).optional(),
});

const variantSchema = z.object({
  sku: z.string().trim().max(100).optional(),
  options: z.record(z.string()).optional(), // e.g. { size: 'M', color: 'Blue' }
  price: cents.optional(),
  stock: wholeNumber.optional(),
});

// Unknown keys (like "slug" or "_id") are stripped, so clients can't set them.
const productFields = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z.string().trim().max(5000).optional(),
  price: cents,
  images: z.array(imageSchema).max(10).optional(),
  category: z.string().trim().max(100).optional(),
  stock: wholeNumber.optional(),
  variants: z.array(variantSchema).max(100).optional(),
});

export const createProductSchema = z.object({
  body: productFields,
});

export const updateProductSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: productFields
    .partial()
    .refine((body) => Object.keys(body).length > 0, {
      error: 'Provide at least one field to update',
    }),
});

export const productIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});