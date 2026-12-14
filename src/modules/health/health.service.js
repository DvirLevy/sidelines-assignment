/** Reports whether the service's dependencies are reachable. */
class HealthService {
  /**
   * @param {import('./health.repository').HealthRepository} repository
   * @param {{ error: Function }} logger
   */
  constructor(repository, logger) {
    this.repository = repository;
    this.logger = logger;
  }

  /**
   * Checks the database.
   * @returns {Promise<boolean>} True when the database answers.
   */
  async isDatabaseUp() {
    try {
      await this.repository.ping();
      return true;
    } catch (error) {
      this.logger.error('Database health check failed', { code: error?.code });
      return false;
    }
  }
}

module.exports = { HealthService };
