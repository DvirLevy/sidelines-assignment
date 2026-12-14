const COALESCE_THRESHOLD_MS = 60000;
const EXCLUDED_HEADERS = new Set(['x-request-id', 'set-cookie', 'content-length', 'etag', 'date']);

function replay(res, captured) {
  res.status(captured.status).set(captured.headers).send(captured.body);
}

/**
 * Builds the global caching middleware: per-route opt-in via a config map, a shared store, and
 * coalescing of concurrent identical misses when the route TTL exceeds one minute.
 * @param {{ store: import('../cache/memory-cache.store').MemoryCacheStore, config: Record<string, import('../config/cache.config').RouteCacheConfig>, logger: import('winston').Logger }} deps
 * @returns {import('express').RequestHandler}
 */
function createCacheMiddleware({ store, config, logger }) {
  const inFlight = new Map();

  return function cache(req, res, next) {
    const routeConfig = config[`${req.method} ${req.path}`];
    if (!routeConfig) {
      next();
      return;
    }

    const key = `${req.method} ${req.originalUrl}`;

    const hit = store.get(key);
    if (hit) {
      logger.debug('cache hit', { key });
      replay(res, hit);
      return;
    }

    const coalesce = routeConfig.ttlMs > COALESCE_THRESHOLD_MS;
    const leader = coalesce ? inFlight.get(key) : undefined;
    if (leader) {
      logger.debug('cache coalesced', { key });
      leader.then((captured) => (captured ? replay(res, captured) : next())).catch(next);
      return;
    }

    let settle;
    const promise = new Promise((resolve) => {
      settle = (captured) => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
        resolve(captured);
      };
    });
    if (coalesce) inFlight.set(key, promise);

    let body = null;
    const originalSend = res.send;
    res.send = function send(payload) {
      if (typeof payload === 'string' || Buffer.isBuffer(payload)) {
        body = Buffer.from(payload);
      }
      return originalSend.call(this, payload);
    };

    res.once('finish', () => {
      const headers = {};
      for (const [name, value] of Object.entries(res.getHeaders())) {
        if (!EXCLUDED_HEADERS.has(name)) headers[name] = value;
      }
      const captured = { status: res.statusCode, headers, body: body ?? Buffer.alloc(0) };
      if (res.statusCode >= 200 && res.statusCode < 300) {
        store.set(key, { ...captured, ttlMs: routeConfig.ttlMs, maxAgeMs: routeConfig.maxAgeMs });
      }
      settle(captured);
    });
    res.once('close', () => settle(null));

    next();
  };
}

module.exports = { createCacheMiddleware };
