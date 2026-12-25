import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ctx } from '@devbro/neko-context';
import { type Request, type Response, Router } from '@devbro/neko-router';
import supertest from 'supertest';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { HttpError, HttpServer, UploadWriteError } from '../../src';
import { BunServerResponse } from '../../src/bun.mjs';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UPLOADS = join(tmpdir(), 'uploads');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function serverWith(setup: (router: Router) => void, options = {}) {
  const router = new Router();
  setup(router);
  const server = new HttpServer(options);
  server.setRouter(router);
  return { server, s: supertest(server.getHttpHandler()) };
}

const echo = (router: Router) =>
  router.addRoute(['POST', 'DELETE'], '/echo', (req: Request) => ({
    body: Buffer.isBuffer(req.body) ? `buffer:${req.body.toString()}` : (req.body ?? null),
    raw: req.rawBody ? req.rawBody.toString() : null,
  }));

describe('request body', () => {
  test('malformed JSON is 400', async () => {
    const { s } = serverWith(echo);
    const r = await s.post('/echo').set('Content-Type', 'application/json').send('{bad');
    expect(r.status).toBe(400);
  });

  test('POST without body or content type is accepted', async () => {
    const { s } = serverWith(echo);
    const r = await s.post('/echo');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ body: null, raw: '' });
  });

  test('unknown content type gives a Buffer body', async () => {
    const { s } = serverWith(echo);
    const r = await s.post('/echo').set('Content-Type', 'application/xml').send('<a/>');
    expect(r.body).toEqual({ body: 'buffer:<a/>', raw: '<a/>' });
  });

  test('rawBody holds the bytes received', async () => {
    const { s } = serverWith(echo);
    const r = await s.post('/echo').set('Content-Type', 'application/json').send('{"a": 1}');
    expect(r.body).toEqual({ body: { a: 1 }, raw: '{"a": 1}' });
  });

  test('form bodies keep the first value of a repeated key', async () => {
    const { s } = serverWith(echo);
    const r = await s.post('/echo').type('form').send('a=1&a=2&b=x');
    expect(r.body.body).toEqual({ a: '1', b: 'x' });
  });

  test('DELETE bodies are parsed', async () => {
    const { s } = serverWith(echo);
    const r = await s.delete('/echo').send({ a: 1 });
    expect(r.body.body).toEqual({ a: 1 });
  });

  test('QUERY bodies are parsed', async () => {
    const { server } = serverWith((router) => router.addRoute(['QUERY'], '/search', (req: Request) => req.body));
    const node = await server.listen(0, () => {});
    try {
      const r = await fetch(`http://localhost:${node.address().port}/search`, {
        method: 'QUERY',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: 'neko' }),
      });
      expect(await r.json()).toEqual({ q: 'neko' });
    } finally {
      node.closeAllConnections();
      node.close();
    }
  });

  test('body over maxBodySize is 413', async () => {
    const { s } = serverWith(echo, { maxBodySize: 10 });
    const r = await s.post('/echo').send({ long: 'x'.repeat(100) });
    expect(r.status).toBe(413);
  });

  test('upload over maxUploadSize is 413', async () => {
    mkdirSync(UPLOADS, { recursive: true });
    const { s } = serverWith(echo, { maxUploadSize: 10, uploadPath: UPLOADS });
    const r = await s.post('/echo').attach('file', Buffer.alloc(1000), 'big.bin');
    expect(r.status).toBe(413);
  });

  test('file upload without uploadPath is a 500 through the error handler', async () => {
    const { s, server } = serverWith(echo, { uploadPath: undefined });
    const errors: Error[] = [];
    server.setErrorHandler(async (err, req, res) => {
      errors.push(err);
      res.statusCode = 500;
    });
    const r = await s.post('/echo').field('a', '1').attach('file', Buffer.from('hi'), 'f.txt');
    expect(r.status).toBe(500);
    expect(errors[0].message).toBe('http upload folder is not set. cannot handle file upload without it.');
  });

  test('default error handler answers a server error with a generic 500', async () => {
    const { s } = serverWith(echo, { uploadPath: undefined });
    const r = await s.post('/echo').attach('file', Buffer.from('hi'), 'f.txt');
    expect(r.status).toBe(500);
    expect(r.text).toBe('Internal Server Error');
  });

  test('multipart without files works without uploadPath', async () => {
    const { s } = serverWith(echo, { uploadPath: undefined });
    const r = await s.post('/echo').field('a', '1');
    expect(r.status).toBe(200);
    expect(r.body.body).toEqual({ a: '1' });
  });

  test('stored uploads land in uploadPath', async () => {
    mkdirSync(UPLOADS, { recursive: true });
    const { s } = serverWith(
      (router) => router.addRoute(['POST'], '/up', (req: Request) => ({ path: req.files.file.filepath })),
      { uploadPath: UPLOADS }
    );
    const r = await s.post('/up').attach('file', Buffer.from('hi'), 'f.txt');
    expect(r.body.path.startsWith(join(UPLOADS, '/'))).toBe(true);
  });
});

