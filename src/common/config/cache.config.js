/**
 * @typedef {object} RouteCacheConfig
 * @property {number} ttlMs Sliding time-to-live in milliseconds.
 * @property {number} [maxAgeMs] Absolute lifetime cap in milliseconds; defaults to 3 x ttlMs.
 */

/** @type {Record<string, RouteCacheConfig>} Cache settings keyed by "METHOD /exact/path". */
const cacheConfig = {
  'GET /test': { ttlMs: 300000, maxAgeMs: 900000 },
};

module.exports = { cacheConfig };
