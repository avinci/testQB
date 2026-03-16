/**
 * Integration tests — POST /webhooks/github
 *
 * GitHub uses real HMAC-SHA256 computed in the route handler over req.rawBody.
 * We use computeGitHubSignature() to produce matching signatures against the
 * exact bytes supertest will put on the wire.
 */

import { describe, it, expect } from 'vitest';
import request from 'supertest';

import { computeGitHubSignature } from '../helpers/setup.js';
import app from '../../../src/index.js';

const SECRET = process.env.GITHUB_WEBHOOK_SECRET; // 'test_github_secret'

describe('POST /webhooks/github', () => {
  const payload = { action: 'opened', repository: { full_name: 'owner/repo' } };

  it('returns 200 { received: true } with a valid HMAC signature', async () => {
    // supertest serialises the object with JSON.stringify when using .send(object)
    const bodyStr = JSON.stringify(payload);
    const sig = computeGitHubSignature(bodyStr, SECRET);

    const res = await request(app)
      .post('/webhooks/github')
      .set('x-hub-signature-256', sig)
      .set('x-github-event', 'push')
      .set('x-github-delivery', 'test-delivery-id')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
  });

  it('returns 401 with a wrong HMAC signature', async () => {
    const badSig = 'sha256=0000000000000000000000000000000000000000000000000000000000000000';

    const res = await request(app)
      .post('/webhooks/github')
      .set('x-hub-signature-256', badSig)
      .set('x-github-event', 'push')
      .set('x-github-delivery', 'test-delivery-id')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });

  it('returns 401 when x-hub-signature-256 header is missing', async () => {
    const res = await request(app)
      .post('/webhooks/github')
      // intentionally omit x-hub-signature-256
      .set('x-github-event', 'push')
      .set('x-github-delivery', 'test-delivery-id')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });

  it('returns 401 when body has been tampered with after signing', async () => {
    // Sign the original payload but send a different one
    const originalBody = JSON.stringify(payload);
    const sig = computeGitHubSignature(originalBody, SECRET);

    const tamperedPayload = { ...payload, action: 'deleted' };

    const res = await request(app)
      .post('/webhooks/github')
      .set('x-hub-signature-256', sig)
      .set('x-github-event', 'push')
      .set('x-github-delivery', 'test-delivery-id')
      .set('Content-Type', 'application/json')
      .send(tamperedPayload);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'Invalid signature' });
  });
});
