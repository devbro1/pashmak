---
sidebar_position: 7
---

# Command Line

Pashmak provides a CLI with commands for starting your application and scaffolding new features.

---

## `start`

Starts one or more application services.

```bash
pashmak start [options]
```

At least one option must be provided. If none are given, the CLI will print a usage hint.

### Options

| Option        | Description                                      |
| ------------- | ------------------------------------------------ |
| `--http`      | Start the HTTP server                            |
| `--scheduler` | Start the cron/task scheduler                    |
| `--cron`      | Alias for `--scheduler`                          |
| `--queue`     | Start all configured queue workers               |
| `--all`       | Start all services (HTTP, scheduler, and queues) |

### Examples

```bash
# Start only the HTTP server
pashmak start --http

# Start the HTTP server and queue workers
pashmak start --http --queue

# Start everything
pashmak start --all
```

---

## `create project`

Creates a new Pashmak project interactively.

```bash
pashmak create project [options]
```

You are prompted for the project path (must be an empty directory, leave empty for the current directory), whether to initialize git, the TypeScript executor (Bun or TSX), the package manager (Yarn, npm, pnpm or Bun; the Bun executor always uses Bun), the linter, and the libraries and providers listed below. Any value passed as a flag is not asked again.

For cache, queue and storage the prompt lists **local** providers first. They need no external service, so a new project runs out of the box. External services are listed after them and install the client package they need.

### Options

| Option                        | Values                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `--git` / `--no-git`          | Initialize a git repository and create a first commit, or skip it                                   |
| `--validation-library <name>` | `yup`, `zod`, `ajv`, `typebox`, `valibot`, `generic`, `none`                                        |
| `--database-type <name>`      | `postgresql`, `mysql`, `sqlite`                                                                     |
| `--cache-provider <name>`     | Local: `memory`, `file`, `disabled`. External: `redis`, `memcached`                                 |
| `--mailer-library <name>`     | `@aws-sdk/client-ses`, `nodemailer`, `none`                                                         |
| `--queue-provider <name>`     | Local: `memory`, `database`. External: `redis`, `sqs`, `amqp`, `azure_service_bus`, `google_pubsub` |
| `--storage-provider <name>`   | Local: `local`. External: `s3`, `gcp`, `azure`, `ftp`, `sftp`                                       |

The selected providers are written to `src/config/caches.ts`, `src/config/queues.ts` and `src/config/storages.ts`.

- `memory` queue: in-process, messages are lost on restart. Good for development.
- `database` queue: stores messages in the `queue_messages` table of the default database connection. The project includes a migration for it, so run `migrate` after installing.
- `file` cache and `local` storage keep their data under `storage/` in the project folder (git ignored).

The old flags `--cache-library`, `--queue-library` and `--storage-library` still work as aliases and accept the old package names (for example `--queue-library @aws-sdk/client-sqs` selects `sqs`).

### Examples

```bash
# Fully interactive
pashmak create project

# Local-only project: no external services needed
pashmak create project --git --cache-provider memory --queue-provider database --storage-provider local

# Production-style services
pashmak create project --no-git --database-type postgresql --cache-provider redis --queue-provider sqs --storage-provider s3
```

---

## `create feature`

Scaffolds a new feature folder under `src/app/features/<name>/`.

Aliases: `make feature`

```bash
pashmak create feature [options] [FeatureName]
```

If `FeatureName` is omitted you will be prompted to enter it. If no flags are provided, an interactive checkbox lets you pick which parts to generate.

### Options

| Option                        | Description                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `--all`                       | Generate all feature files                                                                                                            |
| `--controller`                | Create a controller                                                                                                                   |
| `--service`                   | Create a service                                                                                                                      |
| `--repository`                | Create a repository                                                                                                                   |
| `--model`                     | Create a model                                                                                                                        |
| `--query-scopes`              | Create query scopes                                                                                                                   |
| `--validations`               | Create controller validations                                                                                                         |
| `--validation-library <name>` | Library for `--validations` (`yup`, `zod`, `ajv`, `typebox`, `valibot`, `generic`, `none`). Detected from `package.json` when omitted |
| `--queue`                     | Create a queue handler                                                                                                                |
| `--cron`                      | Create a cron job                                                                                                                     |
| `--migration`                 | Create a database migration file                                                                                                      |

### Generated files

Depending on the flags used, the following files are created inside `src/app/features/<featureName>/`:

| File                          | Flag             |
| ----------------------------- | ---------------- |
| `index.ts`                    | always           |
| `<Name>Controller.ts`         | `--controller`   |
| `<Name>Service.ts`            | `--service`      |
| `<Name>Repository.ts`         | `--repository`   |
| `<Name>Model.ts`              | `--model`        |
| `<Name>QueryScopes.ts`        | `--query-scopes` |
| `<Name>Validations.ts`        | `--validations`  |
| `<Name>Queue.ts`              | `--queue`        |
| `<Name>Cron.ts`               | `--cron`         |
| `src/database/migrations/...` | `--migration`    |

Post-generation, the command automatically:

- Registers the controller route in `src/routes.ts` (if `--controller`)
- Exports the model in `src/app/models/index.ts` (if `--model`)
- Adds the queue listener (if `--queue`)
- Adds the cron entry to `src/schedules.ts` (if `--cron`)

### Examples

```bash
# Scaffold everything for a new "BlogPost" feature
pashmak create feature --all BlogPost

# Scaffold only a controller and service
pashmak create feature --controller --service Product

# Interactive mode – prompts for name and parts
pashmak create feature

# Use the alias
pashmak make feature --all Order
```
