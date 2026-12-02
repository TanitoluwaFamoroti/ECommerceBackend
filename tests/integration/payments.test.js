// server/tests/integration/payments.test.js
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';

// Replace the Flutterwave HTTP client: no test ever touches the network.
// (vi.mock is hoisted above the imports below.)
vi.mock('../../src/config/flutterwave.js', () => ({ flwRequest: vi.fn() }));

import { flwRequest } from '../../src/config/flutterwave.js';
import app from '../../src/app.js';
import Order from '../../src/models/Order.js';
import Product from '../../src/models/Product.js';
import { ApiError } from '../../src/utils/ApiError.js';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb.js';
import { createAuthedUser, createProduct, placeOrder } from '../helpers/factories.js';

const HASH = process.env.FLW_SECRET_HASH;

// A tiny fake of Flutterwave. Tests register transactions; the mock serves them.
let transactions;
let refunds;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);

beforeEach(async () => {
  await clearTestDb();
  transactions = {};
  refunds = [];

  flwRequest.mockReset();
  flwRequest.mockImplementation(async (method, path) => {
    if (method === 'POST' && path === '/payments') {
      return { status: 'success', data: { link: 'https://checkout.flutterwave.com/v3/hosted/pay/test' } };
    }
    if (method === 'GET' && /^\/transactions\/[^/]+\/verify$/.test(path)) {
      const tx = transactions[path.split('/')[2]];
      if (!tx) throw new ApiError(502, 'The payment provider rejected the request');
      return { status: 'success', data: tx };
    }
    if (method === 'POST' && /^\/transactions\/[^/]+\/refund$/.test(path)) {
      refunds.push(path.split('/')[2]);
      return { status: 'success' };
    }
    throw new Error(`Unexpected Flutterwave call: ${method} ${path}`);
  });
});

/* ------------------------------ Helpers ------------------------------ */

// Customer with a pending order. Price 5000 + 1000 shipping = 6000 minor units = 60.00 NGN.
const setupOrder = async () => {
  const { user, agent } = await createAuthedUser();
  const product = await createProduct({ price: 5000, stock: 10 });
  const order = (await placeOrder(agent, [{ productId: product.id, quantity: 1 }])).body.order;
  return { user, agent, product, order };
};

const initialize = (agent, orderId) => agent.post('/api/payments/initialize').send({ orderId });

// Register a transaction with the fake Flutterwave
const addTransaction = (id, reference, overrides = {}) => {
  transactions[String(id)] = {
    id,
    tx_ref: reference,
    status: 'successful',
    amount: 60,
    currency: 'NGN',
    ...overrides,
  };
};

const verify = (agent, transactionId) =>
  agent.post('/api/payments/verify').send({ transactionId });

// Pass hash = null to send the request with no verif-hash header at all
const sendWebhook = (body, hash = HASH) => {
  const req = request(app).post('/api/webhooks/flutterwave');
  if (hash !== null) req.set('verif-hash', hash);
  return req.send(body);
};

const chargeCompleted = (id) => ({ event: 'charge.completed', data: { id } });
const reload = (order) => Order.findById(order.id);
const verifyCalls = () => flwRequest.mock.calls.filter(([, path]) => path.endsWith('/verify'));

/* ------------------------------ Initialize ------------------------------ */

