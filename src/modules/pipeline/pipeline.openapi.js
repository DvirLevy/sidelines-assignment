const { errorResponseSchema } = require('../../common/openapi/registry');
const { runBodySchema, runResponseSchema } = require('./pipeline.schemas');

function errorResponse(description) {
  return { description, content: { 'application/json': { schema: errorResponseSchema } } };
}

function registerPipelineOpenApi(registry) {
  registry.registerPath({
    method: 'post',
    path: '/pipeline/run',
    tags: ['Pipeline'],
    summary: 'Run the event-matching pipeline for one provider file',
    request: { body: { content: { 'application/json': { schema: runBodySchema } } } },
    responses: {
      200: {
        description: 'Run summary',
        content: { 'application/json': { schema: runResponseSchema } },
      },
      400: errorResponse('VALIDATION_ERROR or INVALID_FILE_PATH'),
      404: errorResponse('FILE_NOT_FOUND'),
      422: errorResponse('PARSE_ERROR'),
    },
  });
}

module.exports = { registerPipelineOpenApi };
