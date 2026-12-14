const { z } = require('zod');

const runBodySchema = z.object({
  provider: z.string().regex(/^[a-z0-9_-]{1,32}$/),
  file: z.string().min(1).max(255),
});

const runResponseSchema = z.object({
  runId: z.string(),
  provider: z.string(),
  file: z.string(),
  total: z.number().int(),
  matched: z.number().int(),
  unmatched: z.number().int(),
  manualReview: z.number().int(),
  invalid: z.number().int(),
  newManualNames: z.number().int(),
  durationMs: z.number().int(),
});

module.exports = { runBodySchema, runResponseSchema };
