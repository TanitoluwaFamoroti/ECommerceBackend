// server/tests/integration/orders.test.js
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../../src/app.js';
import Order from '../../src/models/Order.js';
import Product from '../../src/models/Product.js';
import { ROLES } from '../../src/models/User.js';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb.js';
import { createAuthedUser, createProduct, placeOrder, shippingAddress } from '../helpers/factories.js';

beforeAll(connectTestDb);
beforeEach(clearTestDb);
afterAll(disconnectTestDb);

const stockOf = async (product) => (await Product.findById(product.id)).stock;

describe('POST /api/orders', () => {
  it('requires login', async () => {
    const product = await createProduct();
    const res = await request(app)
      .post('/api/orders')
      .send({ items: [{ productId: product.id, quantity: 1 }], shippingAddress });
    expect(res.status).toBe(401);
  });

  it('calculates totals on the server and ignores client-supplied prices', async () => {
    const { user, agent } = await createAuthedUser();
    const product = await createProduct({ price: 1000, stock: 5 });

    const res = await agent.post('/api/orders').send({
      items: [{ productId: product.id, quantity: 2, price: 1, unitPrice: 1 }], // cheating attempt
      shippingAddress,
      total: 1,
    });

    expect(res.status).toBe(201);
    expect(res.body.order.pricing).toEqual({ subtotal: 2000, shipping: 1000, tax: 0, total: 3000 });
    expect(res.body.order.items[0]).toMatchObject({
      name: product.name,
      unitPrice: 1000,
      quantity: 2,
      lineTotal: 2000,
    });
    expect(res.body.order.status).toBe('pending');
    expect(res.body.order.currency).toBe('ngn');
    expect(res.body.order.user).toBe(user.id);
  });

  it('gives free shipping at or above the threshold', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct({ price: 6000, stock: 5 });

    const res = await placeOrder(agent, [{ productId: product.id, quantity: 2 }]);
    expect(res.body.order.pricing).toMatchObject({ subtotal: 12000, shipping: 0, total: 12000 });
  });

  it('reserves stock', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct({ stock: 5 });

    await placeOrder(agent, [{ productId: product.id, quantity: 2 }]);
    expect(await stockOf(product)).toBe(3);
  });

  it('merges duplicate lines for the same product', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct({ stock: 10 });

    const res = await placeOrder(agent, [
      { productId: product.id, quantity: 1 },
      { productId: product.id, quantity: 2 },
    ]);

    expect(res.status).toBe(201);
    expect(res.body.order.items).toHaveLength(1);
    expect(res.body.order.items[0].quantity).toBe(3);
    expect(await stockOf(product)).toBe(7);
  });

  it('keeps the price the customer paid after the product price changes', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct({ price: 1000 });
    const { body } = await placeOrder(agent, [{ productId: product.id, quantity: 1 }]);

    await Product.updateOne({ _id: product._id }, { price: 9999, name: 'Renamed' });

    const res = await agent.get(`/api/orders/${body.order.id}`);
    expect(res.body.order.items[0].unitPrice).toBe(1000);
    expect(res.body.order.items[0].name).toBe(product.name);
  });

  it('rejects insufficient stock with 409 and rolls back everything', async () => {
    const { agent } = await createAuthedUser();
    // ObjectIds increase over time, so "available" is processed first and
    // "scarce" fails second. If the transaction works, "available" is restored.
    const available = await createProduct({ stock: 5 });
    const scarce = await createProduct({ stock: 1 });

    const res = await placeOrder(agent, [
      { productId: available.id, quantity: 2 },
      { productId: scarce.id, quantity: 3 },
    ]);

    expect(res.status).toBe(409);
    expect(await stockOf(available)).toBe(5);
    expect(await stockOf(scarce)).toBe(1);
    expect(await Order.countDocuments()).toBe(0);
  });

  it('returns 404 for a product that does not exist and 400 for a malformed id', async () => {
    const { agent } = await createAuthedUser();

    const missing = await placeOrder(agent, [
      { productId: new mongoose.Types.ObjectId().toString(), quantity: 1 },
    ]);
    expect(missing.status).toBe(404);

    const malformed = await placeOrder(agent, [{ productId: 'not-an-id', quantity: 1 }]);
    expect(malformed.status).toBe(400);
  });

  it('validates the cart and address', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct();
    const item = { productId: product.id, quantity: 1 };

    expect((await placeOrder(agent, [])).status).toBe(400); // empty cart
    expect((await placeOrder(agent, [{ ...item, quantity: 0 }])).status).toBe(400);
    expect((await placeOrder(agent, [{ ...item, quantity: 1.5 }])).status).toBe(400);
    expect((await placeOrder(agent, [{ ...item, quantity: 100 }])).status).toBe(400);

    const noAddress = await agent.post('/api/orders').send({ items: [item] });
    expect(noAddress.status).toBe(400);
  });

  it('never oversells the last item under concurrent orders', async () => {
    const product = await createProduct({ stock: 1 });
    const buyers = await Promise.all(Array.from({ length: 5 }, () => createAuthedUser()));

    const results = await Promise.all(
      buyers.map(({ agent }) => placeOrder(agent, [{ productId: product.id, quantity: 1 }]))
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(4);
    expect(await stockOf(product)).toBe(0);
    expect(await Order.countDocuments()).toBe(1);
  });
});

