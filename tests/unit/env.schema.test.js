const { parseEnv: parseRawEnv } = require('../../src/common/config/env.schema');

const parseEnv = (source) =>
  parseRawEnv({ DATABASE_URL: 'mysql://user:pass@localhost:3306/db', ...source });

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv({});
    expect(env.CACHE_MAX_BYTES).toBe(52428800);
    expect(env.PORT).toBe(3000);
    expect(env.APP_ENV).toBe('dev');
  });

  it.each(['0', 'abc', '-5', '1.5'])('rejects CACHE_MAX_BYTES=%s', (value) => {
    expect(() => parseEnv({ CACHE_MAX_BYTES: value })).toThrow(/CACHE_MAX_BYTES/);
  });

  it('requires a mysql:// DATABASE_URL', () => {
    expect(() => parseRawEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseRawEnv({ DATABASE_URL: 'postgres://x' })).toThrow(/DATABASE_URL/);
  });

  it('applies database defaults', () => {
    const env = parseEnv({});
    expect(env.DB_POOL_SIZE).toBe(10);
    expect(env.INGEST_BATCH_SIZE).toBe(1000);
    expect(env.DATA_DIR).toBe('data');
  });
});