describe('uploads that cannot be stored', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'neko-http-'));
  });
  afterEach(() => {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true });
  });

  /** Uploads to `uploadPath` and returns the status, the errors seen and whether the handler ran. */
  const upload = async (uploadPath: string | undefined, content: Buffer) => {
    const errors: Error[] = [];
    let handled = false;
    const { s, server } = serverWith(
      (router) =>
        router.addRoute(['POST'], '/up', () => {
          handled = true;
          return 'ok';
        }),
      { uploadPath }
    );
    server.setErrorHandler(async (err, req, res) => {
      errors.push(err);
      res.statusCode = 500;
    });
    const r = await s.post('/up').attach('file', content, 'f.bin');
    return { status: r.status, errors, handled };
  };

  const sizes = [
    ['small', 2],
    ['large', 5 * 1024 * 1024],
  ] as const;

  test.each(sizes)('missing folder is an UploadWriteError (%s file)', async (_name, size) => {
    const { status, errors, handled } = await upload(join(dir, 'missing'), Buffer.alloc(size, 'x'));
    expect(status).toBe(500);
    expect(handled).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(UploadWriteError);
    expect((errors[0].cause as NodeJS.ErrnoException).code).toBe('ENOENT');
  });

  // root ignores folder permissions
  test.skipIf(process.getuid?.() === 0).each(sizes)(
    'read-only folder is an UploadWriteError (%s file)',
    async (_name, size) => {
      chmodSync(dir, 0o555);
      const { status, errors, handled } = await upload(dir, Buffer.alloc(size, 'x'));
      expect(status).toBe(500);
      expect(handled).toBe(false);
      expect(errors[0]).toBeInstanceOf(UploadWriteError);
    }
  );

  test('a path that is not a folder is an UploadWriteError', async () => {
    writeFileSync(join(dir, 'file'), '');
    const { status, errors } = await upload(join(dir, 'file'), Buffer.from('hi'));
    expect(status).toBe(500);
    expect(errors[0]).toBeInstanceOf(UploadWriteError);
  });

  test('no uploadPath is an UploadWriteError', async () => {
    const { errors } = await upload(undefined, Buffer.from('hi'));
    expect(errors[0]).toBeInstanceOf(UploadWriteError);
  });

  test('writable folder works for a large file', async () => {
    const { status, errors, handled } = await upload(dir, Buffer.alloc(5 * 1024 * 1024, 'x'));
    expect(errors).toEqual([]);
    expect(status).toBe(200);
    expect(handled).toBe(true);
  });

  test('a timeout during an upload deletes the partial file', async () => {
    const { server } = serverWith(echo, { uploadPath: dir, handlerTimeout: 100 });
    const node = await server.listen(0, () => {});
    let filesBeforeTimeout = 0;
    try {
      const body = new ReadableStream({
        async start(c) {
          const head =
            '--b\r\nContent-Disposition: form-data; name="f"; filename="f.bin"\r\nContent-Type: application/octet-stream\r\n\r\n';
          c.enqueue(new TextEncoder().encode(`${head}${'x'.repeat(1000)}`));
          await sleep(50);
          filesBeforeTimeout = readdirSync(dir).length;
          await sleep(200);
          c.enqueue(new TextEncoder().encode('\r\n--b--\r\n'));
          c.close();
        },
      });
      const r = await fetch(`http://localhost:${node.address().port}/echo`, {
        method: 'POST',
        body,
        duplex: 'half',
        headers: { 'Content-Type': 'multipart/form-data; boundary=b' },
      } as RequestInit);
      expect(r.status).toBe(503);
      await sleep(50);
      expect(filesBeforeTimeout).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      node.closeAllConnections();
      node.close();
    }
  });
});

