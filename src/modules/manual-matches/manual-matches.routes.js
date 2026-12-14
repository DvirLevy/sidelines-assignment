const { Router } = require('express');
const { validate } = require('../../common/middleware/validate');
const { idParamsSchema, listQuerySchema, resolveBodySchema } = require('./manual-matches.schemas');

function createManualMatchesRoutes(controller) {
  const router = Router();
  router.get('/', validate({ query: listQuerySchema }), controller.list);
  router.patch(
    '/:id',
    validate({ params: idParamsSchema, body: resolveBodySchema }),
    controller.resolve,
  );
  return router;
}

module.exports = { createManualMatchesRoutes };
