/** Database liveness probe. */
class HealthRepository {
  /**
   * @param {import('mysql2/promise').Pool} pool The process pool.
   */
  constructor(pool) {
    this.pool = pool;
  }

  /** Runs `SELECT 1`; rejects when the database is unreachable. */
  async ping() {
    await this.pool.query('SELECT 1');
  }
}

module.exports = { HealthRepository };
