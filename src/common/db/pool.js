const { createPool } = require('mysql2/promise');
const { env } = require('../config/env');

let pool;

/**
 * Returns the single MySQL connection pool of the process, creating it on first use.
 * @returns {import('mysql2/promise').Pool}
 */
function getPool() {
  pool ??= createPool({
    uri: env.DATABASE_URL,
    connectionLimit: env.DB_POOL_SIZE,
    waitForConnections: true,
    charset: 'utf8mb4_0900_ai_ci',
    timezone: 'Z',
    dateStrings: false,
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
    flags: ['-FOUND_ROWS'],
    allowPublicKeyRetrieval: true,
  });
  return pool;
}

/** Closes the pool on shutdown and after integration tests. */
async function closePool() {
  if (!pool) return;
  const current = pool;
  pool = undefined;
  await current.end();
}

module.exports = { getPool, closePool };
