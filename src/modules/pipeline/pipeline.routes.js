const { Router } = require('express');
const { validate } = require('../../common/middleware/validate');
const { runBodySchema } = require('./pipeline.schemas');

function createPipelineRoutes(controller) {
  const router = Router();
  router.post('/run', validate({ body: runBodySchema }), controller.run);
  return router;
}

module.exports = { createPipelineRoutes };
