import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';

vi.mock('../../../src/services/webhook_store.js', () => ({
  storeEvent: vi.fn(),
}));

import { storeEvent } from '../../../src/services/webhook_store.js';
import router from '../../../src/routes/slack.js';

// Extract the POST '/' handler
const handler = router.stack[0].route.stack[0].handle;

const SECRET = 'slack_signing_secret_test';

/**
 * Compute a valid Slack v0 signature.
 * sigBasestring = 'v0:' + timestamp + ':' + rawBodyString
 */
function computeSlackSig(secret, timestamp, rawBodyStr) {
  const sigBasestring = 'v0:' + timestamp + ':' + rawBodyStr;
  return 'v0=' + crypto.createHmac('sha256', secret).update(sigBasestring).digest('hex');
}

describe('POST /webhooks/slack', () => {
  let req, res, next;
  let freshTimestamp;

  beforeEach(() => {
    vi.clearAllMocks();

    process.env.SLACK_SIGNING_SECRET = SECRET;

    // A timestamp within the 5-minute window
    freshTimestamp = String(Math.floor(Date.now() / 1000));

    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };

    next = vi.fn();
  });

  afterEach(() => {
    delete process.env.SLACK_SIGNING_SECRET;
  });

  /**
   * Build a mock req with the given body object and timestamp,
   * computing the correct Slack signature automatically.
   */
  function makeReq(bodyObj, timestamp, overrideSig) {
    const rawBodyStr = JSON.stringify(bodyObj);
    const rawBody = Buffer.from(rawBodyStr);
    const sig = overrideSig !== undefined ? overrideSig : computeSlackSig(SECRET, timestamp, rawBodyStr);
    return {
      rawBody,
      body: bodyObj,
      headers: {
        'x-slack-request-timestamp': timestamp,
        'x-slack-signature': sig,
      },
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      },
    };
  }

  it('returns 200 and calls storeEvent for event_callback with fresh timestamp', async () => {
    const bodyObj = {
      type: 'event_callback',
      event_id: 'Ev0123456789',
      event: { type: 'message', text: 'hello' },
      token: 'test_token',
    };

    req = makeReq(bodyObj, freshTimestamp);
    storeEvent.mockResolvedValueOnce({ id: 'row-uuid', created_at: new Date() });

    await handler(req, res, next);

    expect(storeEvent).toHaveBeenCalledWith({
      provider: 'slack',
      eventType: 'message',       // payload.event.type
      externalId: 'Ev0123456789', // payload.event_id
      payload: bodyObj,
      headers: {
        'x-slack-signature': req.headers['x-slack-signature'],
        'x-slack-request-timestamp': freshTimestamp,
      },
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when signature is invalid', async () => {
    const bodyObj = { type: 'event_callback', event_id: 'Ev123', event: { type: 'message' } };
    req = makeReq(bodyObj, freshTimestamp, 'v0=badhash000000000000000000000000000000000000000000000000000000000000');

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when timestamp is stale (>300 seconds old)', async () => {
    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 400);
    const bodyObj = { type: 'event_callback', event_id: 'Ev123', event: { type: 'message' } };
    // Compute signature with the stale timestamp (signature format is valid, timestamp is old)
    req = makeReq(bodyObj, staleTimestamp);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Request timestamp too old' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when x-slack-request-timestamp header is missing', async () => {
    const bodyObj = { type: 'event_callback' };
    req = makeReq(bodyObj, freshTimestamp);
    delete req.headers['x-slack-request-timestamp'];

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
  });

  it('returns 401 when x-slack-signature header is missing', async () => {
    const bodyObj = { type: 'event_callback' };
    req = makeReq(bodyObj, freshTimestamp);
    delete req.headers['x-slack-signature'];

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid signature' });
  });

  it('returns { challenge } and does NOT call storeEvent for url_verification type', async () => {
    const bodyObj = {
      type: 'url_verification',
      challenge: 'test_challenge_abc123',
      token: 'test_token',
    };
    req = makeReq(bodyObj, freshTimestamp);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ challenge: 'test_challenge_abc123' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('returns 401 when timestamp is NaN', async () => {
    const nanTimestamp = 'not-a-number';
    const bodyObj = { type: 'event_callback', event_id: 'Ev123', event: { type: 'message' } };
    // Compute signature using the NaN string as the timestamp component
    req = makeReq(bodyObj, nanTimestamp);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Request timestamp too old' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('returns 400 when url_verification is missing challenge field', async () => {
    const bodyObj = { type: 'url_verification', token: 'test' };
    req = makeReq(bodyObj, freshTimestamp);

    await handler(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Missing challenge' });
    expect(storeEvent).not.toHaveBeenCalled();
  });

  it('stores event and returns 200 for event_callback type', async () => {
    const bodyObj = {
      type: 'event_callback',
      event_id: 'Ev9999',
      event: { type: 'app_mention', text: 'hello bot' },
      token: 'test_token',
    };
    req = makeReq(bodyObj, freshTimestamp);
    storeEvent.mockResolvedValueOnce({ id: 'row-uuid-2', created_at: new Date() });

    await handler(req, res, next);

    expect(storeEvent).toHaveBeenCalledOnce();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
  });
});
