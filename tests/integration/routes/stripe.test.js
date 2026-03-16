/**
 * Integration tests — POST /webhooks/stripe
 *
 * Stripe signature verification is delegated to stripe.webhooks.constructEvent.
 * We mock the Stripe SDK so we can control success / failure without real secrets.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// Setup must be imported before the app so mocks are registered first.
import { mockConstructEvent } from '../helpers/setup.js';
import app from '../../../src/index.js';

describe('POST /webhooks/stripe', () => {
  const payload = { id: 'evt_test_123', type: 'payment_intent.succeeded' };

  beforeEach(() => {
    // Reset to the default happy-path implementation before each test.
    mockConstructEvent.mockReset();
    mockConstructEvent.mockReturnValue({
      id: 'evt_test_123',
      type: 'payment_intent.succeeded',
      data: { object: {} },
    });
  });

  it('returns 200 { received: true } with a valid stripe-signature', async () => {
    const res = await request(app)
      .post('/webhooks/stripe')
      .set('stripe-signature', 'valid_sig_header')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
  });

  it('returns 401 when constructEvent throws (invalid signature)', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error('No signatures found matching the expected signature for payload');
    });

    const res = await request(app)
      .post('/webhooks/stripe')
      .set('stripe-signature', 'bad_sig')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });

  it('returns 401 when stripe-signature header is missing', async () => {
    // When sig is undefined, constructEvent is still called but the route
    // passes undefined to it — force it to throw as the real SDK would.
    mockConstructEvent.mockImplementation(() => {
      throw new Error('No stripe-signature header value was provided.');
    });

    const res = await request(app)
      .post('/webhooks/stripe')
      // intentionally omit stripe-signature header
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });
});
