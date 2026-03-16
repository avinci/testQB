CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID         NOT NULL REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
  event_id        UUID         NOT NULL REFERENCES webhook_events(id) ON DELETE CASCADE,
  status_code     INTEGER,
  success         BOOLEAN      NOT NULL DEFAULT FALSE,
  response_body   TEXT,
  duration_ms     INTEGER,
  error           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_subscription_id ON webhook_deliveries(subscription_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_event_id        ON webhook_deliveries(event_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_created_at      ON webhook_deliveries(created_at);
