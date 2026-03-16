CREATE TABLE IF NOT EXISTS webhook_events (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider     VARCHAR(50) NOT NULL,
  event_type   VARCHAR(255),
  external_id  VARCHAR(255),
  payload      JSONB       NOT NULL,
  headers      JSONB,
  processed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_provider    ON webhook_events(provider);
CREATE INDEX IF NOT EXISTS idx_webhook_events_event_type  ON webhook_events(event_type);
CREATE INDEX IF NOT EXISTS idx_webhook_events_external_id ON webhook_events(external_id);
CREATE INDEX IF NOT EXISTS idx_webhook_events_created_at  ON webhook_events(created_at);
