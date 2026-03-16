import { Router } from 'express';
import crypto from 'crypto';
import {
  createSubscription,
  listSubscriptions,
  getSubscription,
  updateSubscription,
  deleteSubscription,
} from '../services/subscription_store.js';

const router = Router();

// POST / — Create a subscription
router.post('/', async (req, res, next) => {
  try {
    const { url } = req.body;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'url is required' });
    }

    const secret = crypto.randomBytes(32).toString('hex');
    const subscription = await createSubscription({
      url,
      secret,
      eventTypes: req.body.event_types ?? null,
    });

    return res.status(201).json(subscription);
  } catch (err) {
    next(err);
  }
});

// GET / — List all subscriptions
router.get('/', async (req, res, next) => {
  try {
    const subscriptions = await listSubscriptions();
    const sanitized = subscriptions.map(({ secret, ...rest }) => rest);
    return res.status(200).json(sanitized);
  } catch (err) {
    next(err);
  }
});

// GET /:id — Get one subscription
router.get('/:id', async (req, res, next) => {
  try {
    const subscription = await getSubscription(req.params.id);

    if (subscription === null) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    const { secret, ...rest } = subscription;
    return res.status(200).json(rest);
  } catch (err) {
    next(err);
  }
});

// PUT /:id — Update a subscription
router.put('/:id', async (req, res, next) => {
  try {
    const subscription = await updateSubscription(req.params.id, {
      url: req.body.url,
      eventTypes: req.body.event_types,
      active: req.body.active,
    });

    if (subscription === null) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    const { secret, ...rest } = subscription;
    return res.status(200).json(rest);
  } catch (err) {
    next(err);
  }
});

// DELETE /:id — Delete a subscription
router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await deleteSubscription(req.params.id);

    if (deleted === false) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    return res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
