import { execSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { input, select } from "@inquirer/prompts";
import { Cli } from "clipanion";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CreateProjectCommand } from "../src/app/console/project/CreateProjectCommand.mjs";
import { QUEUE_MIGRATION_FILE } from "../src/app/console/project/projectOptions.mjs";

// No package manager, network or git is used: shell commands are recorded,
// and `<pm> init` writes the package.json the real command would create.
vi.mock("node:child_process", () => ({
  execSync: vi.fn((command: string, options: { cwd: string }) => {
    if (/^(npm|yarn|pnpm|bun) init/.test(command)) {
      writeFileSync(
        path.join(options.cwd, "package.json"),
        JSON.stringify({ name: "x", version: "1.0.0" }),
      );
    }
    return Buffer.from("");
  }),
}));

// With every flag given, the command must never prompt.
vi.mock("@inquirer/prompts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@inquirer/prompts")>()),
  input: vi.fn(() => {
    throw new Error("unexpected input prompt");
  }),
  select: vi.fn(() => {
    throw new Error("unexpected select prompt");
  }),
}));

const commands = () =>
  vi.mocked(execSync).mock.calls.map(([command]) => String(command));

const allFlags = (
  projectPath: string,
  overrides: Record<string, string> = {},
) => {
  const flags: Record<string, string> = {
    "--path": projectPath,
    "--executor": "tsx",
    "--package-manager": "npm",
    "--linter": "biome",
    "--validation-library": "zod",
    "--database-type": "sqlite",
    "--cache-provider": "memory",
    "--mailer-library": "none",
    "--queue-provider": "memory",
    "--storage-provider": "local",
    ...overrides,
  };
  return Object.entries(flags).flat();
};

/** Runs `create project` like the CLI does and returns its exit code. */
const run = async (args: string[]) => {
  const cli = new Cli();
  cli.register(CreateProjectCommand);
  const code = await cli.run(["create", "project", ...args]);
  // catch() reports failures through process.exitCode (see pashmak_cli.ts)
  const exitCode = process.exitCode || code;
  process.exitCode = undefined;
  return exitCode;
};

const readJson = async (file: string) =>
  JSON.parse(await fs.readFile(file, "utf-8"));

