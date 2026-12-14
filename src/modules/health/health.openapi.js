const { z } = require('zod');

const healthUpSchema = z.object({ status: z.literal('ok'), db: z.literal('up') });
const healthDownSchema = z.object({ status: z.literal('error'), db: z.literal('down') });

function registerHealthOpenApi(registry) {
  registry.registerPath({
    method: 'get',
    path: '/health',
    tags: ['Health'],
    summary: 'Liveness check including the database',
    responses: {
      200: {
        description: 'Service and database are up',
        content: { 'application/json': { schema: healthUpSchema } },
      },
      503: {
        description: 'Database is down',
        content: { 'application/json': { schema: healthDownSchema } },
      },
    },
  });
}

module.exports = { registerHealthOpenApi };
