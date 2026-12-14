const { config } = require('dotenv');

config({ path: `.env.${process.env.APP_ENV ?? 'dev'}`, quiet: true });
if (!process.env.TEST_DATABASE_URL || !process.env.TEST_DATABASE_ADMIN_URL) {
  throw new Error('TEST_DATABASE_URL and TEST_DATABASE_ADMIN_URL must be set');
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { chunk } = require('../src/common/db/chunk');
const { closePool, getPool } = require('../src/common/db/pool');
const { ensureTestDatabase, runMigrations } = require('./migrate');

const CONTENDERS = 2000;
const P2_EVENTS = 100000;
const PROVIDER_EVENTS = 100000;
const MANUAL_ROWS = 5000;
const CHUNK = 5000;
const BASE_TIME = Date.UTC(2026, 0, 1);

const QUERIES = [
  {
    name: 'Q4 p2_events in a time range',
    sql: 'SELECT event_id, start_time_utc, home_contender_id, away_contender_id FROM p2_events WHERE start_time_utc BETWEEN ? AND ?',
    params: [new Date(BASE_TIME + 50000 * 60000), new Date(BASE_TIME + 50030 * 60000)],
  },
  {
    name: 'Q5 resolved manual mappings',
    sql: "SELECT normalized_name, p2_contender_id FROM manual_matching WHERE status = 'resolved'",
    params: [],
  },
  {
    name: 'Q6 provider_events lookup by unique key (the upsert target)',
    sql: 'SELECT id FROM provider_events WHERE provider = ? AND external_id = ?',
    params: ['provider1', 'ext-77776'],
  },
  {
    name: 'Q9 manual matches by status',
    sql: "SELECT id, normalized_name, status FROM manual_matching WHERE status = 'pending' ORDER BY id",
    params: [],
  },
];

async function insertChunks(pool, sql, rows) {
  for (const part of chunk(rows, CHUNK)) await pool.query(sql, [part]);
}

async function seed(pool) {
  const contenders = Array.from({ length: CONTENDERS }, (_, i) => [
    `x-${i}`,
    `First${i}`,
    `Last${i}`,
    `first${i} last${i}`,
  ]);
  await insertChunks(
    pool,
    'INSERT INTO p2_contenders (contender_id, first_name, last_name, normalized_name) VALUES ?',
    contenders,
  );
  const p2Events = Array.from({ length: P2_EVENTS }, (_, i) => [
    `x-ev-${i}`,
    new Date(BASE_TIME + i * 60000),
    `x-${i % CONTENDERS}`,
    `x-${(i + 1) % CONTENDERS}`,
  ]);
  await insertChunks(
    pool,
    'INSERT INTO p2_events (event_id, start_time_utc, home_contender_id, away_contender_id) VALUES ?',
    p2Events,
  );
  const now = new Date();
  const providerEvents = Array.from({ length: PROVIDER_EVENTS }, (_, i) => [
    i % 2 === 0 ? 'provider1' : 'provider2',
    `ext-${i}`,
    'Name A',
    'Name B',
    null,
    null,
    new Date(BASE_TIME + i * 60000),
    'unmatched',
    null,
    now,
  ]);
  await insertChunks(
    pool,
    `INSERT INTO provider_events (provider, external_id, participant1_name, participant2_name,
       participant1_contender_id, participant2_contender_id, start_time_utc, match_status, p2_event_id, updated_at)
     VALUES ?`,
    providerEvents,
  );
  const manual = Array.from({ length: MANUAL_ROWS }, (_, i) => {
    const resolved = i % 10 === 0;
    return [
      `name ${i}`,
      `Name ${i}`,
      'provider1',
      null,
      null,
      resolved ? 'resolved' : 'pending',
      resolved ? `x-${i % CONTENDERS}` : null,
      now,
      resolved ? now : null,
    ];
  });
  await insertChunks(
    pool,
    `INSERT INTO manual_matching (normalized_name, raw_name, first_seen_provider, suggested_contender_id,
       suggested_score, status, p2_contender_id, created_at, resolved_at)
     VALUES ?`,
    manual,
  );
}

async function truncateAll(pool) {
  const conn = await pool.getConnection();
  try {
    const [tables] = await conn.query(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name <> 'schema_migrations'`,
    );
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { name } of tables) await conn.query(`TRUNCATE TABLE ${conn.escapeId(name)}`);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }
}

async function main() {
  await ensureTestDatabase(process.env.TEST_DATABASE_ADMIN_URL, process.env.TEST_DATABASE_URL);
  await runMigrations(process.env.TEST_DATABASE_URL);
  const pool = getPool();
  await truncateAll(pool);
  try {
    console.log(
      `Seeding ${P2_EVENTS} p2_events, ${PROVIDER_EVENTS} provider_events, ${MANUAL_ROWS} manual_matching...`,
    );
    await seed(pool);
    for (const table of ['p2_contenders', 'p2_events', 'provider_events', 'manual_matching']) {
      await pool.query(`ANALYZE TABLE ${pool.escapeId(table)}`);
    }
    for (const query of QUERIES) {
      const [rows] = await pool.query(`EXPLAIN ANALYZE ${query.sql}`, query.params);
      console.log(`\n=== ${query.name}\n${rows.map((row) => row.EXPLAIN).join('\n')}`);
    }
  } finally {
    await truncateAll(pool);
    await closePool();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
