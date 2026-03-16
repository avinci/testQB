import crypto from 'crypto';
import { findActiveSubscriptions, recordDelivery } from './subscription_store.js';
import logger from '../logger.js';

/**
 * Deliver a single event payload to one subscription endpoint.
 *
 * Records the delivery outcome (success or failure) via `recordDelivery`.
 * Never throws — all errors are caught and recorded.
 *
 * @param {object} subscription
 * @param {string} subscription.id     - Subscription record ID
 * @param {string} subscription.url    - Target webhook URL
 * @param {string} subscription.secret - HMAC signing secret
 * @param {object} event
 * @param {string} event.eventId       - Internal event ID
 * @param {string} event.eventType     - Event type string
 * @param {object} event.payload       - Event payload object
 */
async function deliverToSubscription(subscription, { eventId, eventType, payload }) {
  const startMs = Date.now();

  try {
    const body = JSON.stringify({
      event_id: eventId,
      event_type: eventType,
      payload,
      delivered_at: new Date().toISOString(),
    });

    const signature = crypto
      .createHmac('sha256', subscription.secret)
      .update(body)
      .digest('hex');

    const response = await fetch(subscription.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': 'sha256=' + signature,
        'User-Agent': 'TestQB-Webhooks/1.0',
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });

    const raw = await response.text();
    const responseBody = raw.length > 1024 ? raw.slice(0, 1024) : raw;
    const durationMs = Date.now() - startMs;

    await recordDelivery({
      subscriptionId: subscription.id,
      eventId,
      statusCode: response.status,
      success: response.ok,
      responseBody,
      durationMs,
      error: null,
    });
  } catch (err) {
    try {
      await recordDelivery({
        subscriptionId: subscription.id,
        eventId,
        statusCode: null,
        success: false,
        responseBody: null,
        durationMs: Date.now() - startMs,
        error: err.message,
      });
    } catch (recordErr) {
      logger.error({ err: recordErr, originalErr: err.message, subscriptionId: subscription.id }, 'failed to record delivery error');
    }
  }
}

/**
 * Fan out an event payload to all registered, active webhook subscriptions
 * that match the given event type.
 *
 * Deliveries are dispatched concurrently via `Promise.allSettled`, so a
 * failure on one endpoint never blocks the others. This function is designed
 * to be called fire-and-forget after an inbound event is stored — it will
 * never throw.
 *
 * @param {object} opts
 * @param {string} opts.eventId    - Internal ID of the stored event record
 * @param {string} opts.eventType  - Event type string used to match subscriptions
 * @param {object} opts.payload    - Full event payload to forward
 * @returns {Promise<void>}
 */
export async function dispatchEvent({ eventId, eventType, payload }) {
  try {
    const subscriptions = await findActiveSubscriptions(eventType);

    if (!subscriptions || subscriptions.length === 0) {
      logger.debug({ eventId, eventType }, 'webhook_dispatcher: no active subscriptions, skipping');
      return;
    }

    const results = await Promise.allSettled(
      subscriptions.map((subscription) =>
        deliverToSubscription(subscription, { eventId, eventType, payload })
      )
    );

    logger.info(
      { eventId, subscriptionCount: subscriptions.length, settledCount: results.length },
      'outbound webhook dispatch complete'
    );
  } catch (err) {
    logger.error(
      { eventId, eventType, err: err.message },
      'webhook_dispatcher: unexpected error during dispatch'
    );
  }
}
