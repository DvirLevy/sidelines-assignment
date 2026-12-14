const { config } = require('dotenv');
const { ensureTestDatabase, runMigrations } = require('../../scripts/migrate');

module.exports = async function globalSetup() {
  config({ path: '.env.dev', quiet: true });
  const { TEST_DATABASE_URL, TEST_DATABASE_ADMIN_URL } = process.env;
  if (!TEST_DATABASE_URL || !TEST_DATABASE_ADMIN_URL) {
    throw new Error('TEST_DATABASE_URL and TEST_DATABASE_ADMIN_URL must be set in .env.dev');
  }
  await ensureTestDatabase(TEST_DATABASE_ADMIN_URL, TEST_DATABASE_URL);
  await runMigrations(TEST_DATABASE_URL);
};
