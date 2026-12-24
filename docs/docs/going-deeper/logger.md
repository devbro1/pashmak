---
sidebar_position: 6
---

# Logger

Pashmak provides a simplified logging system built on top of Pino, allowing you to record important information during execution.

## Configuration

```ts
// src/config/loggers.ts
import { ctxSafe } from "@devbro/pashmak/context";

export default {
  default: {
    level: "info",
    extrasFunction: (message: any) => {
      let requestId = ctxSafe()?.get("requestId");
      requestId && (message.requestId = requestId);
      return message;
    },
  },
};
```

## Basic Usage

```ts
import { logger } from "@devbro/pashmak/facades";

logger().info("info green message");
logger().warn("warning yellow message");
logger().error("error red message");
logger().fatal("fatal black message");
logger().trace("trace white message");
logger().debug("debug gray message");
```

These produce properly formatted log messages in JSON format to stdout.

## Detailed Logs

If you need to capture more details in your logs, you can pass an object:

```ts
import { logger } from "@devbro/pashmak/facades";

// Log with additional data
logger().info({ msg: "User logged in", userId: 123, ip: "192.168.1.1" });

// Log errors with context
logger().error({ msg: "Database connection failed", err: error });

// Alternative syntax
logger().info("my message", { err: error, context: "authentication" });

// An error alone works too: its message becomes the msg
logger().error(error);
```

Log errors as `err`, so that their type, message and stack are kept.

## Multiple Loggers

You can define more than one logger, each with its own options:

```ts
// src/config/loggers.ts
export default {
  default: {
    level: "error",
  },
  soc2logs: {
    level: "info",
    extrasFunction: (message: any) => ({ ...message, audit: true }),
  },
};
```

Then use them in your code:

```ts
import { logger } from "@devbro/pashmak/facades";

logger().error("Standard log");
logger("soc2logs").info("Audit log");
```

## Multiple Destinations

Logs go to stdout. To write one logger to several places, use Pino's `transport.targets`:

```ts
// src/config/loggers.ts
export default {
  default: {
    level: "info",
    transport: {
      targets: [
        { target: "pino/file", options: { destination: 1 } }, // 1 is stdout
        { target: "pino/file", level: "error", options: { destination: "/var/log/error.log" } },
      ],
    },
  },
};
```

A target without a `level` gets everything that the logger writes.

## extrasFunction

Sometimes you want to add details to all your log messages. To do this, set `extrasFunction` in the
config of the logger. It must return the message to log:

```ts
// src/config/loggers.ts
import type { LogMessage } from "@devbro/pashmak/logger";

export default {
  default: {
    level: "info",
    extrasFunction: (message: LogMessage) => ({ ...message, region: process.env.REGION }),
  },
};
```

`logger()` always adds the `requestId` of the current request (`N/A` outside of a request) before it calls your function.

## New Relic and Datadog

See [Monitoring](./monitoring.md).
