const { errorResponseSchema } = require('../../common/openapi/registry');
const {
  idParamsSchema,
  listQuerySchema,
  manualMatchListSchema,
  manualMatchSchema,
  resolveBodySchema,
} = require('./manual-matches.schemas');

function errorResponse(description) {
  return { description, content: { 'application/json': { schema: errorResponseSchema } } };
}

function registerManualMatchesOpenApi(registry) {
  registry.registerPath({
    method: 'get',
    path: '/manual-matches',
    tags: ['Manual matches'],
    summary: 'List names waiting for (or already given) a manual mapping',
    request: { query: listQuerySchema },
    responses: {
      200: {
        description: 'Manual matches ordered by id',
        content: { 'application/json': { schema: manualMatchListSchema } },
      },
      400: errorResponse('Invalid query'),
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/manual-matches/{id}',
    tags: ['Manual matches'],
    summary: 'Resolve a pending name to a Provider 2 contender',
    request: {
      params: idParamsSchema,
      body: { content: { 'application/json': { schema: resolveBodySchema } } },
    },
    responses: {
      200: {
        description: 'The resolved manual match',
        content: { 'application/json': { schema: manualMatchSchema } },
      },
      400: errorResponse('Invalid body or unknown contender (VALIDATION_ERROR)'),
      404: errorResponse('Unknown id (NOT_FOUND)'),
      409: errorResponse('Already resolved (ALREADY_RESOLVED)'),
    },
  });
}

module.exports = { registerManualMatchesOpenApi };
