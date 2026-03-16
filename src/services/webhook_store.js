import { query } from '../db/pool.js';

/**
 * Persist a webhook event to the database.
 *
 * @param {object} opts
 * @param {string} opts.provider      - e.g. 'stripe', 'github', 'slack'
 * @param {string} [opts.eventType]   - e.g. 'payment_intent.succeeded'
 * @param {string} [opts.externalId]  - Provider-assigned event ID
 * @param {object} opts.payload       - Full webhook payload (stored as JSONB)
 * @param {object} [opts.headers]     - Request headers (stored as JSONB)
 * @returns {Promise<{ id: string, created_at: Date }>}
 */
export async function storeEvent({ provider, eventType, externalId, payload, headers }) {
  const sql = `
    INSERT INTO webhook_events (provider, event_type, external_id, payload, headers)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id, created_at
  `;
  const params = [
    provider,
    eventType ?? null,
    externalId ?? null,
    JSON.stringify(payload),
    headers ? JSON.stringify(headers) : null,
  ];

  const result = await query(sql, params);
  return result.rows[0];
}
