/**
 * Shared integration test setup.
 *
 * Import this file (or let vitest pick it up via setupFiles) before running
 * integration tests.  It:
 *   - Sets safe environment variables so the app boots without real secrets.
 *   - Mocks src/db/pool.js so no real Postgres connection is attempted.
 *   - Mocks stripe so constructEvent is controllable per-test.
 *   - Mocks pino so the app never tries to spawn pino-pretty in tests.
 *   - Exports signature-computation helpers for GitHub and Slack tests.
 */

import crypto from 'crypto';
import { vi } from 'vitest';

// ── Environment ──────────────────────────────────────────────────────────────

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe_secret';
process.env.GITHUB_WEBHOOK_SECRET = 'test_github_secret';
process.env.SLACK_SIGNING_SECRET = 'test_slack_signing_secret';

// ── Mock: pino ────────────────────────────────────────────────────────────────
// Prevent pino-pretty transport from being spawned.  Must be declared before
// any module that imports pino (i.e. before importing the app).

const noop = () => {};

const silentLogger = {
  trace: noop,
  debug: noop,
  info: noop,
  warn: noop,
  error: noop,
  fatal: noop,
  child() {
    return silentLogger;
  },
};

vi.mock('pino', () => ({
  default: () => silentLogger,
}));

// ── Mock: src/db/pool.js ──────────────────────────────────────────────────────
// Return a stable fake row so storeEvent() resolves without a real DB.

export const mockQuery = vi.fn().mockResolvedValue({
  rows: [{ id: 'test-uuid', created_at: new Date('2024-01-01') }],
});

vi.mock('../../../src/db/pool.js', () => ({
  pool: {},
  query: mockQuery,
}));

// ── Mock: stripe ──────────────────────────────────────────────────────────────
// Export the mock function so individual tests can override it (e.g. make it
// throw to simulate signature failures).

export const mockConstructEvent = vi.fn().mockReturnValue({
  id: 'evt_test_123',
  type: 'payment_intent.succeeded',
  data: { object: {} },
});

vi.mock('stripe', () => {
  const MockStripe = vi.fn().mockImplementation(() => ({
    webhooks: {
      constructEvent: mockConstructEvent,
    },
  }));
  return { default: MockStripe };
});

// ── Signature helpers ─────────────────────────────────────────────────────────

/**
 * Compute the GitHub webhook HMAC-SHA256 signature over a body string.
 *
 * @param {string | Buffer} body   - The exact bytes that will be sent on the wire.
 * @param {string}          secret - The shared secret (defaults to the env value set above).
 * @returns {string}  "sha256=<hex>"
 */
export function computeGitHubSignature(
  body,
  secret = process.env.GITHUB_WEBHOOK_SECRET,
) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(body);
  return 'sha256=' + hmac.digest('hex');
}

/**
 * Compute the Slack request signature.
 *
 * @param {string | Buffer} body      - The exact bytes that will be sent on the wire.
 * @param {string}          timestamp - Unix seconds as a string.
 * @param {string}          secret    - The signing secret (defaults to the env value set above).
 * @returns {string}  "v0=<hex>"
 */
export function computeSlackSignature(
  body,
  timestamp,
  secret = process.env.SLACK_SIGNING_SECRET,
) {
  const sigBasestring = 'v0:' + timestamp + ':' + body.toString();
  return (
    'v0=' +
    crypto.createHmac('sha256', secret).update(sigBasestring).digest('hex')
  );
}
