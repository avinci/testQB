import { query } from '../db/pool.js';

/**
 * Create a new webhook subscription.
 *
 * @param {object} opts
 * @param {string}   opts.url         - Target URL to deliver events to
 * @param {string}   opts.secret      - Signing secret for HMAC verification
 * @param {Array}    [opts.eventTypes] - Array of event type strings to subscribe to; null means all events
 * @returns {Promise<object>} The newly created subscription row
 */
export async function createSubscription({ url, secret, eventTypes }) {
  const sql = `
    INSERT INTO webhook_subscriptions (url, secret, event_types, active)
    VALUES ($1, $2, $3, TRUE)
    RETURNING *
  `;
  const params = [url, secret, eventTypes ?? null];

  const result = await query(sql, params);
  return result.rows[0];
}

/**
 * List all webhook subscriptions, newest first.
 *
 * @returns {Promise<object[]>} Array of subscription rows
 */
export async function listSubscriptions() {
  const sql = `
    SELECT * FROM webhook_subscriptions
    ORDER BY created_at DESC
  `;

  const result = await query(sql);
  return result.rows;
}

/**
 * Fetch a single subscription by ID.
 *
 * @param {string} id - UUID of the subscription
 * @returns {Promise<object|null>} The subscription row, or null if not found
 */
export async function getSubscription(id) {
  const sql = `
    SELECT * FROM webhook_subscriptions
    WHERE id = $1
  `;

  const result = await query(sql, [id]);
  return result.rows[0] ?? null;
}

/**
 * Update fields on an existing subscription.
 * Only fields that are not undefined will be included in the SET clause.
 * updated_at is always refreshed.
 *
 * @param {string} id - UUID of the subscription
 * @param {object} opts
 * @param {string}  [opts.url]        - New target URL
 * @param {Array}   [opts.eventTypes] - New event types array (pass null to clear)
 * @param {boolean} [opts.active]     - New active state
 * @returns {Promise<object|null>} The updated subscription row, or null if not found
 */
export async function updateSubscription(id, { url, eventTypes, active }) {
  const setClauses = [];
  const params = [];

  if (url !== undefined) {
    params.push(url);
    setClauses.push(`url = $${params.length}`);
  }
  if (eventTypes !== undefined) {
    params.push(eventTypes);
    setClauses.push(`event_types = $${params.length}`);
  }
  if (active !== undefined) {
    params.push(active);
    setClauses.push(`active = $${params.length}`);
  }

  // Always bump updated_at
  setClauses.push('updated_at = NOW()');

  // id is always the last positional parameter
  params.push(id);

  const sql = `
    UPDATE webhook_subscriptions
    SET ${setClauses.join(', ')}
    WHERE id = $${params.length}
    RETURNING *
  `;

  const result = await query(sql, params);
  return result.rows[0] ?? null;
}

/**
 * Delete a subscription by ID.
 *
 * @param {string} id - UUID of the subscription
 * @returns {Promise<boolean>} True if a row was deleted, false if not found
 */
export async function deleteSubscription(id) {
  const sql = `
    DELETE FROM webhook_subscriptions
    WHERE id = $1
  `;

  const result = await query(sql, [id]);
  return result.rowCount > 0;
}

/**
 * Find all active subscriptions, optionally filtered to those that match a given event type.
 * A subscription with event_types = NULL is treated as a wildcard (matches all events).
 *
 * @param {string} [eventType] - Event type string to filter by (e.g. 'payment_intent.succeeded')
 * @returns {Promise<object[]>} Array of matching active subscription rows
 */
export async function findActiveSubscriptions(eventType) {
  if (eventType !== undefined) {
    const sql = `
      SELECT * FROM webhook_subscriptions
      WHERE active = TRUE
        AND (event_types IS NULL OR event_types @> $1::jsonb)
      ORDER BY created_at
    `;
    const result = await query(sql, [JSON.stringify([eventType])]);
    return result.rows;
  }

  const sql = `
    SELECT * FROM webhook_subscriptions
    WHERE active = TRUE
    ORDER BY created_at
  `;
  const result = await query(sql);
  return result.rows;
}

/**
 * Record the outcome of a webhook delivery attempt.
 *
 * @param {object} opts
 * @param {string}  opts.subscriptionId - UUID of the subscription that was invoked
 * @param {string}  opts.eventId        - UUID of the webhook_events row being delivered
 * @param {number}  [opts.statusCode]   - HTTP status code returned by the target URL
 * @param {boolean} opts.success        - Whether the delivery was considered successful
 * @param {string}  [opts.responseBody] - Response body text from the target URL
 * @param {number}  [opts.durationMs]   - Round-trip duration in milliseconds
 * @param {string}  [opts.error]        - Error message if delivery failed with an exception
 * @returns {Promise<object>} The newly created delivery row
 */
export async function recordDelivery({ subscriptionId, eventId, statusCode, success, responseBody, durationMs, error }) {
  const sql = `
    INSERT INTO webhook_deliveries
      (subscription_id, event_id, status_code, success, response_body, duration_ms, error)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING *
  `;
  const params = [
    subscriptionId,
    eventId,
    statusCode ?? null,
    success,
    responseBody ?? null,
    durationMs ?? null,
    error ?? null,
  ];

  const result = await query(sql, params);
  return result.rows[0];
}
