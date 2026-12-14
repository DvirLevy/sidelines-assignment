const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { parse } = require('csv-parse/sync');
const { z } = require('zod');
const { chunk } = require('../../common/db/chunk');
const { tokenSortKey } = require('../../common/normalize/name');

const contenderRowSchema = z.object({
  contender_id: z.string().min(1).max(32),
  first_name: z.string().min(1).max(128),
  last_name: z.string().min(1).max(128),
});

const eventRowSchema = z.object({
  event_id: z.string().min(1).max(32),
  start_time_utc: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    .transform((value) => new Date(`${value.replace(' ', 'T')}Z`))
    .refine((date) => !Number.isNaN(date.getTime())),
  home_contender_id: z.string().min(1).max(32),
  away_contender_id: z.string().min(1).max(32),
});

/** Loads Provider 2 contenders and events from CSV into the database once at startup. */
class P2SeedService {
  /**
   * @param {object} deps
   * @param {import('./p2.repository').P2Repository} deps.p2Repository
   * @param {<T>(work: (conn: import('mysql2/promise').PoolConnection) => Promise<T>) => Promise<T>} deps.runInTransaction
   * @param {string} deps.dataDir Absolute directory holding the CSV files.
   * @param {number} deps.batchSize Rows per multi-row insert.
   * @param {{ info: Function }} deps.logger
   */
  constructor({ p2Repository, runInTransaction, dataDir, batchSize, logger }) {
    this.p2Repository = p2Repository;
    this.runInTransaction = runInTransaction;
    this.dataDir = dataDir;
    this.batchSize = batchSize;
    this.logger = logger;
  }

  /**
   * Upserts contenders first, then events (they reference contenders); idempotent.
   * @returns {Promise<{ contenders: number, events: number }>} Number of rows read from the files.
   */
  async load() {
    const contenders = (await this.readCsv('provider2_contenders.csv')).map((row) => {
      const parsed = contenderRowSchema.parse(row);
      return {
        contenderId: parsed.contender_id,
        firstName: parsed.first_name,
        lastName: parsed.last_name,
        normalizedName: tokenSortKey(`${parsed.first_name} ${parsed.last_name}`),
      };
    });
    const events = (await this.readCsv('provider2_events.csv')).map((row) => {
      const parsed = eventRowSchema.parse(row);
      return {
        eventId: parsed.event_id,
        startTime: parsed.start_time_utc,
        homeContenderId: parsed.home_contender_id,
        awayContenderId: parsed.away_contender_id,
      };
    });

    for (const rows of chunk(contenders, this.batchSize)) {
      await this.runInTransaction((conn) => this.p2Repository.upsertContenders(rows, conn));
    }
    for (const rows of chunk(events, this.batchSize)) {
      await this.runInTransaction((conn) => this.p2Repository.upsertEvents(rows, conn));
    }
    this.logger.info('Provider 2 reference data loaded', {
      contenders: contenders.length,
      events: events.length,
    });
    return { contenders: contenders.length, events: events.length };
  }

  async readCsv(fileName) {
    const content = await readFile(join(this.dataDir, fileName), 'utf8');
    return parse(content, { columns: true, skip_empty_lines: true, trim: true, bom: true });
  }
}

module.exports = { P2SeedService };
