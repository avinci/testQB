import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';

// ---------------------------------------------------------------------------
// Mocks — must be declared before the imports that consume them
// ---------------------------------------------------------------------------

vi.mock('../../../src/db/pool.js', () => ({
  pool: {},
  query: vi.fn(),
}));

vi.mock('../../../src/services/subscription_store.js', () => ({
  findActiveSubscriptions: vi.fn(),
  recordDelivery: vi.fn(),
}));

vi.mock('../../../src/logger.js', () => ({
  default: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    child: vi.fn().mockReturnThis(),
  },
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------

import { dispatchEvent } from '../../../src/services/webhook_dispatcher.js';
import { findActiveSubscriptions, recordDelivery } from '../../../src/services/subscription_store.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Compute the expected X-Webhook-Signature header value for a given body
 * and secret, matching the logic in webhook_dispatcher.js.
 */
function computeExpectedSignature(body, secret) {
  const hex = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return 'sha256=' + hex;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('dispatchEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset fetch stub
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // -------------------------------------------------------------------------
  // 1. Returns early when no subscriptions
  // -------------------------------------------------------------------------
  it('returns early when no subscriptions are found — fetch is never called', async () => {
    findActiveSubscriptions.mockResolvedValueOnce([]);

    await dispatchEvent({ eventId: 'evt-1', eventType: 'payment.created', payload: { amount: 100 } });

    expect(fetch).not.toHaveBeenCalled();
    expect(recordDelivery).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 2. Posts payload to subscriber URL with correct signature
  // -------------------------------------------------------------------------
  it('posts the event payload to the subscriber URL with a correct HMAC signature', async () => {
    const subscription = {
      id: 'sub-1',
      url: 'https://example.com/hook',
      secret: 'test-secret',
      event_types: null,
    };
    findActiveSubscriptions.mockResolvedValueOnce([subscription]);

    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => 'ok',
    });

    recordDelivery.mockResolvedValueOnce({});

    const eventOpts = {
      eventId: 'evt-abc',
      eventType: 'payment.created',
      payload: { amount: 500, currency: 'usd' },
    };

    await dispatchEvent(eventOpts);

    // fetch must have been called once with the subscription URL
    expect(fetch).toHaveBeenCalledOnce();
    const [calledUrl, fetchOpts] = fetch.mock.calls[0];
    expect(calledUrl).toBe('https://example.com/hook');

    // Body must contain the required fields
    const parsedBody = JSON.parse(fetchOpts.body);
    expect(parsedBody.event_id).toBe('evt-abc');
    expect(parsedBody.event_type).toBe('payment.created');
    expect(parsedBody.payload).toEqual({ amount: 500, currency: 'usd' });
    expect(parsedBody.delivered_at).toBeDefined();
    // delivered_at should be a valid ISO string
    expect(() => new Date(parsedBody.delivered_at)).not.toThrow();

    // Signature header must match HMAC of the serialised body
    const expectedSig = computeExpectedSignature(fetchOpts.body, 'test-secret');
    expect(fetchOpts.headers['X-Webhook-Signature']).toBe(expectedSig);
    expect(fetchOpts.headers['X-Webhook-Signature']).toMatch(/^sha256=/);
  });

  // -------------------------------------------------------------------------
  // 3. Records delivery on success
  // -------------------------------------------------------------------------
  it('records a successful delivery with success: true and correct statusCode', async () => {
    const subscription = {
      id: 'sub-1',
      url: 'https://example.com/hook',
      secret: 'test-secret',
      event_types: null,
    };
    findActiveSubscriptions.mockResolvedValueOnce([subscription]);

    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => 'ok',
    });

    recordDelivery.mockResolvedValueOnce({});

    await dispatchEvent({ eventId: 'evt-success', eventType: 'charge.succeeded', payload: {} });

    expect(recordDelivery).toHaveBeenCalledOnce();
    const deliveryCall = recordDelivery.mock.calls[0][0];
    expect(deliveryCall.subscriptionId).toBe('sub-1');
    expect(deliveryCall.eventId).toBe('evt-success');
    expect(deliveryCall.success).toBe(true);
    expect(deliveryCall.statusCode).toBe(200);
  });

  // -------------------------------------------------------------------------
  // 4. Records delivery on HTTP error
  // -------------------------------------------------------------------------
  it('records a failed delivery with success: false and the HTTP status code on HTTP error', async () => {
    const subscription = {
      id: 'sub-2',
      url: 'https://example.com/hook',
      secret: 'test-secret',
      event_types: null,
    };
    findActiveSubscriptions.mockResolvedValueOnce([subscription]);

    fetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    });

    recordDelivery.mockResolvedValueOnce({});

    await dispatchEvent({ eventId: 'evt-http-err', eventType: 'charge.failed', payload: {} });

    expect(recordDelivery).toHaveBeenCalledOnce();
    const deliveryCall = recordDelivery.mock.calls[0][0];
    expect(deliveryCall.success).toBe(false);
    expect(deliveryCall.statusCode).toBe(500);
  });

  // -------------------------------------------------------------------------
  // 5. Records delivery on network error (fetch throws)
  // -------------------------------------------------------------------------
  it('records a failed delivery with success: false and the error message on network error', async () => {
    const subscription = {
      id: 'sub-3',
      url: 'https://example.com/hook',
      secret: 'test-secret',
      event_types: null,
    };
    findActiveSubscriptions.mockResolvedValueOnce([subscription]);

    const networkError = new Error('ECONNREFUSED');
    fetch.mockRejectedValueOnce(networkError);

    recordDelivery.mockResolvedValueOnce({});

    await dispatchEvent({ eventId: 'evt-net-err', eventType: 'charge.failed', payload: {} });

    expect(recordDelivery).toHaveBeenCalledOnce();
    const deliveryCall = recordDelivery.mock.calls[0][0];
    expect(deliveryCall.success).toBe(false);
    expect(deliveryCall.statusCode).toBeNull();
    expect(deliveryCall.error).toMatch('ECONNREFUSED');
  });

  // -------------------------------------------------------------------------
  // 6. Never throws — even if findActiveSubscriptions itself throws
  // -------------------------------------------------------------------------
  it('resolves without throwing even when findActiveSubscriptions throws', async () => {
    findActiveSubscriptions.mockRejectedValueOnce(new Error('DB is down'));

    // Should resolve, not reject
    await expect(
      dispatchEvent({ eventId: 'evt-boom', eventType: 'payment.created', payload: {} })
    ).resolves.toBeUndefined();

    expect(fetch).not.toHaveBeenCalled();
  });
});
