const path = require('node:path');
const { MemoryCacheStore } = require('./common/cache/memory-cache.store');
const { cacheConfig } = require('./common/config/cache.config');
const { env } = require('./common/config/env');
const { getPool } = require('./common/db/pool');
const { withTransaction } = require('./common/db/transaction');
const { logger } = require('./common/logger/logger');
const { createCacheMiddleware } = require('./common/middleware/cache');
const { HealthController } = require('./modules/health/health.controller');
const { HealthRepository } = require('./modules/health/health.repository');
const { HealthService } = require('./modules/health/health.service');
const { ManualMatchesController } = require('./modules/manual-matches/manual-matches.controller');
const { ManualMatchesRepository } = require('./modules/manual-matches/manual-matches.repository');
const { ManualMatchesService } = require('./modules/manual-matches/manual-matches.service');
const { EventMatcher } = require('./modules/pipeline/event-matcher');
const { ParticipantResolver } = require('./modules/pipeline/participant-resolver');
const { PipelineController } = require('./modules/pipeline/pipeline.controller');
const { PipelineRunsRepository } = require('./modules/pipeline/pipeline-runs.repository');
const { PipelineService } = require('./modules/pipeline/pipeline.service');
const { ProviderEventsRepository } = require('./modules/pipeline/provider-events.repository');
const { ProviderFileParser } = require('./modules/pipeline/provider-file.parser');
const { P2Repository } = require('./modules/reference/p2.repository');
const { P2SeedService } = require('./modules/reference/p2-seed.service');
const { TestController } = require('./modules/test/test.controller');
const { TestService } = require('./modules/test/test.service');

/**
 * Composition root: the only place where concrete classes are wired together. The database pool
 * is created lazily, so building the container never opens a connection.
 * @param {{ testService?: TestService, cacheConfig?: Record<string, import('./common/config/cache.config').RouteCacheConfig>, cacheStore?: MemoryCacheStore }} [overrides] Test doubles and settings.
 */
function createContainer(overrides = {}) {
  const pool = getPool();
  const runInTransaction = (work) => withTransaction(pool, work);
  const dataDir = path.resolve(process.cwd(), env.DATA_DIR);

  const cacheStore =
    overrides.cacheStore ?? new MemoryCacheStore({ maxBytes: env.CACHE_MAX_BYTES });
  const cacheMiddleware = createCacheMiddleware({
    store: cacheStore,
    config: overrides.cacheConfig ?? cacheConfig,
    logger,
  });
  const testController = new TestController(overrides.testService ?? new TestService());
  const healthController = new HealthController(
    new HealthService(new HealthRepository(pool), logger),
  );

  const p2Repository = new P2Repository(pool);
  const manualMatchesRepository = new ManualMatchesRepository(pool);
  const p2SeedService = new P2SeedService({
    p2Repository,
    runInTransaction,
    dataDir,
    batchSize: env.INGEST_BATCH_SIZE,
    logger,
  });
  const pipelineService = new PipelineService({
    parser: new ProviderFileParser({ dataDir, logger }),
    resolver: new ParticipantResolver(),
    matcher: new EventMatcher(logger),
    p2Repository,
    manualMatchesRepository,
    providerEventsRepository: new ProviderEventsRepository(),
    pipelineRunsRepository: new PipelineRunsRepository(pool),
    runInTransaction,
    batchSize: env.INGEST_BATCH_SIZE,
    logger,
  });
  const manualMatchesController = new ManualMatchesController(
    new ManualMatchesService(manualMatchesRepository),
  );

  return {
    cacheStore,
    cacheMiddleware,
    testController,
    healthController,
    p2SeedService,
    pipelineController: new PipelineController(pipelineService),
    manualMatchesController,
  };
}

module.exports = { createContainer };
