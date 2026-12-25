---
sidebar_position: 13
---

# Monitoring

Pashmak apps work with New Relic and Datadog. The [logger](./logger.md) writes JSON with Pino, which the Node.js agents of both products support: they connect each log line to the trace of its request. You only load the agent when the app starts, with no change to your code.

The agent must load before your app does, so load it on the command line and not with an `import` in your code. The commands below run the built app; replace `tsx` with `node` if you don't use it.

## New Relic

```bash
npm install newrelic

NEW_RELIC_APP_NAME=my-app \
NEW_RELIC_LICENSE_KEY=your-license-key \
  tsx --import newrelic/esm-loader.mjs -r newrelic dist/index.js start --all
```

The agent sends the logs to New Relic itself, with the trace ID, so you don't need anything else to collect them.

- If something else already sends your logs to New Relic, such as the infrastructure agent, every line arrives twice. Set `NEW_RELIC_APPLICATION_LOGGING_FORWARDING_ENABLED=false` to stop the Node.js agent from sending them, and `NEW_RELIC_APPLICATION_LOGGING_LOCAL_DECORATING_ENABLED=true` to add the trace information to the end of each `msg`.
- To use a config file instead of environment variables, name it `newrelic.cjs`.
- New Relic calls its support for ES modules experimental.

New Relic docs: [ES modules](https://docs.newrelic.com/docs/apm/agents/nodejs-agent/installation-configuration/es-modules/), [logs in context](https://docs.newrelic.com/docs/logs/logs-context/configure-logs-context-nodejs.md).

## Datadog

```bash
npm install dd-trace

DD_SERVICE=my-app \
DD_ENV=production \
DD_VERSION=1.0.0 \
  tsx --import dd-trace/initialize.mjs dist/index.js start --all
```

Use `--import` as shown. With `-r dd-trace/init` alone, log lines of an ES module app have no trace ID.

Each line that is logged during a request now has a `dd` field:

```json
{ "level": "info", "msg": "User logged in", "dd": { "trace_id": "6b2d30c8...", "span_id": "2360455...", "service": "my-app", "env": "production", "version": "1.0.0" } }
```

### Collecting the logs

`dd-trace` does not send logs. The [Datadog Agent](https://docs.datadoghq.com/logs/log_collection/nodejs/) collects them:

- **Containers:** the app logs to stdout. Run the Agent with `DD_LOGS_ENABLED=true` and `DD_LOGS_CONFIG_CONTAINER_COLLECT_ALL=true`.
- **A host:** log to a file, and set `logs_enabled: true` in `datadog.yaml`. Then point the Agent to the file:

```ts
// src/config/loggers.ts
export default {
  default: {
    level: "info",
    transport: {
      target: "pino/file",
      options: { destination: "/var/log/my-app/app.log", mkdir: true },
    },
  },
};
```

```yaml
# conf.d/nodejs.d/conf.yaml of the Datadog Agent
logs:
  - type: file
    path: /var/log/my-app/app.log
    service: my-app
    source: nodejs
```

### Error Tracking

[Error Tracking](https://docs.datadoghq.com/error_tracking/backend/logs) reads the stack from `error.stack`, but the logger writes errors under `err`. Copy it with an `extrasFunction`:

```ts
// src/config/loggers.ts
export default {
  default: {
    level: "info",
    extrasFunction: (message: any) => (message.err ? { ...message, error: message.err } : message),
  },
};
```

## Check that it works

Send a request to a route that logs something, and open the trace of that request in New Relic or Datadog: the log line must be listed with it. If it isn't:

- Log with an `info` level or higher, as `debug` is off by default.
- Log inside a request. Lines from the start of the app have no trace.
- Don't bundle Pino into your build, because the agents can't find it there. The default Pashmak build does not.
- Keep the output as JSON. Datadog's trace IDs need it, so don't use `pino-pretty` in production.
