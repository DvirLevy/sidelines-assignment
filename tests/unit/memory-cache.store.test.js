const { MemoryCacheStore } = require('../../src/common/cache/memory-cache.store');

function createClock(start = 1000) {
  const clock = { time: start, now: () => clock.time, advance: (ms) => (clock.time += ms) };
  return clock;
}

function response(bytes, ttlMs = 100000, maxAgeMs) {
  return { status: 200, headers: {}, body: Buffer.alloc(bytes), ttlMs, maxAgeMs };
}

const HEADERS_BYTES = Buffer.byteLength(JSON.stringify({}));

describe('MemoryCacheStore', () => {
  it('evicts the least recently used entry, counting a hit as a use', () => {
    const clock = createClock();
    const store = new MemoryCacheStore({ maxBytes: 1000, now: clock.now });
    store.set('A', response(400 - HEADERS_BYTES));
    store.set('B', response(400 - HEADERS_BYTES));
    expect(store.get('A')).toBeDefined();

    store.set('C', response(400 - HEADERS_BYTES));

    expect(store.get('B')).toBeUndefined();
    expect(store.get('A')).toBeDefined();
    expect(store.get('C')).toBeDefined();
    expect(store.size).toBeLessThanOrEqual(1000);
  });

  it('evicts several entries until the new one fits and never exceeds the cap', () => {
    const store = new MemoryCacheStore({ maxBytes: 1000 });
    for (const key of ['A', 'B', 'C', 'D']) {
      store.set(key, response(250 - HEADERS_BYTES));
      expect(store.size).toBeLessThanOrEqual(1000);
    }
    expect(store.count).toBe(4);

    store.set('E', response(700 - HEADERS_BYTES));

    expect(store.size).toBeLessThanOrEqual(1000);
    expect(store.get('A')).toBeUndefined();
    expect(store.get('B')).toBeUndefined();
    expect(store.get('C')).toBeUndefined();
    expect(store.get('D')).toBeDefined();
    expect(store.get('E')).toBeDefined();
  });

  it('does not store an entry larger than the cap and leaves the store unchanged', () => {
    const store = new MemoryCacheStore({ maxBytes: 1000 });
    store.set('A', response(300));
    const sizeBefore = store.size;

    expect(store.set('BIG', response(2000))).toBe(false);

    expect(store.get('BIG')).toBeUndefined();
    expect(store.get('A')).toBeDefined();
    expect(store.size).toBe(sizeBefore);
    expect(store.count).toBe(1);
  });

  it('keeps serving an entry while hits arrive within the sliding TTL', () => {
    const clock = createClock();
    const store = new MemoryCacheStore({ maxBytes: 1000, now: clock.now });
    store.set('A', response(10, 100, 100000));

    for (let i = 0; i < 5; i += 1) {
      clock.advance(80);
      expect(store.get('A')).toBeDefined();
    }
    clock.advance(150);
    expect(store.get('A')).toBeUndefined();
    expect(store.count).toBe(0);
    expect(store.size).toBe(0);
  });

  it('stops serving at maxAge even when hits keep arriving', () => {
    const clock = createClock();
    const store = new MemoryCacheStore({ maxBytes: 1000, now: clock.now });
    store.set('A', response(10, 100, 250));

    clock.advance(80);
    expect(store.get('A')).toBeDefined();
    clock.advance(80);
    expect(store.get('A')).toBeDefined();
    clock.advance(80);
    expect(store.get('A')).toBeDefined();
    clock.advance(80);
    expect(store.get('A')).toBeUndefined();
  });

  it('defaults maxAge to three times the TTL', () => {
    const clock = createClock();
    const store = new MemoryCacheStore({ maxBytes: 1000, now: clock.now });
    store.set('A', response(10, 100));

    for (let i = 0; i < 3; i += 1) {
      clock.advance(90);
      expect(store.get('A')).toBeDefined();
    }
    clock.advance(90);
    expect(store.get('A')).toBeUndefined();
  });

  it('adjusts the total when a key is overwritten', () => {
    const store = new MemoryCacheStore({ maxBytes: 1000 });
    store.set('A', response(100));
    const first = store.size;

    store.set('A', response(300));

    expect(store.count).toBe(1);
    expect(store.size).toBe(first + 200);
  });
});
