import { Readable } from 'node:stream';
import { describe, expect, test } from 'vitest';
import { CompiledRoute, type Request, type Response, Route } from '../src';

const run = (handler: () => unknown, middleware: any, signal: AbortSignal) => {
  const written: unknown[] = [];
  const req = { timeoutSignal: signal } as unknown as Request;
  const res = {
    statusCode: 200,
    getHeader: () => undefined,
    setHeader: () => {},
    write: (chunk: unknown) => written.push(chunk),
  } as unknown as Response;
  const compiled = new CompiledRoute(new Route(['GET'], '/x', handler), req, res, middleware ? [middleware] : []);
  return { written, done: compiled.run() };
};

describe('timeoutSignal', () => {
  test('the handler does not start once the signal is aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('timed out');
    let handled = false;
    const { done } = run(
      () => {
        handled = true;
      },
      async (_req: Request, _res: Response, next: () => Promise<void>) => {
        controller.abort(reason);
        await next();
      },
      controller.signal
    );
    await expect(done).rejects.toBe(reason);
    expect(handled).toBe(false);
  });

  test('a value or stream returned after the abort is not sent', async () => {
    for (const value of ['late', Readable.from(['late'])]) {
      const controller = new AbortController();
      const { written, done } = run(
        () => {
          controller.abort(new Error('timed out'));
          return value;
        },
        undefined,
        controller.signal
      );
      await expect(done).rejects.toThrow('timed out');
      expect(written).toEqual([]);
      if (value instanceof Readable) {
        expect(value.destroyed).toBe(true);
      }
    }
  });
});
