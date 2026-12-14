const { getPool } = require('../../src/common/db/pool');

async function resetDatabase() {
  const conn = await getPool().getConnection();
  try {
    const [[{ name: database }]] = await conn.query('SELECT DATABASE() AS name');
    if (!/test/.test(database))
      throw new Error(`Refusing to reset non-test database "${database}"`);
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

module.exports = { resetDatabase };
