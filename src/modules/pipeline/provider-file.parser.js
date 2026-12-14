const { readFile } = require('node:fs/promises');
const { isAbsolute, relative, resolve } = require('node:path');
const { z } = require('zod');
const { AppError } = require('../../common/errors/app-error');
const { tokenSortKey } = require('../../common/normalize/name');

const participantSchema = z.object({
  id: z.string().min(1),
  full_name: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((name) => tokenSortKey(name) !== '', 'name has no letters or digits'),
});

const rowSchema = z.object({
  event_id: z.string().min(1).max(64),
  start_time: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .refine((date) => !Number.isNaN(date.getTime()), 'not a valid date'),
  participants: z.tuple([participantSchema, participantSchema]),
});

/**
 * @typedef {object} ProviderEvent
 * @property {string} externalId
 * @property {Date} startTime UTC instant.
 * @property {[string, string]} names Raw participant names.
 */

/** Resolves provider file paths and parses provider event files (one generic JSON format). */
class ProviderFileParser {
  /**
   * @param {{ dataDir: string, logger: { warn: Function } }} deps `dataDir` is the absolute allowed directory.
   */
  constructor({ dataDir, logger }) {
    this.dataDir = dataDir;
    this.logger = logger;
  }

  /**
   * Resolves a repo-relative path and requires it to stay inside the data directory.
   * @param {string} file Path from the request, relative to the working directory.
   * @returns {string} Absolute path.
   */
  resolvePath(file) {
    const absolute = resolve(process.cwd(), file);
    const fromData = relative(this.dataDir, absolute);
    if (fromData === '' || fromData.startsWith('..') || isAbsolute(fromData)) {
      throw new AppError(400, 'INVALID_FILE_PATH', 'file must be inside the data directory');
    }
    return absolute;
  }

  /**
   * Reads a provider file; invalid rows are logged and counted, duplicates keep the last row.
   * @param {string} absolutePath Path returned by `resolvePath`.
   * @returns {Promise<{ events: ProviderEvent[], invalid: number }>}
   */
  async parse(absolutePath) {
    const rows = await this.readRows(absolutePath);
    const byId = new Map();
    let invalid = 0;

    rows.forEach((row, rowIndex) => {
      const result = rowSchema.safeParse(row);
      if (!result.success) {
        invalid += 1;
        this.logger.warn('Invalid provider row', {
          rowIndex,
          reason: result.error.issues
            .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
            .join('; '),
        });
        return;
      }
      const { event_id: externalId, start_time: startTime, participants } = result.data;
      if (byId.has(externalId)) {
        this.logger.warn('Duplicate event_id in file, last one wins', { rowIndex, externalId });
      }
      byId.set(externalId, {
        externalId,
        startTime,
        names: [participants[0].full_name, participants[1].full_name],
      });
    });

    return { events: [...byId.values()], invalid };
  }

  async readRows(absolutePath) {
    let content;
    try {
      content = await readFile(absolutePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') {
        throw new AppError(404, 'FILE_NOT_FOUND', 'file does not exist');
      }
      throw error;
    }
    let data;
    try {
      data = JSON.parse(content);
    } catch {
      throw new AppError(422, 'PARSE_ERROR', 'file is not valid JSON');
    }
    if (!Array.isArray(data)) {
      throw new AppError(422, 'PARSE_ERROR', 'file must contain a JSON array');
    }
    return data;
  }
}

module.exports = { ProviderFileParser };