describe('reading orders', () => {
  it('lists only the current user\'s orders, newest first, paginated', async () => {
    const mine = await createAuthedUser();
    const theirs = await createAuthedUser();
    const product = await createProduct({ stock: 50 });

    const created = [];
    for (let i = 0; i < 3; i += 1) {
      created.push((await placeOrder(mine.agent, [{ productId: product.id, quantity: 1 }])).body.order);
    }
    await placeOrder(theirs.agent, [{ productId: product.id, quantity: 1 }]);

    const res = await mine.agent.get('/api/orders?limit=2');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, totalPages: 2, limit: 2 });
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0].id).toBe(created[2].id); // newest first
  });

  it('shows an order to its owner and an admin, but hides it from others with 404', async () => {
    const owner = await createAuthedUser();
    const stranger = await createAuthedUser();
    const admin = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct();
    const { order } = (await placeOrder(owner.agent, [{ productId: product.id, quantity: 1 }])).body;

    expect((await owner.agent.get(`/api/orders/${order.id}`)).status).toBe(200);
    expect((await admin.agent.get(`/api/orders/${order.id}`)).status).toBe(200);
    expect((await stranger.agent.get(`/api/orders/${order.id}`)).status).toBe(404);
    expect((await owner.agent.get('/api/orders/not-an-id')).status).toBe(404);
  });
});

describe('POST /api/orders/:id/cancel', () => {
  const orderFor = async (agent, product, quantity = 2) =>
    (await placeOrder(agent, [{ productId: product.id, quantity }])).body.order;

  it('cancels a pending order and puts the stock back', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct({ stock: 5 });
    const order = await orderFor(agent, product);
    expect(await stockOf(product)).toBe(3);

    const res = await agent.post(`/api/orders/${order.id}/cancel`);

    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('cancelled');
    expect(await stockOf(product)).toBe(5);
  });

  it('never restores the stock twice', async () => {
    const { agent } = await createAuthedUser();
    const product = await createProduct({ stock: 5 });
    const order = await orderFor(agent, product);

    await agent.post(`/api/orders/${order.id}/cancel`);
    const again = await agent.post(`/api/orders/${order.id}/cancel`);

    expect(again.status).toBe(409);
    expect(await stockOf(product)).toBe(5);
  });

  it('does not let one customer cancel another\'s order', async () => {
    const owner = await createAuthedUser();
    const stranger = await createAuthedUser();
    const product = await createProduct({ stock: 5 });
    const order = await orderFor(owner.agent, product);

    const res = await stranger.agent.post(`/api/orders/${order.id}/cancel`);
    expect(res.status).toBe(404);
    expect(await stockOf(product)).toBe(3);
  });

  it('stops customers cancelling a paid order, but lets an admin', async () => {
    const { agent } = await createAuthedUser();
    const admin = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct({ stock: 5 });
    const order = await orderFor(agent, product);
    await Order.updateOne({ _id: order.id }, { status: 'paid' });

    const byCustomer = await agent.post(`/api/orders/${order.id}/cancel`);
    expect(byCustomer.status).toBe(409);
    expect(await stockOf(product)).toBe(3);

    const byAdmin = await admin.agent.post(`/api/orders/${order.id}/cancel`);
    expect(byAdmin.status).toBe(200);
    expect(await stockOf(product)).toBe(5);
  });
});

describe('admin order management', () => {
  it('lists all orders for admins only, with an optional status filter', async () => {
    const customer = await createAuthedUser();
    const admin = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct();
    const { order } = (await placeOrder(customer.agent, [{ productId: product.id, quantity: 1 }])).body;

    expect((await customer.agent.get('/api/orders/admin')).status).toBe(403);

    const all = await admin.agent.get('/api/orders/admin');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(1);
    expect(all.body.items[0].user.email).toBe(customer.user.email);

    expect((await admin.agent.get('/api/orders/admin?status=paid')).body.total).toBe(0);
    await Order.updateOne({ _id: order.id }, { status: 'paid' });
    expect((await admin.agent.get('/api/orders/admin?status=paid')).body.total).toBe(1);
  });

  it('moves an order through processing, shipped, delivered in order', async () => {
    const customer = await createAuthedUser();
    const admin = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct();
    const { order } = (await placeOrder(customer.agent, [{ productId: product.id, quantity: 1 }])).body;
    const patch = (status) => admin.agent.patch(`/api/orders/${order.id}/status`).send({ status });

    // pending orders can't be shipped
    expect((await patch('shipped')).status).toBe(409);

    await Order.updateOne({ _id: order.id }, { status: 'paid' });
    expect((await patch('shipped')).status).toBe(409); // can't skip processing

    expect((await patch('processing')).body.order.status).toBe('processing');
    const shipped = await patch('shipped');
    expect(shipped.body.order.status).toBe('shipped');
    expect(shipped.body.order.shippedAt).toBeTruthy();

    const delivered = await patch('delivered');
    expect(delivered.body.order.status).toBe('delivered');
    expect(delivered.body.order.deliveredAt).toBeTruthy();
  });

  it('rejects statuses admins may not set by hand and non-admin callers', async () => {
    const customer = await createAuthedUser();
    const admin = await createAuthedUser({ role: ROLES.ADMIN });
    const product = await createProduct();
    const { order } = (await placeOrder(customer.agent, [{ productId: product.id, quantity: 1 }])).body;

    const setPaid = await admin.agent.patch(`/api/orders/${order.id}/status`).send({ status: 'paid' });
    expect(setPaid.status).toBe(400);

    const asCustomer = await customer.agent
      .patch(`/api/orders/${order.id}/status`)
      .send({ status: 'processing' });
    expect(asCustomer.status).toBe(403);
  });
});