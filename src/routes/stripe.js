import { Router } from 'express';
import Stripe from 'stripe';
import { storeEvent } from '../services/webhook_store.js';

const stripe = new Stripe('webhook_receiver');
const router = Router();

// POST /webhooks/stripe
router.post('/', async (req, res, next) => {
  try {
    const sig = req.headers['stripe-signature'];
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      req.log.error({ provider: 'stripe' }, 'STRIPE_WEBHOOK_SECRET is not configured');
      return res.status(500).json({ error: 'Webhook not configured' });
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.rawBody, sig, secret);
    } catch (err) {
      req.log.warn({ provider: 'stripe' }, 'stripe signature verification failed');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const eventType = event.type;
    const externalId = event.id;

    await storeEvent({
      provider: 'stripe',
      eventType,
      externalId,
      payload: event,
      headers: {
        'stripe-signature': sig,
      },
    });

    req.log.info({ provider: 'stripe', eventType, externalId }, 'webhook event stored');
    return res.status(200).json({ received: true });
  } catch (err) {
    next(err);
  }
});

export default router;
