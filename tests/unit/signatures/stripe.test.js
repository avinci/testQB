import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock stripe before importing the route
vi.mock('stripe', () => {
  const mockConstructEvent = vi.fn();
  const MockStripe = vi.fn().mockImplementation(() => ({
    webhooks: {
      constructEvent: mockConstructEvent,
    },
  }));
  // Expose mockConstructEvent so tests can reach it
  MockStripe._mockConstructEvent = mockConstructEvent;
  return { default: MockStripe };
});

vi.mock('../../../src/services/webhook_store.js', () => ({
  storeEvent: vi.fn(),
}));

import Stripe from 'stripe';
import { storeEvent } from '../../../src/services/webhook_store.js';
import router from '../../../src/routes/stripe.js';

// Extract the POST '/' handler from the router
const handler = router.stack[0].route.stack[0].handle;

// Grab the mocked constructEvent function from the Stripe mock
const constructEvent = Stripe._mockConstructEvent;

describe('POST /webhooks/stripe', () => {
  let req, res, next;

  beforeEach(() => {
    vi.clearAllMocks();

    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';

    req = {
      rawBody: Buffer.from(JSON.stringify({ id: 'evt_test_123', type: 'payment_intent.succeeded' })),
      body: { id: 'evt_test_123', type: 'payment_intent.succeeded' },
      headers: {
        'stripe-signature': 't=1234567890,v1=abc123',
      },
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      },
    };

    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };

    next = vi.fn();
  });

  afterEach(() => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it('returns 200 and calls storeEvent when signature is valid', async () => {
    const fakeEvent = {
      id: 'evt_test_123',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_test_123' } },
    };
    constructEvent.mockReturnValueOnce(fakeEvent);
    storeEvent.mockResolvedValueOnce({ id: 'row-uuid', created_at: new Date() });

    await handler(req, res, next);

    expect(constructEvent).toHaveBeenCalledWith(
      req.rawBody,
      't=1234567890,v1=abc123',
      'whsec_test_secret',
    );

    expect(storeEvent).toHaveBeenCalledWith({
      provider: 'stripe',
      eventType: 'payment_intent.succeeded',
      externalId: 'evt_test_123',
      payload: fakeEvent,
      headers: { 'stripe-signature': 't=1234567890,v1=abc123' },
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 500 when STRIPE_WEBHOOK_SECRET is not set', async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Webhook not configured' });
    expect(req.log.error).toHaveBeenCalled();
    expect(storeEvent).not.toHaveBeenCalled();
    expect(constructEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when constructEvent throws (invalid signature)', async () => {
    constructEvent.mockImplementationOnce(() => {
      throw new Error('No signatures found matching the expected signature for payload.');
    });

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
    expect(storeEvent).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(req.log.warn).toHaveBeenCalledWith({ provider: 'stripe' }, 'stripe signature verification failed');
  });

  it('calls next(err) when storeEvent throws (500 path)', async () => {
    const fakeEvent = {
      id: 'evt_test_456',
      type: 'charge.succeeded',
    };
    constructEvent.mockReturnValueOnce(fakeEvent);

    const dbError = new Error('DB connection lost');
    storeEvent.mockRejectedValueOnce(dbError);

    await handler(req, res, next);

    expect(next).toHaveBeenCalledWith(dbError);
    expect(res.status).not.toHaveBeenCalledWith(200);
  });
});
