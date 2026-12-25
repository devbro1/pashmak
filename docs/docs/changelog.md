---
sidebar_position: 99
---

# Changelog

All notable changes to Pashmak will be documented here.

## [Unreleased]

### Added
- neko-http: `maxBodySize`, `maxUploadSize`, `handlerTimeout`, `headersTimeout`, `keepAliveTimeout`, `idleTimeout` and `requestId` (`'uuid7'`, `'uuid'` (v4), `'counter'` or a function) options.
- neko-http: more TLS options in `enableHttps`; `allowHttp1` for HTTP/2.
- All packages now require Node.js 26+ (`engines` in package.json); neko-http also supports Bun 1.4.5+. New projects from `create project` (non-Bun executors) get `engines.node >=26`.
- neko-http: HTTP/2 with `preferBun` (`Bun.serve({ http2: true })`, experimental in Bun).
- neko-http: `req.timeoutSignal`, an `AbortSignal` that is aborted when `handlerTimeout` is reached, before the 503 is sent. No further middleware or handler starts after that.
- neko-logger: an `Error` can be logged directly (`logger.error(err)`) or as the details (`logger.error('failed', err)`).
- docs: [Monitoring](./going-deeper/monitoring.md), how to use New Relic and Datadog.

### Changed
- neko-http: `getHttpHanlder()` renamed to `getHttpHandler()`; the old name is removed.
- neko-http: bodies of any content type are accepted (`Buffer` for unknown types) instead of `415`; `DELETE` and `QUERY` bodies are parsed; `rawBody` is now the received bytes (`Buffer`); the deprecated `raw_body` alias is removed.
- neko-http: `requestId` is now a UUID v7 string by default (was a number counter); custom generators must return a string.
- neko-http: non-multipart bodies are limited to 10 MB by default.
- neko-http: uploading a file that cannot be stored (`uploadPath` is `undefined`, missing or read-only, or the write fails) is an `UploadWriteError` (500); before, a missing folder could give a 200. Multipart forms without files still work.
- neko-http: the request ID is set first, so error handlers can read it for body errors and timeouts; `handlerTimeout` counts the whole request, body included.
- neko-http: server-side multipart failures are 500s through the error handler (only client errors are 400/413).
- pashmak: `httpServer()` uses the `file_upload_path` config as the upload folder. Without it, uploading a file is a 500.
- neko-router: `Request.rawBody` is typed `Buffer` (was `any`).
- Misspelled public names are renamed; the old names are removed:
  - neko-orm: `BaseModel.findorFail()` is now `findOrFail()`, and the type `assocationOptions` is now `AssociationOptions`.
  - neko-helper: `EventEmittor` and `EventEmittorBase` are now `EventEmitter` and `EventEmitterBase`.
  - neko-router: `Route.callHanlder()` is now `callHandler()`.
  - neko-sql: `Blueprint.drop_coumns` is now `dropColumns`, and the column type `'timestampz'` is now `'timestamptz'`.

### Fixed
- neko-logger: `logger.error(err)` and `{ error: err }` no longer lose the message and stack of the error.
- neko-logger: `transport.targets` no longer throws `option.transport.targets do not allow custom level formatters`.
- pashmak: `logger()` calls the `extrasFunction` from the config; before, it was ignored. It runs after the `requestId` is added.
- neko-http: malformed bodies return `400` instead of hanging; errors after the response started no longer crash; piped/returned streams are no longer cut off; constructor options keep unset defaults.
- neko-http (Bun): `listen()` calls its callback; `res` emits `finish`/`close`, sets `headersSent`, streams; `req.socket` has the client address.
- neko-router: `QUERY` added to `HttpMethod`.
- neko-router: returned streams are piped; a piped response is not turned into `204`.

## [0.1.64] - 2026-07-01

### Added
- neko-cache: Added getLock
- neko-scheduler: Added Atomic locks for scheduled jobs
- pashmak: added scheduler().setAtomicLockHandler() to use cache for locking.
