import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the DB pool module before importing the service
vi.mock('../../../src/db/pool.js', () => ({
  query: vi.fn(),
}));

// Mock the dispatcher so storeEvent's fire-and-forget call doesn't trigger real dispatch
vi.mock('../../../src/services/webhook_dispatcher.js', () => ({
  dispatchEvent: vi.fn().mockResolvedValue(undefined),
}));

// Mock pino so logger import doesn't break
vi.mock('pino', () => {
  const noop = () => {};
  const silentLogger = { trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop, child() { return silentLogger; } };
  return { default: () => silentLogger };
});

import { query } from '../../../src/db/pool.js';
import { storeEvent } from '../../../src/services/webhook_store.js';
import { dispatchEvent } from '../../../src/services/webhook_dispatcher.js';

describe('storeEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('inserts with correct SQL and params when all fields are provided', async () => {
    const fakeRow = { id: 'uuid-123', created_at: new Date('2024-01-01') };
    query.mockResolvedValueOnce({ rows: [fakeRow] });

    const opts = {
      provider: 'stripe',
      eventType: 'payment_intent.succeeded',
      externalId: 'evt_test_123',
      payload: { id: 'evt_test_123', type: 'payment_intent.succeeded' },
      headers: { 'stripe-signature': 'sig_abc' },
    };

    await storeEvent(opts);

    expect(query).toHaveBeenCalledOnce();
    const [sql, params] = query.mock.calls[0];

    expect(sql).toContain('INSERT INTO webhook_events');
    expect(sql).toContain('provider, event_type, external_id, payload, headers');
    expect(sql).toContain('RETURNING id, created_at');

    expect(params[0]).toBe('stripe');
    expect(params[1]).toBe('payment_intent.succeeded');
    expect(params[2]).toBe('evt_test_123');
    expect(params[3]).toEqual(opts.payload);
    expect(params[4]).toEqual(opts.headers);
  });

  it('passes null for eventType and externalId when they are undefined (nullish coalescing)', async () => {
    const fakeRow = { id: 'uuid-456', created_at: new Date('2024-01-02') };
    query.mockResolvedValueOnce({ rows: [fakeRow] });

    await storeEvent({
      provider: 'github',
      payload: { ref: 'refs/heads/main' },
      // eventType and externalId intentionally omitted
    });

    const [, params] = query.mock.calls[0];
    expect(params[1]).toBeNull(); // eventType ?? null
    expect(params[2]).toBeNull(); // externalId ?? null
  });

  it('passes null for headers when headers is not provided', async () => {
    const fakeRow = { id: 'uuid-789', created_at: new Date('2024-01-03') };
    query.mockResolvedValueOnce({ rows: [fakeRow] });

    await storeEvent({
      provider: 'slack',
      eventType: 'message',
      externalId: 'Ev123',
      payload: { type: 'event_callback' },
      // headers intentionally omitted
    });

    const [, params] = query.mock.calls[0];
    expect(params[4]).toBeNull(); // headers falsy → null
  });

  it('returns { id, created_at } from the query result', async () => {
    const fakeRow = { id: 'uuid-abc', created_at: new Date('2024-06-15') };
    query.mockResolvedValueOnce({ rows: [fakeRow] });

    const result = await storeEvent({
      provider: 'stripe',
      eventType: 'charge.succeeded',
      externalId: 'evt_xyz',
      payload: { id: 'evt_xyz' },
      headers: {},
    });

    expect(result).toEqual(fakeRow);
    expect(result.id).toBe('uuid-abc');
    expect(result.created_at).toEqual(new Date('2024-06-15'));
  });

  it('propagates DB errors', async () => {
    const dbError = new Error('connection refused');
    query.mockRejectedValueOnce(dbError);

    await expect(
      storeEvent({
        provider: 'stripe',
        eventType: 'payment_intent.succeeded',
        externalId: 'evt_fail',
        payload: {},
        headers: {},
      }),
    ).rejects.toThrow('connection refused');
  });

  it('should fire dispatchEvent after storing the event', async () => {
    const fakeRow = { id: 'event-uuid-123', created_at: new Date().toISOString() };
    query.mockResolvedValueOnce({ rows: [fakeRow] });

    const opts = {
      provider: 'stripe',
      eventType: 'payment_intent.succeeded',
      externalId: 'ext-1',
      payload: { type: 'payment_intent.succeeded' },
      headers: {},
    };

    await storeEvent(opts);

    expect(dispatchEvent).toHaveBeenCalledWith({
      eventId: fakeRow.id,
      eventType: opts.eventType,
      payload: opts.payload,
    });
  });
});
