/** HTTP handler for the pipeline trigger endpoint. */
class PipelineController {
  /**
   * @param {import('./pipeline.service').PipelineService} service
   */
  constructor(service) {
    this.service = service;
  }

  /**
   * @type {import('express').RequestHandler}
   */
  run = async (req, res) => {
    const { provider, file } = req.validated.body;
    res.json(await this.service.run(provider, file));
  };
}

module.exports = { PipelineController };
