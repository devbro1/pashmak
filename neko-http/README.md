# @devbro/neko-http

A context-driven HTTP server for Node.js and Bun, built to work with `@devbro/neko-router`. Each request runs in its own `@devbro/neko-context` context with a request ID, a parsed body and a central error handler.

[![npm version](https://badge.fury.io/js/%40devbro%2Fneko-http.svg)](https://www.npmjs.com/package/@devbro/neko-http)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Options](#options)
- [Requests](#requests)
- [Responses](#responses)
- [Request Context and Request ID](#request-context-and-request-id)
- [Error Handling](#error-handling)
- [Middleware](#middleware)
- [Limits and Timeouts](#limits-and-timeouts)
- [HTTPS](#https)
- [HTTP/2](#http2)
- [Bun.serve](#bunserve)
- [Testing](#testing)
- [API Reference](#api-reference)
- [Related Packages](#related-packages)

## Installation

```bash
npm install @devbro/neko-http @devbro/neko-router @devbro/neko-context
```

Requires Node.js 26+ or Bun 1.4.5+.

## Quick Start

```typescript
import { HttpServer } from '@devbro/neko-http';
import { Router } from '@devbro/neko-router';

const router = new Router();
router.addRoute(['GET'], '/', () => ({ message: 'Hello World!' }));
router.addRoute(['GET'], '/users/:id', (req) => ({ userId: req.params.id }));

const server = new HttpServer();
server.setRouter(router);
const nodeServer = await server.listen(3000, () => console.log('Listening on 3000'));

// later
nodeServer.close();
```

`listen(port, callback)` returns the Node server (or the `Bun.serve` server with `preferBun`). Use it to stop the server.

## Options

All options are optional. Options you leave out keep their defaults.

```typescript
const server = new HttpServer({
  maxBodySize: 5 * 1024 * 1024,
  handlerTimeout: 30_000,
  requestId: 'counter',
});
```

| Option                | Default               | Description                                                                                                                        |
| --------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `uploadPath`          | `os.tmpdir()/uploads` | Folder for uploaded files. It is not created for you. See [File uploads](#file-uploads).                                           |
| `handleOptionsMethod` | `true`                | Answer `OPTIONS` for known paths with `204` and `Access-Control-Allow-Methods`.                                                    |
| `maxBodySize`         | 10 MB                 | Max bytes of a non-multipart body. Larger bodies get `413`.                                                                        |
| `maxUploadSize`       | 200 MB                | Max total bytes of files in a multipart body. Larger uploads get `413`.                                                            |
| `handlerTimeout`      | none                  | Max total ms per request, from when processing starts. Slower requests get `503`. See [Limits and Timeouts](#limits-and-timeouts). |
| `headersTimeout`      | Node's (60 s)         | Max ms to receive request headers. Node `http`/`https` only.                                                                       |
| `keepAliveTimeout`    | Node's (5 s)          | How long an idle keep-alive connection stays open. Node `http`/`https` only.                                                       |
| `idleTimeout`         | runtime's             | Close a connection idle this many ms. Bun: rounded up to seconds, max 255.                                                         |
| `requestId`           | `'uuid7'`             | `'uuid7'`, `'uuid'` (v4), `'counter'` or a function. See [Request ID](#request-context-and-request-id).                            |
| `useHttp2`            | `false`               | Serve HTTP/2. See [HTTP/2](#http2).                                                                                                |
| `allowHttp1`          | `false`               | With `useHttp2`, also accept HTTP/1.1 clients. Node: HTTPS only.                                                                   |
| `preferBun`           | `false`               | Use `Bun.serve`. See [Bun.serve](#bunserve).                                                                                       |

## Requests

Handlers receive a Node `IncomingMessage` with these extra fields:

| Field               | Content                                                                     |
| ------------------- | --------------------------------------------------------------------------- |
| `req.params`        | Route parameters, URL-decoded                                               |
| `req.query`         | Query string parsed with `qs` (nested objects and arrays supported)         |
| `req.body`          | Parsed body (see below)                                                     |
| `req.rawBody`       | The body as received, a `Buffer`. Not set for multipart.                    |
| `req.files`         | Uploaded files (multipart), as `formidable` files; needs `uploadPath`       |
| `req.timeoutSignal` | `AbortSignal` that is aborted on a timeout. Only set with `handlerTimeout`. |

The body is read for `POST`, `PUT`, `PATCH`, `DELETE` and `QUERY`. `req.body` depends on the `Content-Type`:

| Content-Type                        | `req.body`                                            |
| ----------------------------------- | ----------------------------------------------------- |
| `application/json`, `*+json`        | Parsed JSON. Malformed JSON gets `400`.               |
| `application/x-www-form-urlencoded` | Object of strings; the first value of a repeated key  |
| `multipart/form-data`               | Fields, first value of each; files are in `req.files` |
| `text/*`                            | String                                                |
| anything else, or none              | `Buffer`                                              |
| empty body                          | `undefined`                                           |

`rawBody` keeps the exact bytes, which is what webhook signature checks (Stripe, GitHub) need:

```typescript
router.addRoute(['POST'], '/webhook', (req) => {
  const signature = createHmac('sha256', secret).update(req.rawBody!).digest('hex');
  // compare with the signature header
});
```

### File uploads

Uploaded files are written to `uploadPath` before the handler runs. If a file cannot be stored, the handler does not run and the error handler gets an `UploadWriteError`, which the default one answers with `500 Internal Server Error`. This happens when:

- `uploadPath` is `undefined`,
- the folder does not exist (it is not created for you, also not the default one),
- the folder is read-only, or the write fails for another reason, such as a full disk.

`err.cause` holds the file system error. Multipart forms without files are not affected.

## Responses

A handler can write to `res` directly, or return a value:

| Return value      | Response                               |
| ----------------- | -------------------------------------- |
| object or array   | JSON, `Content-Type: application/json` |
| string or number  | Text, `Content-Type: text/plain`       |
| `Buffer`          | Written as is                          |
| `Readable` stream | Piped into the response                |
| nothing           | `204` if the status is still `200`     |

The server ends the response when the handler finishes. A stream piped into `res` (`stream.pipe(res)`) is left open until the stream ends.

```typescript
router.addRoute(['GET'], '/download', () => createReadStream('report.csv'));

router.addRoute(['GET'], '/manual', (req, res) => {
  res.statusCode = 201;
  res.setHeader('Content-Type', 'text/plain');
  res.write('created');
});
```

## Request Context and Request ID

Each request runs in its own context. The server stores `request`, `response` and `requestId` in it:

```typescript
import { ctx } from '@devbro/neko-context';

router.addRoute(['GET'], '/whoami', () => ({ requestId: ctx().get('requestId') }));
```

`requestId` is set by the `requestId` option:

- `'uuid7'` (default): a UUID v7, which sorts by time.
- `'uuid'`: a random UUID v4.
- `'counter'`: `'1'`, `'2'`, `'3'`, … counted per server instance, per process.
- a function `(req, res) => string`.

The ID is always a string.

```typescript
new HttpServer({ requestId: 'uuid' });
new HttpServer({ requestId: 'counter' });
new HttpServer({ requestId: (req) => req.headers['x-request-id'] ?? randomUUIDv7() }); // from node:crypto

// or after construction
server.setRequestIdGenerator((req, res) => `${Date.now()}-${Math.random()}`);
```

UUIDs come from `node:crypto` (`randomUUID()` and `randomUUIDv7()`).

## Error Handling

Errors thrown by middlewares and handlers go to the error handler. The default one answers `HttpError`s with their status and `{ message, code }` as JSON, and anything else with `500 Internal Server Error`.

```typescript
import { HttpNotFoundError } from '@devbro/neko-http';

router.addRoute(['GET'], '/users/:id', async (req) => {
  const user = await findUser(req.params.id);
  if (!user) {
    throw new HttpNotFoundError('User not found');
  }
  return user;
});
```

There is an `HttpError` subclass for every 4xx and 5xx status, such as `HttpBadRequestError`, `HttpUnauthorizedError`, `HttpForbiddenError`, `HttpPayloadTooLargeError`, `HttpServiceUnavailableError`. Each takes `(message?, code?, details?)`.

Set your own handler with `setErrorHandler`:

```typescript
server.setErrorHandler(async (err, req, res) => {
  console.error(ctx().get('requestId'), err);
  if (res.headersSent) {
    return;
  }
  const status = err instanceof HttpError ? err.statusCode : 500;
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: err.message }));
});
```

If the error happens after the response has started (headers sent), no error status can be sent. The handler still runs, and the connection is then closed so the client sees the response as cut off. If the error handler itself throws, the response gets `500` when it can.

## Middleware

Middlewares come from `@devbro/neko-router`. Add them to a route, or to every route with `addGlobalMiddleware`:

```typescript
const auth = async (req, res, next) => {
  if (!req.headers.authorization) {
    throw new HttpUnauthorizedError();
  }
  await next();
};

router.addGlobalMiddleware(auth);
router.addRoute(['GET'], '/admin', () => 'secret').addMiddleware(auth);
```

See the [neko-router README](https://www.npmjs.com/package/@devbro/neko-router) for class-based middlewares.

## Limits and Timeouts

```typescript
const server = new HttpServer({
  maxBodySize: 20 * 1024 * 1024, // JSON, form, text and other bodies: 20 MB
  maxUploadSize: 50 * 1024 * 1024, // multipart files: 50 MB in total
  handlerTimeout: 30_000, // 503 if a request takes more than 30 s
  headersTimeout: 10_000,
  keepAliveTimeout: 5_000,
  idleTimeout: 60_000,
});
```

- A body larger than `maxBodySize` gets `413`. If `Content-Length` already says so, the body is not read at all.
- `handlerTimeout` counts from when processing starts, so receiving the body, middlewares and the handler all count. On a timeout, `req.timeoutSignal` is aborted first and then the `503` (`REQUEST_TIMEOUT`) is sent:
  - Stopped by the server: the next middleware or handler does not start, a value returned late is not sent, and multipart files of an unfinished upload are deleted.
  - Stopped by you: JavaScript cannot interrupt a function that is already running. Pass `req.timeoutSignal` to what it waits for, or call `req.timeoutSignal?.throwIfAborted()` between steps. Code that does neither keeps running, side effects included, and what it writes to the closed response is dropped.
- With `preferBun`, `maxRequestBodySize` of `Bun.serve` is set to the larger of the two size limits, and `idleTimeout` is passed on. `headersTimeout` and `keepAliveTimeout` are ignored.

```typescript
router.addRoute(['GET'], '/report', async (req) => {
  const r = await fetch('https://example.com/data', { signal: req.timeoutSignal }); // cancelled on a timeout
  const data = await r.json();
  req.timeoutSignal?.throwIfAborted(); // do not save after a timeout
  return save(data);
});
```

## HTTPS

Call `enableHttps(options)` before `listen()`. `key` and `cert` are required. The other options are the ones Node and `Bun.serve` both accept, and they are passed through unchanged:

| Option                              | Meaning                                                    |
| ----------------------------------- | ---------------------------------------------------------- |
| `key`, `cert`                       | PEM string, `Buffer`, or an array of them                  |
| `ca`, `crl`                         | Trusted CAs / revocation lists (PEM)                       |
| `passphrase`                        | Passphrase for an encrypted `key`                          |
| `minVersion`, `maxVersion`          | `'TLSv1'` … `'TLSv1.3'`                                    |
| `ciphers`, `secureOptions`          | OpenSSL cipher list / `SSL_OP_*` bitmask                   |
| `requestCert`, `rejectUnauthorized` | Ask for and verify client certificates (mTLS) against `ca` |

```typescript
import { readFileSync } from 'node:fs';

const server = new HttpServer();
server.enableHttps({
  key: readFileSync('server.key', 'utf8'),
  cert: readFileSync('server.cert', 'utf8'),
});
server.setRouter(router);
await server.listen(443, () => console.log('HTTPS server on port 443'));
```

The server that `listen()` creates depends on the options:

| Options           | Without `enableHttps` | With `enableHttps`                   |
| ----------------- | --------------------- | ------------------------------------ |
| _(none)_          | `http.createServer`   | `https.createServer`                 |
| `useHttp2: true`  | `http2.createServer`  | `http2.createSecureServer`           |
| `preferBun: true` | `Bun.serve`           | `Bun.serve({ tls: { ...options } })` |

Handlers can check `req.socket.encrypted` to tell an HTTPS request, on Node and on Bun.

## HTTP/2

Pass `useHttp2: true`. With `enableHttps` a secure HTTP/2 (h2) server is created; without it, an unencrypted one (h2c).

```typescript
const server = new HttpServer({ useHttp2: true, allowHttp1: true });
server.enableHttps({ key, cert });
server.setRouter(router);
await server.listen(443, () => {});
```

Clients that cannot speak HTTP/2 are rejected unless `allowHttp1: true` is set. On Node this works over TLS only; Node's unencrypted HTTP/2 server never accepts HTTP/1.1.

With `preferBun`, `useHttp2` sets `http2: true` on `Bun.serve` (experimental in Bun) and `allowHttp1` sets its `http1` option, with or without TLS. Without TLS, Bun serves HTTP/2 only to clients that send the HTTP/2 preface first (prior knowledge). Tested with Bun 1.4.5; older Bun versions ignore the `http2` option.

## Bun.serve

On [Bun](https://bun.sh), pass `preferBun: true` to use `Bun.serve`:

```typescript
const server = new HttpServer({ preferBun: true });
server.setRouter(router);
await server.listen(3000, () => console.log('Listening on 3000'));
```

Handlers get the same Node-style `req` and `res`, with these differences:

- `req.url` holds only the path and query.
- `req.socket` only has `remoteAddress`, `remotePort` and `encrypted`.
- `req.httpVersion` is always `'1.1'`, also for HTTP/2 requests.
- A response ended right away is sent with its full body; one that keeps writing (piped or streamed) is sent as a stream.
- `res` emits `finish` and `close`, and `res.headersSent` works as on Node.

Errors:

- `preferBun` on Node.js throws `BunNotAvailableError` from `listen()`.

## Testing

`getHttpHandler()` returns a Node request listener, which works with [supertest](https://www.npmjs.com/package/supertest):

```typescript
import supertest from 'supertest';

const server = new HttpServer();
server.setRouter(router);
const request = supertest(server.getHttpHandler());

const res = await request.post('/users').send({ name: 'John' });
expect(res.status).toBe(200);
```

## API Reference

### `new HttpServer(options?: HttpServerOptions)`

See [Options](#options).

### Methods

- `setRouter(router: Router): void` - Set the router.
- `getRouter(): Router | undefined`
- `listen(port: number, callback: () => void): Promise<Server>` - Start the server. Returns the Node server, or the `Bun.serve` server.
- `enableHttps(options: HttpsOptions): void` - Serve over TLS; call before `listen()`.
- `setErrorHandler(handler: ErrorHandler): void`
- `setRequestIdGenerator(generator: RequestIdGenerator): void`
- `getHttpHandler(): RequestListener` - Node request listener, e.g. for testing.

### Types

```typescript
type ErrorHandler = (err: Error, req: IncomingMessage, res: ServerResponse) => Promise<void>;
type RequestIdGenerator = (req: Request, res: ServerResponse) => string;
```

`HttpServerOptions`, `HttpsOptions`, `ErrorHandler` and `RequestIdGenerator` are exported, as are all error classes.

## Related Packages

- [@devbro/neko-router](https://www.npmjs.com/package/@devbro/neko-router) - HTTP routing and middleware
- [@devbro/neko-context](https://www.npmjs.com/package/@devbro/neko-context) - Request context management
- [@devbro/neko-logger](https://www.npmjs.com/package/@devbro/neko-logger) - Logging with request tracking
- [@devbro/pashmak](https://www.npmjs.com/package/@devbro/pashmak) - Full-stack TypeScript framework

## License

MIT
