/**
 * Integration tests — POST /webhooks/slack
 *
 * Slack uses real HMAC-SHA256 with a timestamp-based replay-protection check.
 * We use computeSlackSignature() and a fresh timestamp so the 5-minute window
 * is always satisfied (unless we deliberately use a stale one).
 */

import { describe, it, expect } from 'vitest';
import request from 'supertest';

import { computeSlackSignature } from '../helpers/setup.js';
import app from '../../../src/index.js';

const SECRET = process.env.SLACK_SIGNING_SECRET; // 'test_slack_signing_secret'

/** Returns the current Unix time in seconds as a string. */
function freshTimestamp() {
  return Math.floor(Date.now() / 1000).toString();
}

describe('POST /webhooks/slack', () => {
  const payload = {
    type: 'event_callback',
    event_id: 'Ev0001',
    event: { type: 'message', text: 'hello' },
  };

  it('returns 200 { received: true } with a valid signature', async () => {
    const timestamp = freshTimestamp();
    const bodyStr = JSON.stringify(payload);
    const sig = computeSlackSignature(bodyStr, timestamp, SECRET);

    const res = await request(app)
      .post('/webhooks/slack')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', sig)
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
  });

  it('returns 401 with an invalid signature', async () => {
    const timestamp = freshTimestamp();

    const res = await request(app)
      .post('/webhooks/slack')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', 'v0=badsignature')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });

  it('returns 401 when the timestamp is stale (> 5 minutes old)', async () => {
    const staleTimestamp = (Math.floor(Date.now() / 1000) - 301).toString();
    const bodyStr = JSON.stringify(payload);
    const sig = computeSlackSignature(bodyStr, staleTimestamp, SECRET);

    const res = await request(app)
      .post('/webhooks/slack')
      .set('x-slack-request-timestamp', staleTimestamp)
      .set('x-slack-signature', sig)
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Request timestamp too old' });
  });

  it('returns 200 { challenge } for a url_verification event', async () => {
    const challengePayload = {
      type: 'url_verification',
      challenge: 'my_random_challenge_string',
      token: 'test_token',
    };

    const timestamp = freshTimestamp();
    const bodyStr = JSON.stringify(challengePayload);
    const sig = computeSlackSignature(bodyStr, timestamp, SECRET);

    const res = await request(app)
      .post('/webhooks/slack')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', sig)
      .set('Content-Type', 'application/json')
      .send(challengePayload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ challenge: 'my_random_challenge_string' });
  });

  it('returns 401 when required headers are missing', async () => {
    const res = await request(app)
      .post('/webhooks/slack')
      // intentionally omit both slack headers
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });
});
