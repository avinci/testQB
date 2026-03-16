import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock uuid and logger before importing the middleware
vi.mock('uuid', () => ({
  v4: vi.fn(() => 'generated-uuid-1234'),
}));

vi.mock('../../../src/logger.js', () => ({
  default: {
    child: vi.fn(),
  },
}));

import { v4 as uuidv4 } from 'uuid';
import logger from '../../../src/logger.js';
import requestLogger from '../../../src/middleware/request_logger.js';

describe('requestLogger middleware', () => {
  let req, res, next, mockChildLogger;

  beforeEach(() => {
    vi.clearAllMocks();

    mockChildLogger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    };

    logger.child.mockReturnValue(mockChildLogger);

    // Event listener map for res
    const listeners = {};
    res = {
      statusCode: 200,
      on: vi.fn((event, cb) => {
        listeners[event] = cb;
      }),
      emit: (event) => listeners[event]?.(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };

    next = vi.fn();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('uses x-request-id header when present', () => {
    req = {
      headers: {
        'x-request-id': 'existing-request-id',
        'content-length': '100',
      },
      method: 'POST',
      url: '/webhooks/stripe',
    };

    requestLogger(req, res, next);

    expect(logger.child).toHaveBeenCalledWith({ requestId: 'existing-request-id' });
    expect(uuidv4).not.toHaveBeenCalled();
  });

  it('generates a uuid when x-request-id header is missing', () => {
    req = {
      headers: {
        'content-length': '50',
      },
      method: 'GET',
      url: '/health',
    };

    requestLogger(req, res, next);

    expect(uuidv4).toHaveBeenCalledOnce();
    expect(logger.child).toHaveBeenCalledWith({ requestId: 'generated-uuid-1234' });
  });

  it('attaches child logger to req.log', () => {
    req = {
      headers: { 'x-request-id': 'req-id-abc' },
      method: 'POST',
      url: '/webhooks/github',
    };

    requestLogger(req, res, next);

    expect(req.log).toBe(mockChildLogger);
  });

  it('logs "request received" with correct fields', () => {
    req = {
      headers: {
        'x-request-id': 'req-id-log',
        'content-length': '256',
      },
      method: 'POST',
      url: '/webhooks/slack',
    };

    requestLogger(req, res, next);

    expect(mockChildLogger.info).toHaveBeenCalledWith(
      {
        method: 'POST',
        url: '/webhooks/slack',
        'content-length': '256',
      },
      'request received',
    );
  });

  it('logs "response completed" on finish event with statusCode and durationMs', () => {
    req = {
      headers: { 'x-request-id': 'req-id-finish' },
      method: 'POST',
      url: '/webhooks/stripe',
    };

    requestLogger(req, res, next);

    // Simulate the response finishing
    res.emit('finish');

    // Should have been called twice: once for "request received", once for "response completed"
    expect(mockChildLogger.info).toHaveBeenCalledTimes(2);

    const secondCall = mockChildLogger.info.mock.calls[1];
    expect(secondCall[0]).toMatchObject({
      statusCode: 200,
    });
    expect(typeof secondCall[0].durationMs).toBe('number');
    expect(secondCall[1]).toBe('response completed');
  });

  it('calls next()', () => {
    req = {
      headers: { 'x-request-id': 'req-id-next' },
      method: 'GET',
      url: '/health',
    };

    requestLogger(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(); // called with no args
  });
});
