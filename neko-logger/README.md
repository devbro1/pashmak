# @devbro/neko-logger

Structured JSON logging for Node.js: a thin wrapper around [Pino](https://getpino.io) with level labels, safe error logging and a hook to add fields to every message.

[![npm version](https://badge.fury.io/js/%40devbro%2Fneko-logger.svg)](https://www.npmjs.com/package/@devbro/neko-logger)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Logging Messages](#logging-messages)
- [Logging Errors](#logging-errors)
- [Adding Fields to Every Message](#adding-fields-to-every-message)
- [Configuration](#configuration)
- [Where Logs Go](#where-logs-go)
- [New Relic and Datadog](#new-relic-and-datadog)
- [API Reference](#api-reference)
- [Troubleshooting](#troubleshooting)
- [Related Packages](#related-packages)

## Installation

```bash
npm install @devbro/neko-logger
```

## Quick Start

```typescript
import { Logger } from '@devbro/neko-logger';

const logger = new Logger();

logger.info('Server started', { port: 3000 });
// {"level":"info","time":1706659200000,"pid":1,"hostname":"web-1","msg":"Server started","port":3000}
```

Logs are written to stdout, one JSON object per line.

## Logging Messages

From the lowest to the highest priority, the levels are `trace`, `debug`, `info` (the default), `warn`, `error` and `fatal`. Messages below the `level` of the logger are skipped.

```typescript
const logger = new Logger({ level: 'debug' });

logger.trace('Not logged, below debug');
logger.debug('Cache miss', { key: 'user:123' });

// the same, with one object
logger.debug({ msg: 'Cache miss', key: 'user:123' });
```

The level is written as a label (`"level":"info"`), not as Pino's number.

## Logging Errors

An `Error` is logged with its type, message, stack and own properties (such as `code`):

```typescript
try {
  await saveUser();
} catch (err) {
  logger.error(err); // "msg" is the message of the error
  logger.error('Saving the user failed', err);
  logger.error({ msg: 'Saving the user failed', err, userId: 123 });
}

// {"level":"error",...,"msg":"Saving the user failed","err":{"type":"Error","message":"...","stack":"..."},"userId":123}
```

The `error` field works like `err`. Errors under any other name lose their message and stack, unless you add a [serializer](#configuration) for that name. Prefer `err`: it is the field that New Relic reads.

## Adding Fields to Every Message

`extrasFunction` is called with every message, and the message that it returns is logged. Together with `@devbro/neko-context`, it can add the current request ID:

```typescript
import { ctxSafe } from '@devbro/neko-context';
import { Logger } from '@devbro/neko-logger';

const logger = new Logger({
  extrasFunction: (message) => {
    const requestId = ctxSafe()?.get<string>('requestId');
    return requestId ? { ...message, requestId } : message;
  },
});
```

`logger.setExtrasFunction(fn)` replaces it later. For fields that never change, use the `base` option:

```typescript
const logger = new Logger({
  base: { app: 'shop', version: process.env.APP_VERSION },
});
```

`base` replaces Pino's default `pid` and `hostname` fields.

## Configuration

`new Logger(options)` accepts all [Pino options](https://github.com/pinojs/pino/blob/main/docs/api.md#options), and:

| Option           | Description                                                                       |
| ---------------- | --------------------------------------------------------------------------------- |
| `extrasFunction` | Called with every message; the message it returns is logged                       |
| `stream`         | Where to write (default: stdout), e.g. `pino.destination()`; not with `transport` |

The Pino options you will need the most:

| Option        | Description                                                          |
| ------------- | -------------------------------------------------------------------- |
| `level`       | The lowest level to log (default: `'info'`); `'silent'` logs nothing |
| `name`        | Added to every message as `name`                                     |
| `base`        | Fields for every message (default: `pid` and `hostname`)             |
| `redact`      | Fields to hide, e.g. `['password', 'user.token']`                    |
| `serializers` | How to write given fields; added to the ones for `err` and `error`   |
| `timestamp`   | `false`, or a function that returns the time part of the JSON        |
| `transport`   | Where to send logs, see below                                        |

```typescript
const logger = new Logger({ redact: ['password'] });

logger.info({ msg: 'Login', username: 'john', password: 'secret123' });
// {...,"msg":"Login","username":"john","password":"[Redacted]"}
```

## Where Logs Go

In production, write to stdout and let the platform or an agent collect the logs. For other cases, use a [Pino transport](https://github.com/pinojs/pino/blob/main/docs/transports.md).

### Readable output in development

```bash
npm install --save-dev pino-pretty
```

```typescript
const logger = new Logger({
  transport: process.env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
});
```

Or leave the logger as it is and pipe the output: `node app.js | npx pino-pretty`.

### A file

```typescript
const logger = new Logger({
  transport: { target: 'pino/file', options: { destination: '/var/log/app.log', mkdir: true } },
});
```

### Several places

```typescript
const logger = new Logger({
  level: 'info',
  transport: {
    targets: [
      { target: 'pino/file', options: { destination: 1 } }, // 1 is stdout
      { target: 'pino/file', level: 'error', options: { destination: '/var/log/error.log' } },
    ],
  },
});
```

Each target can have its own `level`. Without one, it gets everything that the logger writes. Every target runs in its own worker thread.

## New Relic and Datadog

Both work without extra code: start your app with their Node.js agent, and it finds Pino and connects each log line to its trace. See [Monitoring](https://devbro1.github.io/pashmak/docs/going-deeper/monitoring) for the setup.

## API Reference

### `new Logger(options?)`

See [Configuration](#configuration).

### `trace` / `debug` / `info` / `warn` / `error` / `fatal`

```typescript
logger.info(message: string | LogMessage | Error, details?: object): void
```

- `message`: a text, an object with a `msg`, or an `Error`
- `details`: more fields for the log line (they win over the fields of `message`), or an `Error`

### `logMessage(level, message, details?)`

The same, with the level as an argument.

### `setExtrasFunction(fn)`

Sets or, with `undefined`, removes the `extrasFunction`.

### Types

`LogLevel`, `LogMessage` (an object with a `msg`) and `MapObject` are exported.

## Troubleshooting

**Messages are missing.** Check the `level` option: `debug` and `trace` are off by default.

**`unable to determine transport target for "pino-pretty"`.** Install the transport in your app; neko-logger does not include any besides `pino/file`.

**`prettyPrint option is no longer supported`.** Use the `pino-pretty` transport, as shown above.

## Related Packages

- [@devbro/neko-context](https://www.npmjs.com/package/@devbro/neko-context) - Context management for request tracking
- [@devbro/pashmak](https://www.npmjs.com/package/@devbro/pashmak) - Full-stack TypeScript framework

## License

MIT
