const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const swaggerUi = require('swagger-ui-express');
const { env } = require('./common/config/env');
const { errorHandler, notFoundHandler } = require('./common/errors/error-handler');
const { requestId } = require('./common/middleware/request-id');
const { requestLogger } = require('./common/middleware/request-logger');
const { buildOpenApiDocument } = require('./common/openapi/build-document');
const { createManualMatchesRoutes } = require('./modules/manual-matches/manual-matches.routes');
const { createPipelineRoutes } = require('./modules/pipeline/pipeline.routes');
const { createHealthRoutes } = require('./modules/health/health.routes');
const { createTestRoutes } = require('./modules/test/test.routes');

/**
 * Builds the Express app without listening, so Supertest and the server share it.
 * @param {ReturnType<import('./container').createContainer>} container Wired components from the composition root.
 * @returns {import('express').Express}
 */
function createApp(container) {
  const app = express();
  const openApiDocument = buildOpenApiDocument();

  app.use(requestId);
  app.use(requestLogger);

  app.get('/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS }));
  app.use(express.json({ limit: '100kb' }));
  app.use(container.cacheMiddleware);

  app.use('/health', createHealthRoutes(container.healthController));
  app.use('/test', createTestRoutes(container.testController));
  app.use('/pipeline', createPipelineRoutes(container.pipelineController));
  app.use('/manual-matches', createManualMatchesRoutes(container.manualMatchesController));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
