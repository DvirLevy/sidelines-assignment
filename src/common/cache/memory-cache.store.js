/**
 * @typedef {object} CachedResponse
 * @property {number} status
 * @property {Record<string, string | string[] | number>} headers
 * @property {Buffer} body
 */

/**
 * @typedef {CachedResponse & { size: number, createdAt: number, lastAccessAt: number, ttlMs: number, maxAgeMs: number }} CacheEntry
 */

/** In-memory response cache with sliding TTL, absolute max age and byte-bounded LRU eviction. */
class MemoryCacheStore {
  #entries = new Map();
  #totalBytes = 0;
  #maxBytes;
  #now;

  /**
   * @param {{ maxBytes: number, now?: () => number }} options Byte cap and an injectable clock.
   */
  constructor({ maxBytes, now = Date.now }) {
    this.#maxBytes = maxBytes;
    this.#now = now;
  }

  /** Total bytes currently stored. */
  get size() {
    return this.#totalBytes;
  }

  /** Number of stored entries. */
  get count() {
    return this.#entries.size;
  }

  /**
   * Returns a live entry and marks it most recently used; expired entries are removed lazily.
   * @param {string} key Cache key.
   * @returns {CacheEntry | undefined}
   */
  get(key) {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    const now = this.#now();
    if (now >= entry.lastAccessAt + entry.ttlMs || now >= entry.createdAt + entry.maxAgeMs) {
      this.#remove(key, entry);
      return undefined;
    }
    entry.lastAccessAt = now;
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry;
  }

  /**
   * Stores a response, evicting least recently used entries until it fits.
   * @param {string} key Cache key.
   * @param {CachedResponse & { ttlMs: number, maxAgeMs?: number }} response Response and its limits.
   * @returns {boolean} False when the entry alone exceeds the byte cap and was not stored.
   */
  set(key, { status, headers, body, ttlMs, maxAgeMs = 3 * ttlMs }) {
    const size = body.length + Buffer.byteLength(JSON.stringify(headers));
    if (size > this.#maxBytes) return false;

    const existing = this.#entries.get(key);
    if (existing) this.#remove(key, existing);

    for (const [oldestKey, oldest] of this.#entries) {
      if (this.#totalBytes + size <= this.#maxBytes) break;
      this.#remove(oldestKey, oldest);
    }

    const now = this.#now();
    this.#entries.set(key, {
      status,
      headers,
      body,
      size,
      createdAt: now,
      lastAccessAt: now,
      ttlMs,
      maxAgeMs,
    });
    this.#totalBytes += size;
    return true;
  }

  #remove(key, entry) {
    this.#entries.delete(key);
    this.#totalBytes -= entry.size;
  }
}

module.exports = { MemoryCacheStore };
