import { Router } from 'express';
import crypto from 'crypto';
import { storeEvent } from '../services/webhook_store.js';

const router = Router();

// POST /webhooks/github
router.post('/', async (req, res, next) => {
  try {
    const sig = req.headers['x-hub-signature-256'];
    const secret = process.env.GITHUB_WEBHOOK_SECRET;

    if (!sig || !secret) {
      req.log.warn({ provider: 'github' }, 'missing signature or secret');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');

    let verified = false;
    try {
      // timingSafeEqual requires equal-length buffers
      const sigBuf = Buffer.from(sig);
      const expectedBuf = Buffer.from(expected);
      verified = sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch (_) {
      verified = false;
    }

    if (!verified) {
      req.log.warn({ provider: 'github' }, 'github signature verification failed');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const eventType = req.headers['x-github-event'];
    const externalId = req.headers['x-github-delivery'];

    await storeEvent({
      provider: 'github',
      eventType,
      externalId,
      payload: req.body,
      headers: {
        'x-hub-signature-256': sig,
        'x-github-event': eventType,
        'x-github-delivery': externalId,
      },
    });

    req.log.info({ provider: 'github', eventType, externalId }, 'webhook event stored');
    return res.status(200).json({ received: true });
  } catch (err) {
    next(err);
  }
});

export default router;
