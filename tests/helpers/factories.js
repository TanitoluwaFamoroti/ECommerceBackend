// server/tests/helpers/factories.js
import request from 'supertest';
import app from '../../src/app.js';
import User from '../../src/models/User.js';
import Product from '../../src/models/Product.js';

export const PASSWORD = 'password123';

export const shippingAddress = {
  fullName: 'Test Buyer',
  line1: '1 Main Street',
  city: 'Lagos',
  country: 'NG',
};

let counter = 0;
const next = () => (counter += 1);

export const createUser = (overrides = {}) => {
  const n = next();
  return User.create({
    name: `Test User ${n}`,
    email: `user${n}@example.com`,
    password: PASSWORD,
    ...overrides,
  });
};

// A supertest agent that keeps the auth cookie between requests
export const loginAgent = async (email) => {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
  if (res.status !== 200) {
    throw new Error(`Test login failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
};

export const createAuthedUser = async (overrides = {}) => {
  const user = await createUser(overrides);
  const agent = await loginAgent(user.email);
  return { user, agent };
};

export const createProduct = (overrides = {}) => {
  const n = next();
  return Product.create({
    name: `Product ${n}`,
    slug: `product-${n}`,
    price: 1000, // integer cents/kobo
    stock: 10,
    category: 'general',
    ...overrides,
  });
};

export const placeOrder = (agent, items) =>
  agent.post('/api/orders').send({ items, shippingAddress });