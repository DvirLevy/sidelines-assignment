const { Router } = require('express');

function createHealthRoutes(controller) {
  const router = Router();
  router.get('/', controller.get);
  return router;
}

module.exports = { createHealthRoutes };