describe('handlerTimeout stops the request', () => {
  test('timeoutSignal is aborted before the 503 is sent', async () => {
    const events: string[] = [];
    const { s, server } = serverWith(
      (router) =>
        router.addRoute(['GET'], '/slow', (req: Request) => {
          return new Promise((_, reject) => {
            req.timeoutSignal?.addEventListener('abort', () => {
              events.push('stopped');
              reject(req.timeoutSignal?.reason);
            });
          });
        }),
      { handlerTimeout: 30 }
    );
    server.setErrorHandler(async (err, req, res) => {
      events.push((err as HttpError).code);
      res.statusCode = 503;
    });
    const r = await s.get('/slow');
    expect(r.status).toBe(503);
    expect(events).toEqual(['stopped', 'REQUEST_TIMEOUT']);
  });

  test('the handler does not start after a middleware timed out', async () => {
    let handled = false;
    const { s } = serverWith(
      (router) =>
        router
          .addRoute(['GET'], '/slow', () => {
            handled = true;
          })
          .addMiddleware(async (req: Request, res: Response, next: () => Promise<void>) => {
            await sleep(60);
            await next();
          }),
      { handlerTimeout: 20 }
    );
    expect((await s.get('/slow')).status).toBe(503);
    await sleep(80);
    expect(handled).toBe(false);
  });

  test('a handler that ignores the signal and writes late does not crash the process', async () => {
    let lateWrite = false;
    const uncaught: unknown[] = [];
    const onUncaught = (e: unknown) => uncaught.push(e);
    process.on('uncaughtException', onUncaught);
    try {
      const { s } = serverWith(
        (router) =>
          router.addRoute(['GET'], '/slow', async (req: Request, res: Response) => {
            await new Promise<void>((resolve) => {
              const end = res.end.bind(res) as any;
              // write right after the 503 ended the response, before it closes
              (res as any).end = (...args: unknown[]) => {
                const rc = end(...args);
                resolve();
                return rc;
              };
            });
            lateWrite = true;
            res.write('late');
          }),
        { handlerTimeout: 20 }
      );
      const r = await s.get('/slow');
      expect(r.status).toBe(503);
      expect(r.text).not.toContain('late');
      await sleep(50);
      expect(lateWrite).toBe(true);
      expect(uncaught).toEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
    }
  });

  test('timeoutSignal is not aborted when the request is in time, and not set without handlerTimeout', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const setup = (router: Router) =>
      router.addRoute(['GET'], '/fast', (req: Request) => {
        signals.push(req.timeoutSignal);
        return 'ok';
      });
    await serverWith(setup, { handlerTimeout: 30 }).s.get('/fast');
    await serverWith(setup).s.get('/fast');
    await sleep(60);
    expect(signals[0]?.aborted).toBe(false);
    expect(signals[1]).toBeUndefined();
  });
});

describe('request ID in error handling', () => {
  const capture = (server: HttpServer) => {
    const ids: unknown[] = [];
    server.setErrorHandler(async (err, req, res) => {
      ids.push(ctx().get('requestId'));
      res.statusCode = err instanceof HttpError ? err.statusCode : 500;
    });
    return ids;
  };

  test('is set when the body fails to parse', async () => {
    const { s, server } = serverWith(echo, { requestId: 'counter' });
    const ids = capture(server);
    const r = await s.post('/echo').set('Content-Type', 'application/json').send('{bad');
    expect(r.status).toBe(400);
    expect(ids).toEqual(['1']);
  });

  test('is set on a timeout', async () => {
    const { s, server } = serverWith(
      (router) =>
        router.addRoute(['GET'], '/slow', async () => {
          await sleep(200);
          return 'late';
        }),
      { requestId: 'counter', handlerTimeout: 30 }
    );
    const ids = capture(server);
    const r = await s.get('/slow');
    expect(r.status).toBe(503);
    expect(ids).toEqual(['1']);
  });

  test('handlerTimeout includes body parsing', async () => {
    const { server } = serverWith(echo, { handlerTimeout: 50 });
    const node = await server.listen(0, () => {});
    try {
      const body = new ReadableStream({
        async start(c) {
          c.enqueue(new TextEncoder().encode('{"a":'));
          await sleep(300);
          c.enqueue(new TextEncoder().encode('1}'));
          c.close();
        },
      });
      const r = await fetch(`http://localhost:${node.address().port}/echo`, {
        method: 'POST',
        body,
        duplex: 'half',
        headers: { 'Content-Type': 'application/json' },
      } as RequestInit);
      expect(r.status).toBe(503);
    } finally {
      node.closeAllConnections();
      node.close();
    }
  });
});

