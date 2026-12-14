const { createApp } = require('./app');
const { env } = require('./common/config/env');
const { closePool } = require('./common/db/pool');
const { logger } = require('./common/logger/logger');
const { createContainer } = require('./container');

const SHUTDOWN_TIMEOUT_MS = 10000;

/**
 * Stops accepting connections, closes the database pool and exits; forces exit after a timeout.
 * @param {import('node:http').Server} server The listening server.
 * @param {string} signal The signal that triggered the shutdown.
 */
function shutdown(server, signal) {
  logger.info('Shutting down', { signal });
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  server.close(async (error) => {
    await closePool().catch((poolError) => logger.error('Pool close failed', { poolError }));
    process.exit(error ? 1 : 0);
  });
}

/** Seeds Provider 2 reference data, then starts listening. */
async function main() {
  const container = createContainer();
  await container.p2SeedService.load();

  const server = createApp(container).listen(env.PORT, (error) => {
    if (error) {
      logger.error('Could not listen', { port: env.PORT, code: error.code });
      process.exit(1);
    }
    logger.info('Server listening', { port: env.PORT, appEnv: env.APP_ENV });
  });
  process.on('SIGTERM', () => shutdown(server, 'SIGTERM'));
  process.on('SIGINT', () => shutdown(server, 'SIGINT'));
}

main().catch((error) => {
  logger.error('Startup failed', { stack: error instanceof Error ? error.stack : String(error) });
  process.exit(1);
});
