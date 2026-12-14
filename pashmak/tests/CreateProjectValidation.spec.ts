import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CreateProjectCommand } from "../src/app/console/project/CreateProjectCommand.mjs";

const baseProjectSrc = path.join(
  __dirname,
  "../src/app/console/project/base_project/src",
);

describe("create project validation templates", () => {
  let outDir: string;
  const cmd = new CreateProjectCommand();

  beforeAll(async () => {
    outDir = await fs.mkdtemp(path.join(os.tmpdir(), "pashmak-validation-"));
  });

  afterAll(async () => {
    await fs.rm(outDir, { recursive: true, force: true });
  });

  const render = async (file: string, validation_library: string) => {
    const dest = path.join(outDir, `${validation_library}-${file}`);
    await cmd.processTplFile(path.join(baseProjectSrc, `${file}.tpl`), dest, {
      validation_library,
    });
    return (await fs.readFile(dest)).toString();
  };

  test("initialize.ts imports yup only when yup is selected", async () => {
    expect(await render("initialize.ts", "yup")).toContain(
      'import * as yup from "yup";',
    );
    for (const lib of ["zod", "none"]) {
      expect(await render("initialize.ts", lib)).not.toMatch(/from "yup"/);
    }
  });

  test("initialize.ts imports z and ZodError only when zod is selected", async () => {
    const zod = await render("initialize.ts", "zod");
    expect(zod).toContain('import { z, ZodError } from "zod";');
    expect(zod).toContain("err instanceof ZodError");
    // the whole error tree is returned, not only the root errors
    expect(zod).toContain("const errors = z.treeifyError(err);");
    for (const lib of ["yup", "none"]) {
      expect(await render("initialize.ts", lib)).not.toMatch(
        /from "zod"|ZodError/,
      );
    }
  });

  test("pashmak does not depend on yup", async () => {
    const pkg = JSON.parse(
      await fs.readFile(path.join(__dirname, "../package.json"), "utf-8"),
    );
    expect(pkg.dependencies?.yup).toBeUndefined();
    expect(pkg.devDependencies?.["@types/yup"]).toBeUndefined();
  });
});