describe('POST /api/payments/initialize', () => {
  it('requires login', async () => {
    const res = await request(app).post('/api/payments/initialize').send({ orderId: 'x' });
    expect(res.status).toBe(401);
  });

  it('asks Flutterwave to charge the server-calculated total and returns the link', async () => {
    const { user, agent, order } = await setupOrder();

    const res = await agent
      .post('/api/payments/initialize')
      .send({ orderId: order.id, amount: 1, currency: 'USD' }); // client values must be ignored

    expect(res.status).toBe(201);
    expect(res.body.paymentUrl).toBe('https://checkout.flutterwave.com/v3/hosted/pay/test');
    expect(res.body).toMatchObject({ orderId: order.id, amount: 6000, currency: 'ngn' });

    expect(flwRequest).toHaveBeenCalledWith(
      'POST',
      '/payments',
      expect.objectContaining({
        amount: 60, // major units
        currency: 'NGN',
        tx_ref: expect.stringMatching(/^ord-[a-f0-9]{24}-[a-f0-9]+$/),
        redirect_url: 'http://localhost:5173/checkout/complete',
        customer: { email: user.email, name: user.name },
      })
    );
  });

  it('remembers the reference on the order', async () => {
    const { agent, order } = await setupOrder();
    const res = await initialize(agent, order.id);

    expect((await reload(order)).payment).toMatchObject({
      provider: 'flutterwave',
      reference: res.body.reference,
    });
  });

  it('refuses someone else\'s order (404) and orders that are no longer pending (409)', async () => {
    const { agent, order } = await setupOrder();
    const stranger = await createAuthedUser();

    expect((await initialize(stranger.agent, order.id)).status).toBe(404);

    await Order.updateOne({ _id: order.id }, { status: 'paid' });
    expect((await initialize(agent, order.id)).status).toBe(409);
  });

  it('returns 502 if Flutterwave gives no payment link', async () => {
    const { agent, order } = await setupOrder();
    flwRequest.mockResolvedValueOnce({ status: 'success', data: {} });

    expect((await initialize(agent, order.id)).status).toBe(502);
  });
});

/* ------------------------------ Verify ------------------------------ */

describe('POST /api/payments/verify', () => {
  it('marks the order paid after a successful, matching transaction', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference);

    const res = await verify(agent, 1001);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paid: true, transactionStatus: 'successful' });

    const saved = await reload(order);
    expect(saved.status).toBe('paid');
    expect(saved.paidAt).toBeTruthy();
    expect(saved.payment).toMatchObject({
      provider: 'flutterwave',
      reference: body.reference,
      transactionId: '1001',
    });
  });

  it('is idempotent: verifying twice changes nothing and refunds nothing', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference);

    await verify(agent, 1001);
    const paidAt = (await reload(order)).paidAt;
    const again = await verify(agent, 1001);

    expect(again.body.paid).toBe(true);
    expect((await reload(order)).paidAt).toEqual(paidAt);
    expect(refunds).toHaveLength(0);
  });

  it('leaves the order pending when the transaction was not successful', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference, { status: 'failed' });

    const res = await verify(agent, 1001);

    expect(res.body).toMatchObject({ paid: false, transactionStatus: 'failed' });
    expect((await reload(order)).status).toBe('pending');
  });

  it('does not mark the order paid when the amount is wrong', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference, { amount: 1 }); // paid 1.00 instead of 60.00

    const res = await verify(agent, 1001);

    expect(res.body).toMatchObject({ paid: false, transactionStatus: 'mismatch' });
    expect((await reload(order)).status).toBe('pending');
  });

  it('does not mark the order paid when the currency is wrong', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference, { currency: 'USD' });

    const res = await verify(agent, 1001);

    expect(res.body.paid).toBe(false);
    expect((await reload(order)).status).toBe('pending');
  });

  it('ignores transactions whose reference is not one of ours', async () => {
    const { agent, order } = await setupOrder();
    addTransaction(1001, 'some-other-shops-reference');

    const res = await verify(agent, 1001);

    expect(res.body).toMatchObject({ paid: false, transactionStatus: 'unrecognised' });
    expect((await reload(order)).status).toBe('pending');
  });

  it('will not let another customer settle someone else\'s order', async () => {
    const { agent, order } = await setupOrder();
    const stranger = await createAuthedUser();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference);

    const res = await verify(stranger.agent, 1001);

    expect(res.status).toBe(404);
    expect((await reload(order)).status).toBe('pending');
  });

  it('validates the transaction id and requires login', async () => {
    const { agent } = await setupOrder();

    expect((await verify(agent, 'abc')).status).toBe(400);
    expect((await request(app).post('/api/payments/verify').send({ transactionId: 1 })).status).toBe(401);
  });

  it('refunds a payment that arrives after the order was cancelled', async () => {
    const { agent, order, product } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    await agent.post(`/api/orders/${order.id}/cancel`); // releases the stock
    addTransaction(1001, body.reference);

    const res = await verify(agent, 1001);

    expect(res.body).toMatchObject({ paid: false, transactionStatus: 'refunded' });
    expect(refunds).toEqual(['1001']);
    expect((await reload(order)).status).toBe('cancelled');
    expect((await Product.findById(product.id)).stock).toBe(10); // not reserved again
  });

  it('refunds a second payment made for an already-paid order', async () => {
    const { agent, order } = await setupOrder();
    const first = await initialize(agent, order.id);
    const second = await initialize(agent, order.id); // customer opened two payment links
    addTransaction(1001, first.body.reference);
    addTransaction(1002, second.body.reference);

    expect((await verify(agent, 1001)).body.paid).toBe(true);
    const res = await verify(agent, 1002);

    expect(res.body).toMatchObject({ paid: false, transactionStatus: 'refunded' });
    expect(refunds).toEqual(['1002']);
    expect((await reload(order)).payment.transactionId).toBe('1001');
  });

  it('does not crash when a refund call fails (it is logged for manual action)', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    await agent.post(`/api/orders/${order.id}/cancel`);
    addTransaction(1001, body.reference);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    flwRequest.mockImplementation(async (method, path) => {
      if (path.endsWith('/verify')) return { status: 'success', data: transactions['1001'] };
      throw new ApiError(502, 'refund failed');
    });

    const res = await verify(agent, 1001);

    expect(res.status).toBe(200);
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('MANUAL REFUND REQUIRED'));
    consoleError.mockRestore();
  });
});

