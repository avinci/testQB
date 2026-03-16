import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

// Use vi.hoisted so mock fns are available when vi.mock factory runs (hoisted above imports)
const { mockCreate, mockList, mockGet, mockUpdate, mockDelete } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockList: vi.fn(),
  mockGet: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
}));

vi.mock('../../../src/services/subscription_store.js', () => ({
  createSubscription: mockCreate,
  listSubscriptions: mockList,
  getSubscription: mockGet,
  updateSubscription: mockUpdate,
  deleteSubscription: mockDelete,
}));

// Also mock pino so the route can import logger
vi.mock('pino', () => {
  const noop = () => {};
  return { default: () => ({ trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop, child() { return this; } }) };
});

import subscriptionsRouter from '../../../src/routes/subscriptions.js';

const app = express();
app.use(express.json());
app.use('/api/subscriptions', subscriptionsRouter);
app.use((err, req, res, _next) => { res.status(500).json({ error: 'Internal Server Error' }); });

// ---------------------------------------------------------------------------
// Shared test fixtures
// ---------------------------------------------------------------------------
const SUBSCRIPTION_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const WEBHOOK_URL = 'https://hooks.example.com/incoming/abc123';
const FAKE_SECRET = 'a'.repeat(64); // 64-char hex placeholder (store generates the real one)
const CREATED_AT = '2024-06-01T12:00:00.000Z';
const UPDATED_AT = '2024-06-02T09:30:00.000Z';

const makeRow = (overrides = {}) => ({
  id: SUBSCRIPTION_ID,
  url: WEBHOOK_URL,
  secret: FAKE_SECRET,
  created_at: CREATED_AT,
  updated_at: UPDATED_AT,
  ...overrides,
});

// ---------------------------------------------------------------------------

describe('POST /api/subscriptions', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('201 — creates a subscription and returns id, url, secret, created_at', async () => {
    const row = makeRow();
    mockCreate.mockResolvedValue(row);

    const res = await request(app)
      .post('/api/subscriptions')
      .send({ url: WEBHOOK_URL });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: SUBSCRIPTION_ID,
      url: WEBHOOK_URL,
      secret: expect.any(String),
      created_at: CREATED_AT,
    });

    // mockCreate should have been called with an object containing url and a 64-char hex secret
    expect(mockCreate).toHaveBeenCalledOnce();
    const calledWith = mockCreate.mock.calls[0][0];
    expect(calledWith.url).toBe(WEBHOOK_URL);
    expect(calledWith.secret).toMatch(/^[0-9a-f]{64}$/);
  });

  it('400 — missing url returns error message', async () => {
    const res = await request(app)
      .post('/api/subscriptions')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
    expect(typeof res.body.error).toBe('string');
    expect(res.body.error.length).toBeGreaterThan(0);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------

describe('GET /api/subscriptions', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('200 — returns array of subscriptions without secret field', async () => {
    const rows = [
      makeRow({ id: 'aaaa0001-0000-0000-0000-000000000001', url: 'https://hooks.example.com/endpoint/1' }),
      makeRow({ id: 'aaaa0002-0000-0000-0000-000000000002', url: 'https://hooks.example.com/endpoint/2' }),
    ];
    mockList.mockResolvedValue(rows);

    const res = await request(app).get('/api/subscriptions');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);

    for (const item of res.body) {
      expect(item).not.toHaveProperty('secret');
      expect(item).toHaveProperty('id');
      expect(item).toHaveProperty('url');
    }
  });
});

// ---------------------------------------------------------------------------

describe('GET /api/subscriptions/:id', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('200 — found: returns subscription without secret', async () => {
    mockGet.mockResolvedValue(makeRow());

    const res = await request(app).get(`/api/subscriptions/${SUBSCRIPTION_ID}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: SUBSCRIPTION_ID, url: WEBHOOK_URL });
    expect(res.body).not.toHaveProperty('secret');
  });

  it('404 — not found: mockGet returns null', async () => {
    mockGet.mockResolvedValue(null);

    const res = await request(app).get('/api/subscriptions/00000000-dead-beef-0000-000000000000');

    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------

describe('PUT /api/subscriptions/:id', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('200 — success: returns updated subscription without secret', async () => {
    const updated = makeRow({ url: 'https://hooks.example.com/updated/endpoint' });
    mockUpdate.mockResolvedValue(updated);

    const res = await request(app)
      .put(`/api/subscriptions/${SUBSCRIPTION_ID}`)
      .send({ url: 'https://hooks.example.com/updated/endpoint' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: SUBSCRIPTION_ID,
      url: 'https://hooks.example.com/updated/endpoint',
    });
    expect(res.body).not.toHaveProperty('secret');
  });

  it('404 — not found: mockUpdate returns null', async () => {
    mockUpdate.mockResolvedValue(null);

    const res = await request(app)
      .put('/api/subscriptions/00000000-dead-beef-0000-000000000000')
      .send({ url: 'https://hooks.example.com/some/endpoint' });

    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------

describe('DELETE /api/subscriptions/:id', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('204 — success: mockDelete returns true', async () => {
    mockDelete.mockResolvedValue(true);

    const res = await request(app).delete(`/api/subscriptions/${SUBSCRIPTION_ID}`);

    expect(res.status).toBe(204);
    expect(mockDelete).toHaveBeenCalledWith(SUBSCRIPTION_ID);
  });

  it('404 — not found: mockDelete returns false', async () => {
    mockDelete.mockResolvedValue(false);

    const res = await request(app).delete('/api/subscriptions/00000000-dead-beef-0000-000000000000');

    expect(res.status).toBe(404);
  });
});
