const { createCountingService, createTestApp } = require('./helpers');

const LONG = { ttlMs: 300000 };

describe('cache middleware', () => {
  it('coalesces 5 parallel identical requests into one handler run (TTL > 60 s)', async () => {
    const testService = createCountingService();
    const { agent } = createTestApp({ testService, cacheConfig: { 'GET /test': LONG } });

    const responses = await Promise.all(Array.from({ length: 5 }, () => agent.get('/test')));

    expect(testService.calls).toBe(1);
    const randoms = responses.map((r) => r.body.random);
    expect(new Set(randoms).size).toBe(1);
    responses.forEach((r) => expect(r.status).toBe(200));
  });

  it('serves a sequential second request from cache', async () => {
    const testService = createCountingService();
    const { agent, container } = createTestApp({
      testService,
      cacheConfig: { 'GET /test': LONG },
    });

    const first = await agent.get('/test');
    const second = await agent.get('/test');

    expect(second.body.random).toBe(first.body.random);
    expect(second.headers['content-type']).toBe(first.headers['content-type']);
    expect(testService.calls).toBe(1);
    expect(container.cacheStore.count).toBe(1);
  });

  it('keeps the follower request id rather than the leader one', async () => {
    const testService = createCountingService();
    const { agent } = createTestApp({ testService, cacheConfig: { 'GET /test': LONG } });

    const [a, b] = await Promise.all([
      agent.get('/test').set('x-request-id', 'req-a'),
      agent.get('/test').set('x-request-id', 'req-b'),
    ]);

    expect(a.headers['x-request-id']).toBe('req-a');
    expect(b.headers['x-request-id']).toBe('req-b');
  });

  it('uses separate entries for different query strings', async () => {
    const testService = createCountingService();
    const { agent } = createTestApp({ testService, cacheConfig: { 'GET /test': LONG } });

    await agent.get('/test?a=1');
    await agent.get('/test?a=2');
    await agent.get('/test?a=1');

    expect(testService.calls).toBe(2);
  });

  it('does not coalesce when ttlMs is exactly 60000, but still caches afterwards', async () => {
    const testService = createCountingService();
    const { agent } = createTestApp({
      testService,
      cacheConfig: { 'GET /test': { ttlMs: 60000 } },
    });

    await Promise.all([agent.get('/test'), agent.get('/test')]);
    expect(testService.calls).toBe(2);

    await agent.get('/test');
    expect(testService.calls).toBe(2);
  });

  it('never caches a route that is not in the config', async () => {
    const testService = createCountingService({ delayMs: 5 });
    const { agent, container } = createTestApp({ testService, cacheConfig: {} });

    await agent.get('/test');
    await agent.get('/test');

    expect(testService.calls).toBe(2);
    expect(container.cacheStore.count).toBe(0);
  });

  it('shares the same 500 with all waiters, does not cache it, and re-runs the handler later', async () => {
    const testService = createCountingService({ fail: true });
    const { agent, container } = createTestApp({
      testService,
      cacheConfig: { 'GET /test': LONG },
    });

    const responses = await Promise.all(Array.from({ length: 3 }, () => agent.get('/test')));

    expect(testService.calls).toBe(1);
    responses.forEach((r) => {
      expect(r.status).toBe(500);
      expect(r.body.error.code).toBe('INTERNAL_ERROR');
      expect(r.body.error.message).toBe('Internal server error');
    });
    expect(container.cacheStore.count).toBe(0);

    await agent.get('/test');
    expect(testService.calls).toBe(2);
  });

  it('does not cache a 404', async () => {
    const { agent, container } = createTestApp({ cacheConfig: { 'GET /missing': LONG } });

    const first = await agent.get('/missing');
    await agent.get('/missing');

    expect(first.status).toBe(404);
    expect(first.body.error.code).toBe('NOT_FOUND');
    expect(container.cacheStore.count).toBe(0);
  });
});
