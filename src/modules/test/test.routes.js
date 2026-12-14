const { Router } = require('express');

function createTestRoutes(controller) {
  const router = Router();
  router.get('/', controller.get);
  return router;
}

module.exports = { createTestRoutes };
