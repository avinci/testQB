/**
 * Integration tests — GET /health
 */

import { describe, it, expect } from 'vitest';
import request from 'supertest';

// Setup must be imported before the app.
import '../helpers/setup.js';
import app from '../../../src/index.js';

describe('GET /health', () => {
  it('returns 200 { status: "ok" }', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