/* ------------------------------ Webhook ------------------------------ */

describe('POST /api/webhooks/flutterwave', () => {
  it('rejects a missing or wrong verif-hash without calling Flutterwave', async () => {
    const wrong = await sendWebhook(chargeCompleted(1001), 'not-the-secret');
    const missing = await sendWebhook(chargeCompleted(1001), null);

    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(flwRequest).not.toHaveBeenCalled();
  });

  it('marks the order paid on a verified charge.completed event', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference);

    const res = await sendWebhook(chargeCompleted(1001));

    expect(res.status).toBe(200);
    expect((await reload(order)).status).toBe('paid');
  });

  it('does not trust the webhook body: the amount is checked with Flutterwave', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference, { amount: 1 });

    // The body claims success and the right amount, but the verified transaction disagrees
    const res = await sendWebhook({
      event: 'charge.completed',
      data: { id: 1001, status: 'successful', amount: 60, currency: 'NGN', tx_ref: body.reference },
    });

    expect(res.status).toBe(200);
    expect((await reload(order)).status).toBe('pending');
  });

  it('handles a replayed event safely', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference);

    expect((await sendWebhook(chargeCompleted(1001))).status).toBe(200);
    const paidAt = (await reload(order)).paidAt;
    expect((await sendWebhook(chargeCompleted(1001))).status).toBe(200);

    expect((await reload(order)).paidAt).toEqual(paidAt);
    expect(refunds).toHaveLength(0);
  });

  it('keeps the order pending for a failed payment attempt', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference, { status: 'failed' });

    const res = await sendWebhook(chargeCompleted(1001));

    expect(res.status).toBe(200);
    expect((await reload(order)).status).toBe('pending');
  });

  it('acknowledges unrelated events without looking anything up', async () => {
    const res = await sendWebhook({ event: 'transfer.completed', data: { id: 5 } });

    expect(res.status).toBe(200);
    expect(verifyCalls()).toHaveLength(0);
  });

  it('returns 500 when verification fails, so Flutterwave retries later', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    flwRequest.mockRejectedValueOnce(new ApiError(502, 'provider down'));

    const res = await sendWebhook(chargeCompleted(1001));

    expect(res.status).toBe(500);
    consoleError.mockRestore();
  });

  it('works whichever arrives first: the webhook or the redirect verification', async () => {
    const { agent, order } = await setupOrder();
    const { body } = await initialize(agent, order.id);
    addTransaction(1001, body.reference);

    await sendWebhook(chargeCompleted(1001));
    const res = await verify(agent, 1001);

    expect(res.body.paid).toBe(true);
    expect(refunds).toHaveLength(0);
    expect((await reload(order)).status).toBe('paid');
  });
});