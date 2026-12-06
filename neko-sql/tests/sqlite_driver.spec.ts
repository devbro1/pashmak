import * as fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { BunSqliteAdapter, isBunRuntime } from '../src/databases/sqlite/BunSqliteAdapter.mjs';
import { SqliteConnection } from '../src/databases/sqlite/SqliteConnection.mjs';

const TEST_DB = `/tmp/test_sqlite_driver_${Math.random().toString(36).substring(7)}.db`;
const onBun = isBunRuntime();

describe('SQLite driver selection', () => {
  afterAll(() => {
    if (fs.existsSync(TEST_DB)) {
      fs.unlinkSync(TEST_DB);
    }
  });

  it('uses bun:sqlite on Bun and better-sqlite3 on Node.js', () => {
    const driver = SqliteConnection.resolveDriver();
    if (onBun) {
      expect(driver).toBe(BunSqliteAdapter);
    } else {
      expect(driver).not.toBe(BunSqliteAdapter);
    }
  });

  it('returns the same result shapes regardless of driver', async () => {
    const conn = new SqliteConnection({ filename: TEST_DB });
    await conn.connect();
    await conn.runQuery('CREATE TABLE shapes (id INTEGER PRIMARY KEY, name TEXT)');

    const runResult = await conn.runQuery({
      sql: 'INSERT INTO shapes (name) VALUES (?)',
      bindings: ['a'],
      parts: [],
    });
    expect(runResult.changes).toBe(1);
    expect(Number(runResult.lastInsertRowid)).toBe(1);

    const returning = await conn.runQuery({
      sql: 'INSERT INTO shapes (name) VALUES (?) RETURNING *',
      bindings: ['b'],
      parts: [],
    });
    expect(returning).toEqual([{ id: 2, name: 'b' }]);

    const cursor = await conn.runCursor({
      sql: 'SELECT name FROM shapes ORDER BY id',
      bindings: [],
      parts: [],
    });
    expect(Array.from(cursor).map((r: any) => r.name)).toEqual(['a', 'b']);

    await conn.disconnect();
    expect(conn.isConnected()).toBe(false);
  });
});

describe.skipIf(!onBun)('BunSqliteAdapter', () => {
  it('calls verbose with each prepared statement', () => {
    const logged: unknown[] = [];
    const db = new BunSqliteAdapter(':memory:', { verbose: (msg) => logged.push(msg) });
    db.prepare('SELECT 1').all();
    db.close();
    expect(logged).toEqual(['SELECT 1']);
  });

  it('throws when fileMustExist is set and the file is missing', () => {
    expect(
      () => new BunSqliteAdapter('/tmp/does_not_exist_neko_sql.db', { fileMustExist: true })
    ).toThrow();
  });

  it('opens read-only databases', () => {
    const rw = new BunSqliteAdapter(TEST_DB);
    rw.prepare('CREATE TABLE IF NOT EXISTS ro_check (id INTEGER)').run();
    rw.close();

    const ro = new BunSqliteAdapter(TEST_DB, { readonly: true });
    expect(() => ro.prepare('INSERT INTO ro_check (id) VALUES (1)').run()).toThrow();
    ro.close();
    expect(ro.open).toBe(false);
  });
});
