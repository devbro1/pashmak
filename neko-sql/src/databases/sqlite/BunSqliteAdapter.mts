import { loadPackage } from '../../helper.mjs';

/**
 * Options accepted by the SQLite driver constructor (a subset of better-sqlite3's options).
 */
export interface SqliteDriverOptions {
  readonly?: boolean;
  fileMustExist?: boolean;
  timeout?: number;
  verbose?: (message?: unknown, ...additionalArgs: unknown[]) => void;
}

/**
 * Minimal statement API used by SqliteConnection. Implemented by better-sqlite3 and by BunSqliteAdapter.
 */
export interface SqliteDriverStatement {
  all(...params: any[]): any[];
  run(...params: any[]): { changes: number; lastInsertRowid: number | bigint };
  iterate(...params: any[]): IterableIterator<any>;
}

/**
 * Minimal database API used by SqliteConnection. Implemented by better-sqlite3 and by BunSqliteAdapter.
 */
export interface SqliteDriverDatabase {
  readonly open: boolean;
  prepare(sql: string): SqliteDriverStatement;
  close(): void;
}

/**
 * Constructor signature shared by better-sqlite3's `Database` and BunSqliteAdapter.
 */
export type SqliteDriver = new (
  filename: string,
  options?: SqliteDriverOptions
) => SqliteDriverDatabase;

/**
 * Returns true when running on the Bun runtime.
 */
export function isBunRuntime(): boolean {
  return typeof (globalThis as Record<string, unknown>).Bun !== 'undefined';
}

/**
 * Wraps Bun's built-in `bun:sqlite` driver so it exposes the subset of the better-sqlite3 API
 * that SqliteConnection relies on. `bun:sqlite` is loaded lazily, so this module is safe to
 * import on Node.js as long as the class is not instantiated there.
 */
export class BunSqliteAdapter implements SqliteDriverDatabase {
  private db: any;
  private verbose: SqliteDriverOptions['verbose'];
  private isOpen = true;

  constructor(filename: string, options: SqliteDriverOptions = {}) {
    const { Database } = loadPackage('bun:sqlite');
    this.db = options.readonly
      ? new Database(filename, { readonly: true })
      : new Database(filename, { readwrite: true, create: !options.fileMustExist });
    this.verbose = options.verbose;
    if (options.timeout !== undefined) {
      this.db.run(`PRAGMA busy_timeout = ${Math.trunc(options.timeout)}`);
    }
  }

  get open(): boolean {
    return this.isOpen;
  }

  prepare(sql: string): SqliteDriverStatement {
    this.verbose?.(sql);
    return this.db.prepare(sql);
  }

  close(): void {
    this.db.close();
    this.isOpen = false;
  }
}
