/** HTTP handler for the sample `/test` route. */
class TestController {
  /**
   * @param {import('./test.service').TestService} service
   */
  constructor(service) {
    this.service = service;
  }

  /**
   * @type {import('express').RequestHandler}
   */
  get = async (_req, res) => {
    res.json({ random: await this.service.generateRandomNumber() });
  };
}

module.exports = { TestController };