describe('errors and responses', () => {
  test('error after the response started closes the connection', async () => {
    const { s, server } = serverWith((router) =>
      router.addRoute(['GET'], '/err', (req: Request, res: Response) => {
        res.writeHead(200);
        res.write('partial');
        throw new Error('boom');
      })
    );
    // an error handler that always writes headers, like pashmak's
    server.setErrorHandler(async (err, req, res) => {
      res.writeHead(500);
    });
    await expect(s.get('/err')).rejects.toThrow();
  });

  test('returned stream is sent in full', async () => {
    const { s } = serverWith((router) =>
      router.addRoute(['GET'], '/stream', async () => {
        return Readable.from(
          (async function* () {
            yield 'a';
            await sleep(20);
            yield 'b';
          })()
        );
      })
    );
    const r = await s
      .get('/stream')
      .buffer(true)
      .parse((res, cb) => {
        let d = '';
        res.on('data', (c: Buffer) => (d += c));
        res.on('end', () => cb(null, d));
      });
    expect(r.status).toBe(200);
    expect(r.body).toBe('ab');
  });

  test('stream piped into the response is sent in full', async () => {
    const { s } = serverWith((router) =>
      router.addRoute(['GET'], '/pipe', (req: Request, res: Response) => {
        Readable.from(
          (async function* () {
            yield 'a';
            await sleep(20);
            yield 'b';
          })()
        ).pipe(res);
      })
    );
    const r = await s
      .get('/pipe')
      .buffer(true)
      .parse((res, cb) => {
        let d = '';
        res.on('data', (c: Buffer) => (d += c));
        res.on('end', () => cb(null, d));
      });
    expect(r.status).toBe(200);
    expect(r.body).toBe('ab');
  });

  test('handlerTimeout answers 503', async () => {
    const { s } = serverWith(
      (router) =>
        router.addRoute(['GET'], '/slow', async () => {
          await sleep(200);
          return 'late';
        }),
      { handlerTimeout: 30 }
    );
    const r = await s.get('/slow');
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('REQUEST_TIMEOUT');
  });
});

describe('options', () => {
  test('passing some options keeps the other defaults', () => {
    const server = new HttpServer({ useHttp2: false });
    expect((server as any).options.maxBodySize).toBe(10 * 1024 * 1024);
    expect((server as any).options.handleOptionsMethod).toBe(true);
    expect((server as any).options.uploadPath).toBe(UPLOADS);
  });

  test('server timeouts are applied', async () => {
    const server = new HttpServer({ headersTimeout: 1000, keepAliveTimeout: 2000, idleTimeout: 3000 });
    const node = await server.listen(0, () => {});
    try {
      expect(node.headersTimeout).toBe(1000);
      expect(node.keepAliveTimeout).toBe(2000);
      expect(node.timeout).toBe(3000);
    } finally {
      node.close();
    }
  });

  const idRoute = (router: Router) => router.addRoute(['GET'], '/id', () => ({ id: ctx().get('requestId') }));

  test('requestId defaults to UUID v7', async () => {
    const { s } = serverWith(idRoute);
    expect((await s.get('/id')).body.id).toMatch(UUID_V7);
  });

  test("requestId: 'uuid' uses UUID v4", async () => {
    const { s } = serverWith(idRoute, { requestId: 'uuid' });
    expect((await s.get('/id')).body.id).toMatch(UUID_V4);
  });

  test("requestId: 'counter' counts as strings", async () => {
    const { s } = serverWith(idRoute, { requestId: 'counter' });
    expect((await s.get('/id')).body.id).toBe('1');
    expect((await s.get('/id')).body.id).toBe('2');
  });

  test('requestId accepts a function', async () => {
    const { s } = serverWith(idRoute, { requestId: () => 'fixed' });
    expect((await s.get('/id')).body.id).toBe('fixed');
  });
});

describe('Bun adapter', () => {
  test('BunServerResponse buffers a response ended right away', async () => {
    const res = new BunServerResponse();
    let finished = false;
    res.on('finish', () => (finished = true));
    res.setHeader('X-A', '1');
    res.write('hello ');
    expect(res.headersSent).toBe(true);
    res.end('world');
    const r = await res.response;
    expect(finished).toBe(true);
    expect(r.headers.get('x-a')).toBe('1');
    expect(await r.text()).toBe('hello world');
  });

  test('BunServerResponse streams later writes', async () => {
    const res = new BunServerResponse();
    res.write('a');
    setTimeout(() => {
      res.write('b');
      res.end();
    }, 20);
    const r = await res.response;
    expect(await r.text()).toBe('ab');
  });

  test('listen calls the callback and passes socket info to handlers', async () => {
    const g = globalThis as Record<string, any>;
    let fetchFn: any;
    const serve = (o: any) => {
      fetchFn = o.fetch;
      return {};
    };
    const hadBun = g.Bun !== undefined;
    const original = g.Bun?.serve;
    if (hadBun) g.Bun.serve = serve;
    else g.Bun = { serve };
    try {
      const router = new Router();
      router.addRoute(['GET'], '/ip', (req: Request) => ({ ip: req.socket.remoteAddress }));
      const server = new HttpServer({ preferBun: true });
      server.setRouter(router);
      let called = false;
      await server.listen(3000, () => (called = true));
      expect(called).toBe(true);

      const r: globalThis.Response = await fetchFn(new globalThis.Request('http://localhost:3000/ip'), {
        requestIP: () => ({ address: '10.0.0.1', port: 1234 }),
      });
      expect(await r.json()).toEqual({ ip: '10.0.0.1' });
    } finally {
      if (hadBun) g.Bun.serve = original;
      else delete g.Bun;
    }
  });
});
