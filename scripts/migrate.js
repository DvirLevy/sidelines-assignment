const { createHash } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { createConnection } = require('mysql2/promise');

const MIGRATIONS_DIR = resolve(__dirname, '../migrations');
const LOCK_NAME = 'schema_migrations';
const LOCK_TIMEOUT_SECONDS = 60;
const TEST_DB_NAME = /^[A-Za-z0-9_]*test[A-Za-z0-9_]*$/;

/**
 * Applies pending numbered SQL migrations in order, under a named lock so two instances cannot
 * migrate at once. Fails when an already applied file changed.
 * @param {string} databaseUrl mysql:// URL of the target database.
 * @returns {Promise<string[]>} Versions applied by this call.
 */
async function runMigrations(databaseUrl) {
  const conn = await createConnection({
    uri: databaseUrl,
    multipleStatements: true,
    allowPublicKeyRetrieval: true,
  });
  try {
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [
      LOCK_NAME,
      LOCK_TIMEOUT_SECONDS,
    ]);
    if (Number(lock.acquired) !== 1) throw new Error('Could not acquire the migration lock');
    try {
      return await applyPending(conn);
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
    }
  } finally {
    await conn.end();
  }
}

async function applyPending(conn) {
  await conn.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(255) NOT NULL PRIMARY KEY,
       checksum CHAR(64) NOT NULL,
       applied_at DATETIME NOT NULL
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  );
  const [rows] = await conn.query('SELECT version, checksum FROM schema_migrations');
  const applied = new Map(rows.map((row) => [row.version, row.checksum]));
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const newlyApplied = [];

  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(file)) {
      if (applied.get(file) !== checksum)
        throw new Error(`Migration ${file} changed after it was applied`);
      continue;
    }
    await conn.query(sql);
    await conn.query(
      'INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, UTC_TIMESTAMP())',
      [file, checksum],
    );
    newlyApplied.push(file);
  }
  return newlyApplied;
}

/**
 * Creates the test database when missing, using the admin URL. Refuses names without "test".
 * @param {string} adminUrl mysql:// URL with enough privileges and no database.
 * @param {string} testDatabaseUrl mysql:// URL of the test database.
 */
async function ensureTestDatabase(adminUrl, testDatabaseUrl) {
  const name = decodeURIComponent(new URL(testDatabaseUrl).pathname.slice(1));
  if (!TEST_DB_NAME.test(name)) {
    throw new Error(`Refusing to use "${name}" as a test database: its name must contain "test"`);
  }
  const conn = await createConnection({ uri: adminUrl, allowPublicKeyRetrieval: true });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS ${conn.escapeId(name)} DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
    );
  } finally {
    await conn.end();
  }
}

module.exports = { runMigrations, ensureTestDatabase };

if (require.main === module) {
  const { env } = require('../src/common/config/env');
  runMigrations(env.DATABASE_URL)
    .then((applied) => {
      console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'No pending migrations');
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
