import { Separator } from "@inquirer/prompts";
import { Cli } from "clipanion";
import * as fs from "fs/promises";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CreateProjectCommand } from "../src/app/console/project/CreateProjectCommand.mjs";
import {
  buildProviderChoices,
  cacheService,
  executorOptions,
  linterOptions,
  packageManagerOptions,
  queueService,
  resolveBasicOption,
  resolveProvider,
  storageService,
  validateExecutorFlags,
} from "../src/app/console/project/projectOptions.mjs";

const configDir = path.join(
  __dirname,
  "../src/app/console/project/base_project/src/config",
);

describe("create project provider options", () => {
  test("local providers are offered first", () => {
    for (const service of [cacheService, queueService, storageService]) {
      const choices = buildProviderChoices(service);
      expect(choices[0]).toBeInstanceOf(Separator);
      const values = choices
        .filter((c) => !(c instanceof Separator))
        .map((c: any) => c.value);
      const localCount = service.options.filter((o) => o.local).length;
      expect(
        values
          .slice(0, localCount)
          .every((v) => service.options.find((o) => o.value === v)?.local),
      ).toBe(true);
    }
  });

  test("offers memory/file cache, memory/database queue, local storage", () => {
    const local = (s: typeof cacheService) =>
      s.options.filter((o) => o.local).map((o) => o.value);
    expect(local(cacheService)).toEqual(
      expect.arrayContaining(["memory", "file"]),
    );
    expect(local(queueService)).toEqual(["memory", "database"]);
    expect(local(storageService)).toEqual(["local"]);
  });

  test("resolves provider keys and legacy package names", () => {
    expect(resolveProvider(queueService, "database").value).toBe("database");
    expect(resolveProvider(queueService, "@aws-sdk/client-sqs").value).toBe(
      "sqs",
    );
    expect(resolveProvider(storageService, "basic-ftp").value).toBe("ftp");
    expect(resolveProvider(cacheService, "none").value).toBe("disabled");
    expect(resolveProvider(storageService, "none").value).toBe("local");
    expect(() => resolveProvider(cacheService, "nope")).toThrow(
      /unexpected cache provider/,
    );
  });

  test("local providers need no packages", () => {
    for (const service of [cacheService, queueService, storageService]) {
      for (const o of service.options.filter((o) => o.local)) {
        expect(o.packages ?? []).toEqual([]);
      }
    }
  });
});

describe("create project config templates", () => {
  let outDir: string;
  const cmd = new CreateProjectCommand();

  beforeAll(async () => {
    outDir = await fs.mkdtemp(path.join(os.tmpdir(), "pashmak-create-"));
  });

  afterAll(async () => {
    await fs.rm(outDir, { recursive: true, force: true });
  });

  const render = async (file: string, data: any) => {
    const dest = path.join(outDir, file);
    await cmd.processTplFile(path.join(configDir, `${file}.tpl`), dest, data);
    return (await fs.readFile(dest)).toString();
  };

  test.each([
    ["memory", "provider: 'memory'"],
    ["file", "provider: 'file'"],
    ["redis", "provider: 'redis'"],
    ["memcached", "provider: 'memcached'"],
    ["disabled", "provider: 'disabled'"],
  ])("caches.ts for %s", async (cache_provider, expected) => {
    const out = await render("caches.ts", { cache_provider });
    expect(out.split("export const $test")[0]).toContain(expected);
  });

  test.each([
    ["memory", "provider: 'memory'"],
    ["database", "provider: 'database'"],
    ["sqs", "provider: 'sqs'"],
    ["google_pubsub", "provider: 'google_pubsub'"],
  ])("queues.ts for %s", async (queue_provider, expected) => {
    const out = await render("queues.ts", { queue_provider });
    expect(out.split("export const $test")[0]).toContain(expected);
  });

  test.each([
    ["local", "provider: 'local'"],
    ["s3", "provider: 's3'"],
    ["sftp", "provider: 'sftp'"],
  ])("storages.ts for %s", async (storage_provider, expected) => {
    const out = await render("storages.ts", { storage_provider });
    expect(out).toContain(expected);
    expect(out.includes("import path")).toBe(storage_provider === "local");
  });
});

describe("create project executor, package manager and linter flags", () => {
  test("resolveBasicOption accepts known values and rejects others", () => {
    expect(resolveBasicOption("linter", linterOptions, "oxlint")).toBe(
      "oxlint",
    );
    expect(() => resolveBasicOption("linter", linterOptions, "tslint")).toThrow(
      "unexpected linter: tslint. Valid options are: biome, eslint, oxlint",
    );
  });

  test("validateExecutorFlags checks values and the bun combination", () => {
    expect(() => validateExecutorFlags(undefined, undefined)).not.toThrow();
    expect(() => validateExecutorFlags("tsx", "pnpm")).not.toThrow();
    expect(() => validateExecutorFlags("bun", "bun")).not.toThrow();
    expect(() => validateExecutorFlags(undefined, "npm")).not.toThrow();
    expect(() => validateExecutorFlags("node", undefined)).toThrow(
      /unexpected executor: node/,
    );
    expect(() => validateExecutorFlags("tsx", "cnpm")).toThrow(
      /unexpected package manager: cnpm/,
    );
    expect(() => validateExecutorFlags("bun", "npm")).toThrow(
      /bun executor always uses the bun package manager/,
    );
  });

  test("offers the expected choices", () => {
    const values = (o: { value: string }[]) => o.map((x) => x.value);
    expect(values(executorOptions)).toEqual(["bun", "tsx"]);
    expect(values(packageManagerOptions)).toEqual([
      "yarn",
      "npm",
      "pnpm",
      "bun",
    ]);
    expect(values(linterOptions)).toEqual(["biome", "eslint", "oxlint"]);
  });

  const parse = (args: string[]) => {
    const cli = new Cli();
    cli.register(CreateProjectCommand);
    return cli.process(["create", "project", ...args]) as CreateProjectCommand;
  };

  test("parses --path, --executor, --package-manager and --linter", () => {
    const cmd = parse([
      "--path",
      "./my-app",
      "--executor",
      "tsx",
      "--package-manager",
      "pnpm",
      "--linter",
      "eslint",
    ]);
    expect(cmd.pathFlag).toBe("./my-app");
    expect(cmd.executor).toBe("tsx");
    expect(cmd.packageManager).toBe("pnpm");
    expect(cmd.linter).toBe("eslint");
    expect(() => cmd.validateFlags()).not.toThrow();
  });

  test("flags are undefined when omitted, so they are prompted", () => {
    const cmd = parse([]);
    expect(cmd.pathFlag).toBeUndefined();
    expect(cmd.executor).toBeUndefined();
    expect(cmd.packageManager).toBeUndefined();
    expect(cmd.linter).toBeUndefined();
  });

  test("an invalid flag fails before the project folder is created", async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), "pashmak-flags-"));
    try {
      const target = path.join(parent, "app");
      const cmd = parse(["--path", target, "--linter", "tslint"]);
      await expect(cmd.execute()).rejects.toThrow(/unexpected linter: tslint/);
      await expect(fs.stat(target)).rejects.toThrow();
    } finally {
      await fs.rm(parent, { recursive: true, force: true });
    }
  });

  test("--path is used without prompting", async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), "pashmak-path-"));
    try {
      const cmd = parse(["--path", path.join(parent, "app")]);
      await cmd.setupProjectPath();
      expect(cmd.projectPath).toBe(path.join(parent, "app"));
      expect((await fs.stat(cmd.projectPath)).isDirectory()).toBe(true);
    } finally {
      await fs.rm(parent, { recursive: true, force: true });
    }
  });
});
