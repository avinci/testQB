import express from 'express';

/**
 * express.json() middleware that also captures the raw body buffer on req.rawBody.
 * Mount this on /webhooks/* routes before route handlers.
 */
const rawBody = express.json({
  limit: '1mb',
  verify(req, _res, buf) {
    req.rawBody = buf;
  },
});

export default rawBody;
