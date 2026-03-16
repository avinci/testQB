import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';

vi.mock('../../../src/services/webhook_store.js', () => ({
  storeEvent: vi.fn(),
}));

import { storeEvent } from '../../../src/services/webhook_store.js';
import router from '../../../src/routes/github.js';

// Extract the POST '/' handler
const handler = router.stack[0].route.stack[0].handle;

const SECRET = 'github_webhook_secret_test';

/**
 * Compute a valid GitHub HMAC-SHA256 signature for the given body buffer.
 */
function computeGithubSig(secret, bodyBuffer) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(bodyBuffer).digest('hex');
}

describe('POST /webhooks/github', () => {
  let req, res, next;
  const payloadObj = { ref: 'refs/heads/main', repository: { full_name: 'octocat/hello-world' } };
  const rawBody = Buffer.from(JSON.stringify(payloadObj));

  beforeEach(() => {
    vi.clearAllMocks();

    process.env.GITHUB_WEBHOOK_SECRET = SECRET;

    const validSig = computeGithubSig(SECRET, rawBody);

    req = {
      rawBody,
      body: payloadObj,
      headers: {
        'x-hub-signature-256': validSig,
        'x-github-event': 'push',
        'x-github-delivery': 'delivery-uuid-123',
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
    delete process.env.GITHUB_WEBHOOK_SECRET;
  });

  it('returns 200 and calls storeEvent with correct args when HMAC is valid', async () => {
    storeEvent.mockResolvedValueOnce({ id: 'row-uuid', created_at: new Date() });

    await handler(req, res, next);

    expect(storeEvent).toHaveBeenCalledWith({
      provider: 'github',
      eventType: 'push',
      externalId: 'delivery-uuid-123',
      payload: payloadObj,
      headers: {
        'x-hub-signature-256': req.headers['x-hub-signature-256'],
        'x-github-event': 'push',
        'x-github-delivery': 'delivery-uuid-123',
      },
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when HMAC signature is invalid', async () => {
    req.headers['x-hub-signature-256'] = 'sha256=badhash000000000000000000000000000000000000000000000000000000000000';

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when x-hub-signature-256 header is missing', async () => {
    delete req.headers['x-hub-signature-256'];

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when body has been tampered (valid format, wrong content)', async () => {
    // The signature was computed over `rawBody`; now we swap in a different raw body
    req.rawBody = Buffer.from(JSON.stringify({ ref: 'refs/heads/evil', repository: { full_name: 'hacker/pwned' } }));
    // Headers still carry the original (valid-format but wrong-content) signature
    // so length matches but digest doesn't

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
    expect(storeEvent).not.toHaveBeenCalled();
  });
});
