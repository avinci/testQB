import 'dotenv/config';
import express from 'express';
import logger from './logger.js';
import rawBody from './middleware/raw_body.js';
import requestLogger from './middleware/request_logger.js';
import stripeRouter from './routes/stripe.js';
import githubRouter from './routes/github.js';
import slackRouter from './routes/slack.js';
import subscriptionsRouter from './routes/subscriptions.js';

const app = express();

// ── Middleware ────────────────────────────────────────────────────────────────

// Parse raw body + JSON for all /webhooks/* routes (signature verification needs rawBody)
app.use('/webhooks/*', rawBody);

// JSON body parsing for non-webhook routes
app.use(express.json());

// Request logging (generates requestId, binds req.log)
app.use(requestLogger);

// ── Routes ────────────────────────────────────────────────────────────────────

app.use('/webhooks/stripe', stripeRouter);
app.use('/webhooks/github', githubRouter);
app.use('/webhooks/slack', slackRouter);
app.use('/api/subscriptions', subscriptionsRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ── Global error handler ──────────────────────────────────────────────────────

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const log = req.log || logger;
  log.error({ err }, 'unhandled error');
  res.status(500).json({ error: 'Internal Server Error' });
});

// ── Server startup ────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;

// Only listen when run directly (not imported by tests)
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    logger.info({ port: PORT }, 'server started');
  });
}

export default app;
