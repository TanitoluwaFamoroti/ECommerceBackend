// server/tests/integration/products.test.js
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../../src/app.js';
import Product from '../../src/models/Product.js';
import { ROLES } from '../../src/models/User.js';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb.js';
import { createAuthedUser, createProduct } from '../helpers/factories.js';

beforeAll(connectTestDb);
beforeEach(clearTestDb);
afterAll(disconnectTestDb);

describe('GET /api/products (public)', () => {
  it('lists products with pagination metadata', async () => {
    for (let i = 0; i < 5; i += 1) await createProduct();

    const res = await request(app).get('/api/products?limit=2&page=2');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body).toMatchObject({ page: 2, limit: 2, total: 5, totalPages: 3 });
  });

  it('caps the page size', async () => {
    const res = await request(app).get('/api/products?limit=100000');
    expect(res.body.limit).toBeLessThanOrEqual(100);
  });

  it('filters by category', async () => {
    await createProduct({ category: 'shoes' });
    await createProduct({ category: 'shoes' });
    await createProduct({ category: 'hats' });

    const res = await request(app).get('/api/products?category=shoes');
    expect(res.body.total).toBe(2);
  });

  it('filters by price range', async () => {
    await createProduct({ price: 500 });
    await createProduct({ price: 1500 });
    await createProduct({ price: 5000 });

    const res = await request(app).get('/api/products?minPrice=1000&maxPrice=2000');
    expect(res.body.items.map((p) => p.price)).toEqual([1500]);
  });

  it('filters to in-stock items only', async () => {
    await createProduct({ stock: 0 });
    await createProduct({ stock: 3 });

    const res = await request(app).get('/api/products?inStock=true');
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].stock).toBe(3);
  });

  it('sorts by price ascending and descending', async () => {
    await createProduct({ price: 3000 });
    await createProduct({ price: 1000 });
    await createProduct({ price: 2000 });

    const asc = await request(app).get('/api/products?sort=price_asc');
    const desc = await request(app).get('/api/products?sort=price_desc');

    expect(asc.body.items.map((p) => p.price)).toEqual([1000, 2000, 3000]);
    expect(desc.body.items.map((p) => p.price)).toEqual([3000, 2000, 1000]);
  });

  it('searches by text', async () => {
    await createProduct({ name: 'Blue Rain Jacket', description: 'Waterproof shell' });
    await createProduct({ name: 'Running Shoes', description: 'Light and fast' });

    const res = await request(app).get('/api/products?q=jacket');
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].name).toBe('Blue Rain Jacket');
  });
});

describe('GET /api/products/:slug', () => {
  it('returns a product by slug', async () => {
    const product = await createProduct({ name: 'Canvas Bag', slug: 'canvas-bag' });
    const res = await request(app).get('/api/products/canvas-bag');

    expect(res.status).toBe(200);
    expect(res.body.product._id).toBe(product.id);
  });

  it('returns 404 for an unknown slug', async () => {
    const res = await request(app).get('/api/products/does-not-exist');
    expect(res.status).toBe(404);
  });
});

describe('admin product management', () => {
  const body = { name: 'Summer Hat', price: 2500, stock: 5 };

  it('blocks anonymous users (401) and customers (403)', async () => {
    const anon = await request(app).post('/api/products').send(body);
    expect(anon.status).toBe(401);

    const { agent } = await createAuthedUser();
    const customer = await agent.post('/api/products').send(body);
    expect(customer.status).toBe(403);
  });

  it('lets an admin create a product with a generated slug', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const res = await agent.post('/api/products').send(body);

    expect(res.status).toBe(201);
    expect(res.body.product.slug).toBe('summer-hat');
    expect(res.body.product.price).toBe(2500);
  });

  it('keeps slugs unique when names collide', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    await agent.post('/api/products').send(body);
    const second = await agent.post('/api/products').send(body);

    expect(second.status).toBe(201);
    expect(second.body.product.slug).toBe('summer-hat-2');
  });

  it('ignores a slug or id supplied by the client', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const forcedId = new mongoose.Types.ObjectId().toString();
    const res = await agent
      .post('/api/products')
      .send({ ...body, slug: 'hacked', _id: forcedId });

    expect(res.body.product.slug).toBe('summer-hat');
    expect(res.body.product._id).not.toBe(forcedId);
  });

  it('rejects a fractional price and a missing name', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });

    const fractional = await agent.post('/api/products').send({ ...body, price: 19.99 });
    expect(fractional.status).toBe(400);
    expect(fractional.body.details.some((d) => d.field === 'body.price')).toBe(true);

    const noName = await agent.post('/api/products').send({ price: 1000 });
    expect(noName.status).toBe(400);
  });

  it('rejects a negative stock level', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const res = await agent.post('/api/products').send({ ...body, stock: -1 });
    expect(res.status).toBe(400);
  });

  it('updates only the fields provided', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct({ name: 'Old Name', price: 1000 });

    const res = await agent.put(`/api/products/${product.id}`).send({ price: 2500 });

    expect(res.status).toBe(200);
    expect(res.body.product.price).toBe(2500);
    expect(res.body.product.name).toBe('Old Name');
  });

  it('regenerates the slug when the name changes', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct({ name: 'Old Name', slug: 'old-name' });

    const res = await agent.put(`/api/products/${product.id}`).send({ name: 'Brand New Name' });
    expect(res.body.product.slug).toBe('brand-new-name');
  });

  it('rejects an empty update, a bad id, and an unknown product', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct();

    const empty = await agent.put(`/api/products/${product.id}`).send({});
    expect(empty.status).toBe(400);

    const badId = await agent.put('/api/products/not-an-id').send({ price: 100 });
    expect(badId.status).toBe(400);

    const missing = await agent
      .put(`/api/products/${new mongoose.Types.ObjectId()}`)
      .send({ price: 100 });
    expect(missing.status).toBe(404);
  });

  it('deletes a product', async () => {
    const { agent } = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct({ slug: 'to-delete' });

    const res = await agent.delete(`/api/products/${product.id}`);
    expect(res.status).toBe(204);

    expect(await Product.countDocuments()).toBe(0);
    const after = await request(app).get('/api/products/to-delete');
    expect(after.status).toBe(404);
  });

  it('forbids customers from updating or deleting', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct();

    expect((await agent.put(`/api/products/${product.id}`).send({ price: 1 })).status).toBe(403);
    expect((await agent.delete(`/api/products/${product.id}`)).status).toBe(403);
  });
});