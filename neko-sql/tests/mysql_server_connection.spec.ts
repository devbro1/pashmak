import { afterEach, describe, expect, test, vi } from 'vitest';
import { MysqlConnection } from '../src';

describe('MysqlConnection server-level connections', () => {
  const originalMysql = MysqlConnection.mysql;
  const originalPool = MysqlConnection.pool;
  const originalPoolConfig = MysqlConnection.poolConfig;

  afterEach(() => {
    MysqlConnection.mysql = originalMysql;
    MysqlConnection.pool = originalPool;
    MysqlConnection.poolConfig = originalPoolConfig;
  });

  test('existsDatabase/createDatabase/dropDatabase reuse connection options except database and pool options', async () => {
    const tempConn = {
      query: vi.fn().mockResolvedValue([[]]),
      end: vi.fn().mockResolvedValue(undefined),
    };
    const createConnection = vi.fn().mockResolvedValue(tempConn);
    MysqlConnection.mysql = { createConnection, createPool: vi.fn().mockReturnValue({}) } as any;
    MysqlConnection.pool = undefined as any;

    const conn = new MysqlConnection({
      host: 'db.local',
      user: 'root',
      password: 'secret',
      port: 3307,
      database: 'app_db',
      allowPublicKeyRetrieval: true,
      ssl: { rejectUnauthorized: false },
    });

    expect(await conn.existsDatabase('other_db')).toBe(false);
    await conn.createDatabase('other_db');
    await conn.dropDatabase('other_db');

    expect(createConnection).toHaveBeenCalledTimes(3);
    for (const [config] of createConnection.mock.calls) {
      expect(config).toMatchObject({
        host: 'db.local',
        user: 'root',
        password: 'secret',
        port: 3307,
        allowPublicKeyRetrieval: true,
        ssl: { rejectUnauthorized: false },
      });
      expect(config).not.toHaveProperty('database');
      expect(config).not.toHaveProperty('connectionLimit');
      expect(config).not.toHaveProperty('waitForConnections');
      expect(config).not.toHaveProperty('queueLimit');
    }
    expect(tempConn.end).toHaveBeenCalledTimes(3);
  });
});
