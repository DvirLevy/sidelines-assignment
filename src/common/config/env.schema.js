const { z } = require('zod');

const mysqlUrl = z.string().regex(/^mysql:\/\/.+/, 'must be a mysql:// URL');

const envSchema = z.object({
  APP_ENV: z.enum(['dev', 'stage', 'prod']).default('dev'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug', 'silent']).default('info'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  CACHE_MAX_BYTES: z.coerce.number().int().positive().default(52428800),
  DATABASE_URL: mysqlUrl,
  TEST_DATABASE_URL: mysqlUrl.optional(),
  TEST_DATABASE_ADMIN_URL: mysqlUrl.optional(),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),
  INGEST_BATCH_SIZE: z.coerce.number().int().positive().default(1000),
  DATA_DIR: z.string().min(1).default('data'),
});

/**
 * Validates raw environment variables and fails fast with a readable message.
 * @param {NodeJS.ProcessEnv} source Raw variables, usually `process.env`.
 * @returns {z.infer<typeof envSchema>} The typed, validated environment.
 */
function parseEnv(source) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment variables: ${details}`);
  }
  return result.data;
}

module.exports = { envSchema, parseEnv };