describe("create project command (non-interactive)", () => {
  let parent: string;
  let projectPath: string;

  beforeEach(async () => {
    parent = await fs.mkdtemp(path.join(os.tmpdir(), "pashmak-project-"));
    projectPath = path.join(parent, "my-app");
    vi.mocked(execSync).mockClear();
    vi.mocked(input).mockClear();
    vi.mocked(select).mockClear();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.mocked(console.log).mockRestore();
    await fs.rm(parent, { recursive: true, force: true });
  });

  test("creates a project from flags only, without prompting", async () => {
    expect(await run(["--no-git", ...allFlags(projectPath)])).toBe(0);

    expect(input).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();

    const pkg = await readJson(path.join(projectPath, "package.json"));
    expect(pkg.name).toBe("my_app");
    expect(pkg.type).toBe("module");
    expect(pkg.scripts.dev).toContain("tsx --watch");
    expect(pkg.scripts.lint).toContain("biome check");
    expect(pkg.scripts.prepare).toBe("husky");

    const config = (file: string) =>
      fs.readFile(path.join(projectPath, "src/config", file), "utf-8");
    expect(await config("caches.ts")).toContain("provider: 'memory'");
    expect(await config("queues.ts")).toContain("provider: 'memory'");
    expect(await config("storages.ts")).toContain("provider: 'local'");
    await expect(
      fs.stat(path.join(projectPath, "src/helpers/validation.ts")),
    ).resolves.toBeTruthy();
    // the queue_messages migration is only kept for the database queue
    await expect(
      fs.stat(
        path.join(projectPath, "src/database/migrations", QUEUE_MIGRATION_FILE),
      ),
    ).rejects.toThrow();

    const ran = commands();
    expect(ran[0]).toBe("npm init -y");
    expect(ran).toContain("npm install sqlite3 --package-lock-only");
    expect(ran).toContain(
      "npm install @biomejs/biome --save-dev --package-lock-only",
    );
    expect(ran.at(-1)).toBe("npm install");
    expect(ran.some((c) => c.startsWith("git "))).toBe(false);
    for (const [, options] of vi.mocked(execSync).mock.calls) {
      expect(options?.cwd).toBe(projectPath);
    }
  });

  test.each([
    ["bun", undefined, "bun init -y", "bun add sqlite3", "bun install"],
    ["tsx", "yarn", "yarn init -y", "yarn add sqlite3 --no-install", "yarn"],
    [
      "tsx",
      "pnpm",
      "pnpm init",
      "pnpm add sqlite3 --lockfile-only",
      "pnpm install",
    ],
  ])(
    "--executor %s --package-manager %s uses the right commands",
    async (executor, packageManager, init, add, install) => {
      const overrides: Record<string, string> = { "--executor": executor };
      if (packageManager) overrides["--package-manager"] = packageManager;
      const args = ["--no-git", ...allFlags(projectPath, overrides)];
      if (!packageManager) {
        args.splice(args.indexOf("--package-manager"), 2);
      }
      expect(await run(args)).toBe(0);

      const ran = commands();
      expect(ran[0]).toBe(init);
      expect(ran).toContain(add);
      expect(ran.at(-1)).toBe(install);
      const pkg = await readJson(path.join(projectPath, "package.json"));
      expect(pkg.scripts.dev.startsWith(executor)).toBe(true);
    },
  );

  test.each([
    ["biome", "biome check . --ext .ts,.tsx", ["@biomejs/biome"]],
    ["eslint", "eslint . --ext .ts,.tsx", ["eslint"]],
    ["oxlint", "oxlint .", ["oxlint", "@oxc-project/oxfmt"]],
  ])("--linter %s", async (linter, lint, packages) => {
    expect(
      await run(["--no-git", ...allFlags(projectPath, { "--linter": linter })]),
    ).toBe(0);
    const pkg = await readJson(path.join(projectPath, "package.json"));
    expect(pkg.scripts.lint).toBe(lint);
    for (const name of packages) {
      expect(commands()).toContain(
        `npm install ${name} --save-dev --package-lock-only`,
      );
    }
  });

  test("--git initializes a repository", async () => {
    expect(await run(["--git", ...allFlags(projectPath)])).toBe(0);
    expect(commands().some((c) => c.startsWith("git init"))).toBe(true);
    const gitignore = await fs.readFile(
      path.join(projectPath, ".gitignore"),
      "utf-8",
    );
    expect(gitignore).toContain("node_modules");
  });

  test("--path . uses the current directory", async () => {
    await fs.mkdir(projectPath);
    const cwd = process.cwd();
    process.chdir(projectPath);
    try {
      expect(await run(["--no-git", ...allFlags(".")])).toBe(0);
    } finally {
      process.chdir(cwd);
    }
    await expect(
      fs.stat(path.join(projectPath, "package.json")),
    ).resolves.toBeTruthy();
  });

  test("prompts only for options that are not given", async () => {
    vi.mocked(select).mockImplementationOnce(async () => "eslint" as any);
    const args = ["--no-git", ...allFlags(projectPath)];
    args.splice(args.indexOf("--linter"), 2);
    expect(await run(args)).toBe(0);
    expect(select).toHaveBeenCalledTimes(1);
    expect(vi.mocked(select).mock.calls[0][0].message).toBe("Select a linter");
    const pkg = await readJson(path.join(projectPath, "package.json"));
    expect(pkg.scripts.lint).toContain("eslint");
  });

  test.each([
    [{ "--executor": "node" }, /unexpected executor: node/],
    [{ "--package-manager": "cnpm" }, /unexpected package manager: cnpm/],
    [{ "--linter": "tslint" }, /unexpected linter: tslint/],
    [
      { "--executor": "bun", "--package-manager": "npm" },
      /bun executor always uses the bun package manager/,
    ],
  ])(
    "exits with 1 and writes nothing for invalid flags %o",
    async (overrides, message) => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(
          await run(["--no-git", ...allFlags(projectPath, overrides)]),
        ).toBe(1);
        expect(String(error.mock.calls[0][0])).toMatch(message);
      } finally {
        error.mockRestore();
      }
      await expect(fs.stat(projectPath)).rejects.toThrow();
      expect(execSync).not.toHaveBeenCalled();
    },
  );

  test("exits with 1 when the project directory is not empty", async () => {
    await fs.mkdir(projectPath);
    await fs.writeFile(path.join(projectPath, "existing.txt"), "");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await run(["--no-git", ...allFlags(projectPath)])).toBe(1);
      expect(String(error.mock.calls[0][0])).toMatch(/is not empty/);
    } finally {
      error.mockRestore();
    }
    expect(execSync).not.toHaveBeenCalled();
  });
});
