/** HTTP handler for the health endpoint. */
class HealthController {
  /**
   * @param {import('./health.service').HealthService} service
   */
  constructor(service) {
    this.service = service;
  }

  /**
   * @type {import('express').RequestHandler}
   */
  get = async (_req, res) => {
    const up = await this.service.isDatabaseUp();
    res
      .status(up ? 200 : 503)
      .json(up ? { status: 'ok', db: 'up' } : { status: 'error', db: 'down' });
  };
}

module.exports = { HealthController };
