const { closePool } = require('../../src/common/db/pool');
const { TestService } = require('../../src/modules/test/test.service');
const { createTestApp } = require('./helpers');

describe('GET /test and platform routes', () => {
  afterAll(closePool);

  it('returns a random integer in 0..9999 as JSON', async () => {
    const { agent } = createTestApp({ testService: new TestService({ delayMs: 5 }) });

    const res = await agent.get('/test');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(Number.isInteger(res.body.random)).toBe(true);
    expect(res.body.random).toBeGreaterThanOrEqual(0);
    expect(res.body.random).toBeLessThanOrEqual(9999);
  });

  it('serves the OpenAPI document', async () => {
    const { agent } = createTestApp();

    const res = await agent.get('/openapi.json');

    expect(res.status).toBe(200);
    expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/test', '/health']));
  });

  it('returns the central 404 shape with a request id for unknown routes', async () => {
    const { agent } = createTestApp();

    const res = await agent.get('/nope').set('x-request-id', 'abc-123');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route GET /nope not found', requestId: 'abc-123' },
    });
  });
});
