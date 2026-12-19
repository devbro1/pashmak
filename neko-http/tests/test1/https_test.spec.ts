import { readFileSync } from 'node:fs';
import * as https from 'node:https';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { type Request, type Response, Router } from '@devbro/neko-router';
import { describe, expect, test } from 'vitest';
import { HttpServer } from '../../src';

const fixtures = join(__dirname, '..', 'fixtures');
// Self-signed test-only certificate for localhost; the key is encrypted with PASSPHRASE.
const KEY = readFileSync(join(fixtures, 'test-key.pem'), 'utf8');
const CERT = readFileSync(join(fixtures, 'test-cert.pem'), 'utf8');
const PASSPHRASE = 'test-passphrase';

function makeRouter() {
  const router = new Router();
  router.addRoute(['GET'], '/tls', (req: Request, res: Response) => {
    res.statusCode = 200;
    res.write('secure');
    res.end();
  });
  return router;
}

function get(port: number): Promise<{ body: string; tlsVersion: string | null; httpVersion: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get({ host: 'localhost', port, path: '/tls', ca: CERT, agent: false }, (res) => {
      const tlsVersion = (res.socket as TLSSocket).getProtocol();
      let body = '';
      res.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      res.on('end', () => resolve({ body, tlsVersion, httpVersion: res.httpVersion }));
    });
    req.on('error', reject);
  });
}

describe('HTTPS options', () => {
  test.skipIf(typeof (globalThis as Record<string, unknown>).Bun !== 'undefined')(
    'passes passphrase and minVersion to the Node server',
    async () => {
      const server = new HttpServer();
      server.setRouter(makeRouter());
      server.enableHttps({ key: KEY, cert: CERT, passphrase: PASSPHRASE, minVersion: 'TLSv1.3' });
      const nodeServer = await server.listen(0, () => {});
      try {
        const res = await get(nodeServer.address().port);
        expect(res.body).toBe('secure');
        expect(res.tlsVersion).toBe('TLSv1.3');
      } finally {
        nodeServer.close();
      }
    }
  );

  test.skipIf(typeof (globalThis as Record<string, unknown>).Bun !== 'undefined')(
    'useHttp2 with allowHttp1 accepts HTTP/1.1 clients over TLS',
    async () => {
      const server = new HttpServer({ useHttp2: true, allowHttp1: true });
      server.setRouter(makeRouter());
      server.enableHttps({ key: KEY, cert: CERT, passphrase: PASSPHRASE });
      const nodeServer = await server.listen(0, () => {});
      try {
        const res = await get(nodeServer.address().port);
        expect(res.body).toBe('secure');
        expect(res.httpVersion).toBe('1.1');
      } finally {
        nodeServer.close();
      }
    }
  );

  test('passes TLS options to Bun.serve unchanged', async () => {
    const g = globalThis as Record<string, any>;
    let tls: unknown;
    const serve = (options: Record<string, unknown>) => {
      tls = options.tls;
      return { stop: () => {} };
    };
    const hadBun = g.Bun !== undefined;
    const originalServe = g.Bun?.serve;
    if (hadBun) g.Bun.serve = serve;
    else g.Bun = { serve };

    const options = {
      key: 'k',
      cert: 'c',
      ca: 'ca',
      passphrase: 'p',
      minVersion: 'TLSv1.2' as const,
      requestCert: true,
      rejectUnauthorized: true,
    };
    try {
      const server = new HttpServer({ preferBun: true });
      server.enableHttps(options);
      await server.listen(3000, () => {});
      expect(tls).toEqual(options);
    } finally {
      if (hadBun) g.Bun.serve = originalServe;
      else delete g.Bun;
    }
  });
});
