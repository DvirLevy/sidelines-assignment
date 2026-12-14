const { z } = require('zod');
const { errorResponseSchema } = require('../../common/openapi/registry');

const testResponseSchema = z.object({ random: z.number().int().min(0).max(9999) });

function registerTestOpenApi(registry) {
  registry.registerPath({
    method: 'get',
    path: '/test',
    tags: ['Test'],
    summary: 'Slow route (2 s) returning a random number; cached for 5 minutes',
    responses: {
      200: {
        description: 'Random number',
        content: { 'application/json': { schema: testResponseSchema } },
      },
      500: {
        description: 'Unexpected error',
        content: { 'application/json': { schema: errorResponseSchema } },
      },
    },
  });
}

module.exports = { registerTestOpenApi };
