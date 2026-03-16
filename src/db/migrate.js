import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import logger from '../logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SQL_DIR = path.resolve(__dirname, '../../sql');

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id          SERIAL PRIMARY KEY,
      filename    VARCHAR NOT NULL UNIQUE,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function appliedMigrations(client) {
  const result = await client.query('SELECT filename FROM schema_migrations ORDER BY filename');
  return new Set(result.rows.map((r) => r.filename));
}

async function migrate() {
  const client = await pool.connect();
  try {
    await ensureMigrationsTable(client);

    const applied = await appliedMigrations(client);

    // Read SQL directory and filter migration files matching NNN_*.sql
    const files = (await fs.readdir(SQL_DIR))
      .filter((f) => /^\d+_.*\.sql$/.test(f))
      .sort();

    for (const filename of files) {
      if (applied.has(filename)) {
        logger.debug({ filename }, 'migration already applied, skipping');
        continue;
      }

      const filePath = path.join(SQL_DIR, filename);
      const sql = await fs.readFile(filePath, 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1)',
          [filename],
        );
        await client.query('COMMIT');
        logger.info({ filename }, 'migration applied');
      } catch (err) {
        await client.query('ROLLBACK');
        logger.error({ filename, err }, 'migration failed, rolled back');
        throw err;
      }
    }

    logger.info('all migrations complete');
  } finally {
    client.release();
    await pool.end();
  }
}

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMainModule) {
  migrate().catch((err) => {
    logger.error({ err }, 'migration runner failed');
    process.exit(1);
  });
}

export { migrate };
