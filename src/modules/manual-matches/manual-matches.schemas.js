const { z } = require('zod');

const listQuerySchema = z.object({
  status: z.enum(['pending', 'resolved']).optional(),
});

const idParamsSchema = z.object({
  id: z.string().regex(/^[1-9]\d{0,19}$/, 'must be a positive integer'),
});

const resolveBodySchema = z.object({
  p2ContenderId: z.string().min(1).max(32),
});

const manualMatchSchema = z.object({
  id: z.string(),
  rawName: z.string(),
  normalizedName: z.string(),
  firstSeenProvider: z.string(),
  suggestedContenderId: z.string().nullable(),
  suggestedScore: z.number().nullable(),
  status: z.enum(['pending', 'resolved']),
  p2ContenderId: z.string().nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
});

const manualMatchListSchema = z.object({ items: z.array(manualMatchSchema) });

module.exports = {
  listQuerySchema,
  idParamsSchema,
  resolveBodySchema,
  manualMatchSchema,
  manualMatchListSchema,
};
