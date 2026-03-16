import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the DB pool module before importing the service
vi.mock('../../../src/db/pool.js', () => ({
  query: vi.fn(),
}));

import { query } from '../../../src/db/pool.js';
import {
  createSubscription,
  listSubscriptions,
  getSubscription,
  updateSubscription,
  deleteSubscription,
  findActiveSubscriptions,
  recordDelivery,
} from '../../../src/services/subscription_store.js';

describe('subscription_store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // createSubscription
  // ---------------------------------------------------------------------------
  describe('createSubscription', () => {
    it('inserts with url, secret, and event_types and returns the new row', async () => {
      const fakeRow = { id: 'sub-uuid-1', url: 'https://example.com/hook', secret: 'mysecret', event_types: ['payment.created'], active: true };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      const result = await createSubscription({
        url: 'https://example.com/hook',
        secret: 'mysecret',
        eventTypes: ['payment.created'],
      });

      expect(query).toHaveBeenCalledOnce();
      const [sql, params] = query.mock.calls[0];

      expect(sql).toContain('INSERT INTO webhook_subscriptions');
      expect(sql).toContain('url, secret, event_types');
      expect(sql).toContain('RETURNING');

      expect(params[0]).toBe('https://example.com/hook');
      expect(params[1]).toBe('mysecret');
      expect(params[2]).toEqual(['payment.created']);

      expect(result).toEqual(fakeRow);
    });

    it('passes null for eventTypes when not provided (undefined → null)', async () => {
      const fakeRow = { id: 'sub-uuid-2', url: 'https://example.com/all', secret: 's', event_types: null, active: true };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      await createSubscription({ url: 'https://example.com/all', secret: 's' });

      const [, params] = query.mock.calls[0];
      expect(params[2]).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // listSubscriptions
  // ---------------------------------------------------------------------------
  describe('listSubscriptions', () => {
    it('runs a SELECT ordered by created_at DESC and returns all rows', async () => {
      const fakeRows = [
        { id: 'sub-2', created_at: new Date('2024-02-01') },
        { id: 'sub-1', created_at: new Date('2024-01-01') },
      ];
      query.mockResolvedValueOnce({ rows: fakeRows });

      const result = await listSubscriptions();

      expect(query).toHaveBeenCalledOnce();
      const [sql] = query.mock.calls[0];

      expect(sql).toContain('SELECT');
      expect(sql).toContain('webhook_subscriptions');
      expect(sql).toContain('ORDER BY created_at DESC');

      expect(result).toEqual(fakeRows);
    });

    it('returns an empty array when there are no subscriptions', async () => {
      query.mockResolvedValueOnce({ rows: [] });

      const result = await listSubscriptions();

      expect(result).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // getSubscription
  // ---------------------------------------------------------------------------
  describe('getSubscription', () => {
    it('returns the row when found', async () => {
      const fakeRow = { id: 'sub-abc', url: 'https://example.com', secret: 'sec', active: true };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      const result = await getSubscription('sub-abc');

      expect(query).toHaveBeenCalledOnce();
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain('webhook_subscriptions');
      expect(params[0]).toBe('sub-abc');

      expect(result).toEqual(fakeRow);
    });

    it('returns null when rows is empty (not found)', async () => {
      query.mockResolvedValueOnce({ rows: [] });

      const result = await getSubscription('nonexistent-id');

      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // updateSubscription
  // ---------------------------------------------------------------------------
  describe('updateSubscription', () => {
    it('builds SET clause with only url when only url is provided', async () => {
      const fakeRow = { id: 'sub-1', url: 'https://new.example.com', active: true };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      await updateSubscription('sub-1', { url: 'https://new.example.com' });

      const [sql, params] = query.mock.calls[0];

      expect(sql).toContain('UPDATE webhook_subscriptions');
      expect(sql).toContain('url = $1');
      expect(sql).toContain('updated_at = NOW()');
      // Should NOT contain event_types or active in the SET clause
      expect(sql).not.toContain('event_types = ');
      expect(sql).not.toContain('active = ');

      expect(params[0]).toBe('https://new.example.com');
      // Last param is the id
      expect(params[params.length - 1]).toBe('sub-1');
    });

    it('builds SET clause with all fields when url, eventTypes, and active are provided', async () => {
      const fakeRow = { id: 'sub-1', url: 'https://other.com', event_types: ['charge.succeeded'], active: false };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      await updateSubscription('sub-1', {
        url: 'https://other.com',
        eventTypes: ['charge.succeeded'],
        active: false,
      });

      const [sql, params] = query.mock.calls[0];

      expect(sql).toContain('url = $1');
      expect(sql).toContain('event_types = $2');
      expect(sql).toContain('active = $3');
      expect(sql).toContain('updated_at = NOW()');

      expect(params[0]).toBe('https://other.com');
      expect(params[1]).toEqual(['charge.succeeded']);
      expect(params[2]).toBe(false);
      // id is last
      expect(params[params.length - 1]).toBe('sub-1');
    });

    it('returns null when no row is found (rows is empty)', async () => {
      query.mockResolvedValueOnce({ rows: [] });

      const result = await updateSubscription('nonexistent-id', { url: 'https://x.com' });

      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // deleteSubscription
  // ---------------------------------------------------------------------------
  describe('deleteSubscription', () => {
    it('returns true when rowCount > 0 (row was deleted)', async () => {
      query.mockResolvedValueOnce({ rowCount: 1 });

      const result = await deleteSubscription('sub-to-delete');

      expect(query).toHaveBeenCalledOnce();
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain('DELETE FROM webhook_subscriptions');
      expect(params[0]).toBe('sub-to-delete');

      expect(result).toBe(true);
    });

    it('returns false when rowCount === 0 (row was not found)', async () => {
      query.mockResolvedValueOnce({ rowCount: 0 });

      const result = await deleteSubscription('nonexistent-id');

      expect(result).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // findActiveSubscriptions
  // ---------------------------------------------------------------------------
  describe('findActiveSubscriptions', () => {
    it('queries without containment filter when no eventType is provided', async () => {
      const fakeRows = [
        { id: 'sub-1', active: true, event_types: null },
        { id: 'sub-2', active: true, event_types: ['charge.succeeded'] },
      ];
      query.mockResolvedValueOnce({ rows: fakeRows });

      const result = await findActiveSubscriptions();

      expect(query).toHaveBeenCalledOnce();
      const [sql, params] = query.mock.calls[0];

      expect(sql).toContain('WHERE active = TRUE');
      expect(sql).not.toContain('@>');
      // No params passed (or called without second arg)
      expect(params).toBeUndefined();

      expect(result).toEqual(fakeRows);
    });

    it('queries with @> containment filter when eventType is provided', async () => {
      const fakeRows = [{ id: 'sub-3', active: true, event_types: ['payment.created'] }];
      query.mockResolvedValueOnce({ rows: fakeRows });

      const result = await findActiveSubscriptions('payment.created');

      expect(query).toHaveBeenCalledOnce();
      const [sql, params] = query.mock.calls[0];

      expect(sql).toContain('WHERE active = TRUE');
      expect(sql).toContain('@>');
      expect(sql).toContain('event_types IS NULL');

      expect(params[0]).toBe(JSON.stringify(['payment.created']));

      expect(result).toEqual(fakeRows);
    });
  });

  // ---------------------------------------------------------------------------
  // recordDelivery
  // ---------------------------------------------------------------------------
  describe('recordDelivery', () => {
    it('inserts into webhook_deliveries with correct params and returns the row', async () => {
      const fakeRow = { id: 'del-uuid-1', subscription_id: 'sub-1', event_id: 'evt-1', success: true, status_code: 200 };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      const result = await recordDelivery({
        subscriptionId: 'sub-1',
        eventId: 'evt-1',
        statusCode: 200,
        success: true,
        responseBody: 'ok',
        durationMs: 142,
        error: null,
      });

      expect(query).toHaveBeenCalledOnce();
      const [sql, params] = query.mock.calls[0];

      expect(sql).toContain('INSERT INTO webhook_deliveries');
      expect(sql).toContain('subscription_id, event_id, status_code, success, response_body, duration_ms, error');
      expect(sql).toContain('RETURNING');

      expect(params[0]).toBe('sub-1');       // subscriptionId
      expect(params[1]).toBe('evt-1');       // eventId
      expect(params[2]).toBe(200);           // statusCode
      expect(params[3]).toBe(true);          // success
      expect(params[4]).toBe('ok');          // responseBody
      expect(params[5]).toBe(142);           // durationMs
      expect(params[6]).toBeNull();          // error

      expect(result).toEqual(fakeRow);
    });

    it('passes null for optional fields when they are not provided', async () => {
      const fakeRow = { id: 'del-uuid-2', success: false };
      query.mockResolvedValueOnce({ rows: [fakeRow] });

      await recordDelivery({
        subscriptionId: 'sub-2',
        eventId: 'evt-2',
        success: false,
        // statusCode, responseBody, durationMs, error intentionally omitted
      });

      const [, params] = query.mock.calls[0];
      expect(params[2]).toBeNull();  // statusCode ?? null
      expect(params[4]).toBeNull();  // responseBody ?? null
      expect(params[5]).toBeNull();  // durationMs ?? null
      expect(params[6]).toBeNull();  // error ?? null
    });
  });
});
