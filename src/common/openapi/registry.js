const { OpenAPIRegistry } = require('@asteasolutions/zod-to-openapi');
const { z } = require('zod');

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.array(z.string()), message: z.string() })).optional(),
    requestId: z.string().optional(),
  }),
});

/**
 * Creates the registry that feature modules register their paths on.
 * @returns {OpenAPIRegistry}
 */
function createOpenApiRegistry() {
  return new OpenAPIRegistry();
}

module.exports = { errorResponseSchema, createOpenApiRegistry };
