// server/src/services/products.service.js
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';

// Fields an admin is allowed to set. Anything else in req.body is ignored,
// which prevents mass-assignment (e.g. someone sending { _id, createdAt }).
const WRITABLE_FIELDS = [
  'name',
  'description',
  'price', // integer cents
  'images',
  'category',
  'stock',
  'variants',
];

const SORT_OPTIONS = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  price_asc: { price: 1 },
  price_desc: { price: -1 },
  name: { name: 1 },
};

const MAX_LIMIT = 100;

const pick = (obj = {}, keys) =>
  Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

const assertValidId = (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid product id');
  }
};

const validatePriceRange = (minPrice, maxPrice) => {
  const values = { minPrice, maxPrice };

  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
      throw new ApiError(400, `${name} must be a non-negative integer number of cents`);
    }
  }

  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw new ApiError(400, 'minPrice cannot be greater than maxPrice');
  }
};

const slugify = (text) =>
  text
    .toString()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

// Generates a slug that doesn't collide with an existing product.
// `excludeId` lets an update keep its own slug.
const generateUniqueSlug = async (name, excludeId = null) => {
  const base = slugify(name) || 'product';
  let slug = base;
  let suffix = 1;

  // eslint-disable-next-line no-await-in-loop
  while (
    await Product.exists({
      slug,
      ...(excludeId && { _id: { $ne: excludeId } }),
    })
  ) {
    suffix += 1;
    slug = `${base}-${suffix}`;
  }
  return slug;
};

/**
 * List products with pagination, filtering, sorting and text search.
 * Returns { items, page, limit, total, totalPages }.
 */
export const listProducts = async ({
  page = 1,
  limit = 20,
  category,
  sort = 'newest',
  search,
  minPrice,
  maxPrice,
  inStock,
} = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || 20));

  const filter = {};

  if (category) filter.category = category;

  if (minPrice !== undefined || maxPrice !== undefined) {
    validatePriceRange(minPrice, maxPrice);
    filter.price = filter.price || {};
    if (minPrice !== undefined && Number.isFinite(Number(minPrice))) filter.price.$gte = Number(minPrice);
    if (maxPrice !== undefined && Number.isFinite(Number(maxPrice))) filter.price.$lte = Number(maxPrice);
  }

  if (inStock === true || inStock === 'true') filter.stock = { $gt: 0 };

  if (search) filter.$text = { $search: String(search) };

  const sortBy = SORT_OPTIONS[sort] || SORT_OPTIONS.newest;

  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort(sortBy)
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    Product.countDocuments(filter),
  ]);

  return {
    items,
    page: safePage,
    limit: safeLimit,
    total,
    totalPages: Math.ceil(total / safeLimit),
  };
};

export const getProductBySlug = async (slug) => {
  const product = await Product.findOne({ slug }).lean();
  if (!product) throw new ApiError(404, 'Product not found');
  return product;
};

export const getProductById = async (id) => {
  assertValidId(id);
  const product = await Product.findById(id).lean();
  if (!product) throw new ApiError(404, 'Product not found');
  return product;
};

export const createProduct = async (data) => {
  const fields = pick(data, WRITABLE_FIELDS);
  fields.slug = await generateUniqueSlug(fields.name);

  try {
    return await Product.create(fields);
  } catch (err) {
    // Two requests can pass the uniqueness check at the same moment;
    // the unique index on `slug` is the real guard.
    if (err.code === 11000) {
      throw new ApiError(409, 'A product with this name already exists');
    }
    throw err;
  }
};

export const updateProduct = async (id, data) => {
  assertValidId(id);
  const updates = pick(data, WRITABLE_FIELDS);

  if (updates.name) {
    updates.slug = await generateUniqueSlug(updates.name, id);
  }

  try {
    const product = await Product.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );
    if (!product) throw new ApiError(404, 'Product not found');
    return product;
  } catch (err) {
    if (err.code === 11000) {
      throw new ApiError(409, 'A product with this name already exists');
    }
    throw err;
  }
};

export const deleteProduct = async (id) => {
  assertValidId(id);
  const product = await Product.findByIdAndDelete(id);
  if (!product) throw new ApiError(404, 'Product not found');
};

/**
 * Atomically reserve stock. The `stock: { $gte: qty }` condition and the
 * decrement happen in one operation, so two buyers can't take the last item.
 * Pass a Mongoose `session` when calling inside a transaction.
 */
export const reserveStock = async (productId, quantity, session = null) => {
  assertValidId(productId);

  const product = await Product.findOneAndUpdate(
    { _id: productId, stock: { $gte: quantity } },
    { $inc: { stock: -quantity } },
    { returnDocument: 'after', session }
  );

  if (!product) {
    // Distinguish "doesn't exist" from "not enough stock"
    const exists = await Product.exists({ _id: productId }).session(session);
    throw new ApiError(
      exists ? 409 : 404,
      exists ? 'Insufficient stock' : 'Product not found'
    );
  }
  return product;
};

/** Return stock, e.g. when an order is cancelled or payment fails. */
export const releaseStock = async (productId, quantity, session = null) => {
  assertValidId(productId);
  await Product.updateOne(
    { _id: productId },
    { $inc: { stock: quantity } },
    { session }
  );
};