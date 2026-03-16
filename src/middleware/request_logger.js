import { v4 as uuidv4 } from 'uuid';
import logger from '../logger.js';

/**
 * Request logging middleware.
 * - Generates / forwards a requestId
 * - Binds a pino child logger to req.log
 * - Logs request received + response completed
 */
export default function requestLogger(req, res, next) {
  const requestId = req.headers['x-request-id'] || uuidv4();
  const start = Date.now();

  req.log = logger.child({ requestId });

  req.log.info(
    {
      method: req.method,
      url: req.url,
      'content-length': req.headers['content-length'],
    },
    'request received',
  );

  res.on('finish', () => {
    const duration = Date.now() - start;
    req.log.info(
      {
        statusCode: res.statusCode,
        durationMs: duration,
      },
      'response completed',
    );
  });

  next();
}
