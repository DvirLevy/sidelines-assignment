const { MYSQL_ERRNO, isMysqlError } = require('./mysql-errors');

const MAX_ATTEMPTS = 4;
const BASE_BACKOFF_MS = 20;

/**
 * @typedef {import('mysql2/promise').Pool | import('mysql2/promise').PoolConnection} Queryable
 */

function isRetryable(error) {
  return (
    isMysqlError(error, MYSQL_ERRNO.LOCK_DEADLOCK) ||
    isMysqlError(error, MYSQL_ERRNO.LOCK_WAIT_TIMEOUT)
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs work in one transaction on one connection and rolls back on any error. A deadlock or lock
 * wait timeout retries the whole transaction up to 3 times with a short jittered backoff.
 * @template T
 * @param {import('mysql2/promise').Pool} pool The process pool.
 * @param {(conn: import('mysql2/promise').PoolConnection) => Promise<T>} work Every statement must use `conn`.
 * @returns {Promise<T>}
 */
async function withTransaction(pool, work) {
  for (let attempt = 1; ; attempt += 1) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await work(conn);
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback().catch(() => undefined);
      if (!isRetryable(error) || attempt >= MAX_ATTEMPTS) throw error;
    } finally {
      conn.release();
    }
    await sleep(BASE_BACKOFF_MS * attempt + Math.random() * BASE_BACKOFF_MS);
  }
}

module.exports = { withTransaction };
