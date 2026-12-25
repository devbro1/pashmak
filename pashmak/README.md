# @devbro/pashmak

> [!CAUTION]
> Still in Beta. Stable to use but not fully battle tested. I expect a few more things to change. For the most part only new stuff will be added so backward compatibility is mostly guaranteed.

Inspired by laravel and Rails, Pashmak is a typescript focused, ESM first framework that follows CUPID methodology. Pashmak was created to provide a simple and seamless way to build web applications, APIs, and services using modern JavaScript and TypeScript features. It is ideal for rapid prototyping and development of web applications, RESTful APIs, and microservices.

Pashmak is designed with developer experience, rapid development and delivery in mind. It aims to provide a clean and intuitive approach so developers can focus on writing business logic rather than dealing with boilerplate code. With Pashmak, AI can create simple and intuitive code that needs little to no intervention and is easily understood by developers.

for documentation please check the [documentation](https://devbro1.github.io/pashmak/)

## Neko Packages

Pashmak framework is built from several independent packages that you can use freely:

- [neko-cache](https://www.npmjs.com/package/@devbro/neko-cache): Caching providers
- [neko-config](https://www.npmjs.com/package/@devbro/neko-config): Configuration management
- [neko-context](https://www.npmjs.com/package/@devbro/neko-context): Context management
- [neko-helper](https://www.npmjs.com/package/@devbro/neko-helper): Helper utilities
- [neko-http](https://www.npmjs.com/package/@devbro/neko-http): HTTP client
- [neko-logger](https://www.npmjs.com/package/@devbro/neko-logger): Logging utilities
- [neko-mailer](https://www.npmjs.com/package/@devbro/neko-mailer): Email handling
- [neko-orm](https://www.npmjs.com/package/@devbro/neko-orm): Object-relational mapping
- [neko-queue](https://www.npmjs.com/package/@devbro/neko-queue): Queue management
- [neko-router](https://www.npmjs.com/package/@devbro/neko-router): Routing utilities
- [neko-scheduler](https://www.npmjs.com/package/@devbro/neko-scheduler): Task scheduling
- [neko-sql](https://www.npmjs.com/package/@devbro/neko-sql): SQL query builder
- [neko-storage](https://www.npmjs.com/package/@devbro/neko-storage): Storage providers

## Quick start

### Installation

```bash
npm install -g @devbro/pashmak
pashmak create project --git
```

The command prompts for the project path and other options. For cache, queue and storage it lists local providers first (memory/file cache, memory/database queue, local file storage), so a new project needs no external service. Answers can be passed as flags, e.g.:

```bash
pashmak create project --git --cache-provider memory --queue-provider database --storage-provider local
```

Available flags: `--path`, `--git`/`--no-git`, `--executor`, `--package-manager`, `--linter`, `--validation-library`, `--database-type`, `--cache-provider`, `--mailer-library`, `--queue-provider`, `--storage-provider`. Pass all of them to create a project without any prompt (e.g. in CI); the command exits with code `1` on errors. Run `pashmak create project --help` for details or `pashmak --help` to list available commands.

The CLI runs on Node.js by default. To run it on Bun, use `bunx --bun @devbro/pashmak create project` (or `bun --bun pashmak ...` after `bun add -g @devbro/pashmak`).
