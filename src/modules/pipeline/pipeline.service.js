const { chunk } = require('../../common/db/chunk');
const { tokenSortKey } = require('../../common/normalize/name');
const { runSteps } = require('../../common/pipeline/run-steps');
const { MATCH_WINDOW_MINUTES } = require('./pipeline.config');

const WINDOW_MS = MATCH_WINDOW_MINUTES * 60 * 1000;

/**
 * @typedef {object} RunSummary
 * @property {string} runId
 * @property {string} provider
 * @property {string} file
 * @property {number} total
 * @property {number} matched
 * @property {number} unmatched
 * @property {number} manualReview
 * @property {number} invalid
 * @property {number} newManualNames
 * @property {number} durationMs
 */

/** Runs the ingestion pipeline of one provider file as a graph of named steps. */
class PipelineService {
  /**
   * @param {object} deps
   * @param {import('./provider-file.parser').ProviderFileParser} deps.parser
   * @param {import('./participant-resolver').ParticipantResolver} deps.resolver
   * @param {import('./event-matcher').EventMatcher} deps.matcher
   * @param {import('../reference/p2.repository').P2Repository} deps.p2Repository
   * @param {import('../manual-matches/manual-matches.repository').ManualMatchesRepository} deps.manualMatchesRepository
   * @param {import('./provider-events.repository').ProviderEventsRepository} deps.providerEventsRepository
   * @param {import('./pipeline-runs.repository').PipelineRunsRepository} deps.pipelineRunsRepository
   * @param {<T>(work: (conn: import('mysql2/promise').PoolConnection) => Promise<T>) => Promise<T>} deps.runInTransaction
   * @param {number} deps.batchSize Rows per multi-row insert.
   * @param {{ info: Function, warn: Function, error: Function }} deps.logger
   */
  constructor(deps) {
    Object.assign(this, deps);
  }

  /**
   * Runs the pipeline for one provider file and records the run.
   * @param {string} provider Provider name stored with every event.
   * @param {string} file Path from the request, relative to the working directory.
   * @returns {Promise<RunSummary>}
   */
  async run(provider, file) {
    const absolutePath = this.parser.resolvePath(file);
    const startedAt = Date.now();
    const runId = await this.pipelineRunsRepository.create(provider, file, new Date(startedAt));
    try {
      const results = await runSteps(this.buildGraph(provider, absolutePath), {
        logger: this.logger,
      });
      const summary = results.summarize;
      await this.pipelineRunsRepository.markSucceeded(runId, summary, new Date());
      return { runId, provider, file, ...summary, durationMs: Date.now() - startedAt };
    } catch (error) {
      await this.pipelineRunsRepository
        .markFailed(runId, error instanceof Error ? error.message : String(error), new Date())
        .catch((markError) =>
          this.logger.error('Could not record failed run', { runId, markError }),
        );
      throw error;
    }
  }

  buildGraph(provider, absolutePath) {
    return {
      parseProviderFile: {
        deps: [],
        run: () => this.parser.parse(absolutePath),
      },
      loadP2Snapshot: {
        deps: [],
        run: () => this.p2Repository.findAllContenders(),
      },
      loadResolvedMaps: {
        deps: [],
        run: () => this.manualMatchesRepository.findResolvedMappings(),
      },
      resolveParticipants: {
        deps: ['parseProviderFile', 'loadP2Snapshot', 'loadResolvedMaps'],
        run: (r) =>
          this.resolver.resolve(
            r.parseProviderFile.events.flatMap((event) => event.names),
            r.loadP2Snapshot,
            r.loadResolvedMaps,
          ),
      },
      matchEvents: {
        deps: ['parseProviderFile', 'resolveParticipants'],
        run: (r) => this.matchEvents(provider, r.parseProviderFile.events, r.resolveParticipants),
      },
      persist: {
        deps: ['matchEvents', 'resolveParticipants'],
        run: (r) => this.persist(provider, r.matchEvents, r.resolveParticipants.candidates),
      },
      summarize: {
        deps: ['parseProviderFile', 'matchEvents', 'persist'],
        run: (r) => this.summarize(r.parseProviderFile.invalid, r.matchEvents, r.persist),
      },
    };
  }

  async matchEvents(provider, events, { resolvedByKey }) {
    const withContenders = events.map((event) => ({
      ...event,
      contenderIds: event.names.map((name) => resolvedByKey.get(tokenSortKey(name)) ?? null),
    }));
    let earliest = Infinity;
    let latest = -Infinity;
    for (const event of events) {
      earliest = Math.min(earliest, event.startTime.getTime());
      latest = Math.max(latest, event.startTime.getTime());
    }
    const p2Events =
      events.length === 0
        ? []
        : await this.p2Repository.findEventsBetween(
            new Date(earliest - WINDOW_MS),
            new Date(latest + WINDOW_MS),
          );
    const matches = this.matcher.match(withContenders, p2Events);
    return withContenders.map((event, index) => ({
      provider,
      externalId: event.externalId,
      names: event.names,
      contenderIds: event.contenderIds,
      startTime: event.startTime,
      status: matches[index].status,
      p2EventId: matches[index].p2EventId,
    }));
  }

  async persist(provider, records, candidates) {
    const now = new Date();
    const names = [...candidates.values()]
      .map((candidate) => ({ ...candidate, firstSeenProvider: provider }))
      .sort((a, b) => (a.normalizedName < b.normalizedName ? -1 : 1));
    const sorted = [...records].sort((a, b) => (a.externalId < b.externalId ? -1 : 1));

    return this.runInTransaction(async (conn) => {
      let newManualNames = 0;
      for (const rows of chunk(names, this.batchSize)) {
        newManualNames += await this.manualMatchesRepository.insertNewNames(rows, now, conn);
      }
      for (const rows of chunk(sorted, this.batchSize)) {
        await this.providerEventsRepository.upsertMany(rows, now, conn);
      }
      return { newManualNames };
    });
  }

  summarize(invalid, records, { newManualNames }) {
    const count = (status) => records.filter((record) => record.status === status).length;
    return {
      total: records.length + invalid,
      matched: count('matched'),
      unmatched: count('unmatched'),
      manualReview: count('manual_review'),
      invalid,
      newManualNames,
    };
  }
}

module.exports = { PipelineService };
