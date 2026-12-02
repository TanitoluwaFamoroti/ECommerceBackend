// server/tests/integration/auth.test.js
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../src/app.js';
import User from '../../src/models/User.js';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb.js';
import { createUser, createAuthedUser, PASSWORD } from '../helpers/factories.js';

beforeAll(connectTestDb);
beforeEach(clearTestDb);
afterAll(disconnectTestDb);

describe('POST /api/auth/register', () => {
  it('creates a customer, sets an httpOnly cookie, and never returns the password', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'Ada@Example.com', password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('ada@example.com'); // lowercased
    expect(res.body.user.role).toBe('customer');
    expect(res.body.user.password).toBeUndefined();

    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/^token=/);
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it('stores a bcrypt hash, not the plain password', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'ada@example.com', password: PASSWORD });

    const saved = await User.findOne({ email: 'ada@example.com' }).select('+password');
    expect(saved.password).not.toBe(PASSWORD);
    expect(saved.password).toMatch(/^\$2[aby]\$/);
  });

  it('ignores a role sent by the client (no self-promotion to admin)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Mallory', email: 'm@example.com', password: PASSWORD, role: 'admin' });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('customer');
  });

  it('rejects a duplicate email with 409', async () => {
    await createUser({ email: 'taken@example.com' });
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Other', email: 'taken@example.com', password: PASSWORD });

    expect(res.status).toBe(409);
  });

  it('rejects a short password with field-level details', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'ada@example.com', password: 'short' });

    expect(res.status).toBe(400);
    expect(res.body.details.some((d) => d.field === 'body.password')).toBe(true);
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with correct credentials and sets a cookie', async () => {
    const user = await createUser();
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
    expect(res.headers['set-cookie'][0]).toMatch(/^token=/);
  });

  it('gives the same generic error for a wrong password and an unknown email', async () => {
    const user = await createUser();

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'not-the-password' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
  });

  it('refuses a disabled account with 403', async () => {
    const user = await createUser({ isActive: false });
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });

    expect(res.status).toBe(403);
  });
});

describe('GET /api/auth/me and logout', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('returns the current user when logged in', async () => {
    const { user, agent } = await createAuthedUser();
    const res = await agent.get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
  });

  it('logout clears the session', async () => {
    const { agent } = await createAuthedUser();

    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(204);

    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
  });
});

describe('token handling', () => {
  const sign = (payload, options) => jwt.sign(payload, process.env.JWT_SECRET, options);

  it('accepts a valid Bearer token (no cookie)', async () => {
    const user = await createUser();
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${sign({ sub: user.id }, { expiresIn: '1h' })}`);

    expect(res.status).toBe(200);
  });

  it('rejects an expired token', async () => {
    const user = await createUser();
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${sign({ sub: user.id }, { expiresIn: -10 })}`);

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/expired/i);
  });

  it('rejects a token signed with the wrong secret', async () => {
    const user = await createUser();
    const forged = jwt.sign({ sub: user.id }, 'some-other-secret-some-other-secret-1');
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);

    expect(res.status).toBe(401);
  });

  it('rejects a token for a user that no longer exists', async () => {
    const user = await createUser();
    const token = sign({ sub: user.id }, { expiresIn: '1h' });
    await User.deleteOne({ _id: user._id });

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects an existing session once the account is disabled', async () => {
    const { user, agent } = await createAuthedUser();
    await User.updateOne({ _id: user._id }, { isActive: false });

    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('rejects tokens issued before the last password change', async () => {
    const { user, agent } = await createAuthedUser();
    // Put the change in the future so the already-issued token is definitely older
    await User.updateOne({ _id: user._id }, { passwordChangedAt: new Date(Date.now() + 60_000) });

    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/password/i);
  });
});