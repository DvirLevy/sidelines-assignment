const { OpenApiGeneratorV31 } = require('@asteasolutions/zod-to-openapi');
const { registerHealthOpenApi } = require('../../modules/health/health.openapi');
const {
  registerManualMatchesOpenApi,
} = require('../../modules/manual-matches/manual-matches.openapi');
const { registerPipelineOpenApi } = require('../../modules/pipeline/pipeline.openapi');
const { registerTestOpenApi } = require('../../modules/test/test.openapi');
const { createOpenApiRegistry } = require('./registry');

/**
 * Registers every module's paths and generates the OpenAPI document without touching env or the server.
 * @returns {object} The OpenAPI 3.1 document.
 */
function buildOpenApiDocument() {
  const registry = createOpenApiRegistry();
  registerHealthOpenApi(registry);
  registerTestOpenApi(registry);
  registerPipelineOpenApi(registry);
  registerManualMatchesOpenApi(registry);
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'Backend API', version: '1.0.0' },
  });
}

module.exports = { buildOpenApiDocument };
