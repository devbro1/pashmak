import { Separator } from "@inquirer/prompts";
import * as fs from "fs/promises";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CreateProjectCommand } from "../src/app/console/project/CreateProjectCommand.mjs";
import {
  buildProviderChoices,
  cacheService,
  queueService,
  resolveProvider,
  storageService,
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
