// server/src/controllers/product.controller.js
import * as productService from '../services/products.service.js';

// Query strings arrive as text. Convert to a number, or undefined if absent/invalid.
const toNumber = (value) => {
  if (value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

export const list = async (req, res) => {
  const { page, limit, category, sort, q, minPrice, maxPrice, inStock } = req.query;

  const result = await productService.listProducts({
    page: toNumber(page),
    limit: toNumber(limit),
    category,
    sort,
    search: q,
    minPrice: toNumber(minPrice),
    maxPrice: toNumber(maxPrice),
    inStock,
  });

  res.json(result);
};

export const getBySlug = async (req, res) => {
  const product = await productService.getProductBySlug(req.params.slug);
  res.json({ product });
};

export const create = async (req, res) => {
  const product = await productService.createProduct(req.body);
  res.status(201).json({ product });
};

export const update = async (req, res) => {
  const product = await productService.updateProduct(req.params.id, req.body);
  res.json({ product });
};

export const remove = async (req, res) => {
  await productService.deleteProduct(req.params.id);
  res.status(204).send();
};