CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  url         TEXT         NOT NULL,
  secret      VARCHAR(255) NOT NULL,
  event_types JSONB,
  active      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_subscriptions_active ON webhook_subscriptions(active);
