import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Logger, type LogLevel } from '../src/index';

function createLogger(options: ConstructorParameters<typeof Logger>[0] = {}) {
  const lines: any[] = [];
  const stream = { write: (line: string) => void lines.push(JSON.parse(line)) };
  return { logger: new Logger({ stream, ...options }), lines };
}

describe('messages', () => {
  test.each<LogLevel>(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])('%s writes its level label', (level) => {
    const { logger, lines } = createLogger({ level: 'trace' });
    logger[level]('hello');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level, msg: 'hello' });
  });

  test('skips messages below the level', () => {
    const { logger, lines } = createLogger({ level: 'warn' });
    logger.info('no');
    logger.warn('yes');
    expect(lines.map((line) => line.msg)).toEqual(['yes']);
  });

  test('merges details into text and object messages', () => {
    const { logger, lines } = createLogger();
    logger.info('text', { userId: 1 });
    logger.info({ msg: 'object', a: 1 }, { b: 2 });
    expect(lines[0]).toMatchObject({ msg: 'text', userId: 1 });
    expect(lines[1]).toMatchObject({ msg: 'object', a: 1, b: 2 });
  });

  test('redacts fields', () => {
    const { logger, lines } = createLogger({ redact: ['password'] });
    logger.info({ msg: 'login', password: 'secret' });
    expect(lines[0].password).toBe('[Redacted]');
  });
});

describe('errors', () => {
  const err = Object.assign(new TypeError('boom'), { code: 'E_BOOM' });
  const serialized = {
    type: 'TypeError',
    message: 'boom',
    code: 'E_BOOM',
    stack: expect.stringContaining('TypeError: boom'),
  };

  test('an Error as the message', () => {
    const { logger, lines } = createLogger();
    logger.error(err);
    expect(lines[0]).toMatchObject({ level: 'error', msg: 'boom', err: serialized });
  });

  test('an Error as the message, with details', () => {
    const { logger, lines } = createLogger();
    logger.error(err, { userId: 1 });
    expect(lines[0]).toMatchObject({ msg: 'boom', err: serialized, userId: 1 });
  });

  test('an Error as the details', () => {
    const { logger, lines } = createLogger();
    logger.error('failed', err);
    expect(lines[0]).toMatchObject({ msg: 'failed', err: serialized });
  });

  test.each(['err', 'error'])('an Error in the %s field', (key) => {
    const { logger, lines } = createLogger();
    logger.error({ msg: 'failed', [key]: err });
    expect(lines[0]).toMatchObject({ msg: 'failed', [key]: serialized });
  });

  test('a text in the error field stays a text', () => {
    const { logger, lines } = createLogger();
    logger.error({ msg: 'failed', error: 'insufficient_funds' });
    expect(lines[0].error).toBe('insufficient_funds');
  });

  test('custom serializers are kept, next to the default ones', () => {
    const { logger, lines } = createLogger({ serializers: { error: () => 'custom', user: (user: any) => user.id } });
    logger.error({ msg: 'failed', err, error: err, user: { id: 1, name: 'a' } });
    expect(lines[0]).toMatchObject({ err: serialized, error: 'custom', user: 1 });
  });
});

describe('extrasFunction', () => {
  test('adds fields, from the options or the setter', () => {
    const { logger, lines } = createLogger({ extrasFunction: (message) => ({ ...message, from: 'options' }) });
    logger.info('one');
    logger.setExtrasFunction((message) => ({ ...message, from: 'setter' }));
    logger.info('two');
    expect(lines.map((line) => line.from)).toEqual(['options', 'setter']);
  });
});

describe('transport.targets', () => {
  let dir: string;
  const target = (name: string, level?: string) => ({
    target: 'pino/file',
    options: { destination: join(dir, name) },
    ...(level && { level }),
  });
  const read = (name: string) =>
    readFileSync(join(dir, name), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'neko-logger-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('writes to every target, by its level, with level labels', async () => {
    const logger = new Logger({
      level: 'debug',
      transport: { targets: [target('all.log'), target('errors.log', 'error')] },
    });
    logger.debug('one');
    logger.error('two');

    await vi.waitFor(
      () => {
        expect(read('all.log')).toHaveLength(2);
        expect(read('errors.log')).toHaveLength(1);
      },
      { timeout: 10_000 }
    );
    expect(read('all.log').map((line) => [line.level, line.msg])).toEqual([
      ['debug', 'one'],
      ['error', 'two'],
    ]);
    expect(read('errors.log')[0]).toMatchObject({ level: 'error', msg: 'two' });
  }, 15_000);

  test('cannot be combined with a stream', () => {
    expect(() => createLogger({ transport: { targets: [target('a.log')] } })).toThrow(/transport/);
  });
});
