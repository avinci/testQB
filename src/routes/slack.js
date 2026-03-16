import { Router } from 'express';
import crypto from 'crypto';
import { storeEvent } from '../services/webhook_store.js';

const router = Router();

// POST /webhooks/slack
router.post('/', async (req, res, next) => {
  try {
    const timestamp = req.headers['x-slack-request-timestamp'];
    const sig = req.headers['x-slack-signature'];
    const secret = process.env.SLACK_SIGNING_SECRET;

    if (!timestamp || !sig || !secret) {
      req.log.warn({ provider: 'slack' }, 'missing timestamp, signature, or secret');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    // Reject stale requests (> 5 minutes old)
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSeconds - Number(timestamp)) > 300) {
      req.log.warn({ provider: 'slack', timestamp }, 'slack request timestamp is stale');
      return res.status(401).json({ error: 'Request timestamp too old' });
    }

    const sigBasestring = 'v0:' + timestamp + ':' + req.rawBody.toString();
    const expected = 'v0=' + crypto.createHmac('sha256', secret).update(sigBasestring).digest('hex');

    let verified = false;
    try {
      const sigBuf = Buffer.from(sig);
      const expectedBuf = Buffer.from(expected);
      verified = sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch (_) {
      verified = false;
    }

    if (!verified) {
      req.log.warn({ provider: 'slack' }, 'slack signature verification failed');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const payload = req.body;

    // Handle Slack URL verification challenge
    if (payload.type === 'url_verification') {
      return res.status(200).json({ challenge: payload.challenge });
    }

    const eventType = payload.event?.type || payload.type;
    const externalId = payload.event_id;

    await storeEvent({
      provider: 'slack',
      eventType,
      externalId,
      payload,
      headers: {
        'x-slack-signature': sig,
        'x-slack-request-timestamp': timestamp,
      },
    });

    req.log.info({ provider: 'slack', eventType, externalId }, 'webhook event stored');
    return res.status(200).json({ received: true });
  } catch (err) {
    next(err);
  }
});

export default router;
