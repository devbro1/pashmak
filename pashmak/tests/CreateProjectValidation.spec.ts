import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Separator, select } from "@inquirer/prompts";
import { Cli } from "clipanion";
import handlebars from "handlebars";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { CreateFeatureCommand } from "../src/app/console/generate/CreateFeatureCommand.mjs";
import { GenerateControllerCommand } from "../src/app/console/generate/GenerateControllerCommand.mjs";
import { CreateProjectCommand } from "../src/app/console/project/CreateProjectCommand.mjs";
import {
  packageName,
  renderValidationTemplate,
  resolveValidationLibrary,
  validationService,
} from "../src/app/console/validation/validationLibraries.mjs";

// generators ask for the library when --validation-library is omitted
vi.mock("@inquirer/prompts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@inquirer/prompts")>()),
  select: vi.fn(),
}));

const baseProjectSrc = path.join(
  __dirname,
  "../src/app/console/project/base_project/src",
);
const templatesDir = path.join(
  __dirname,
  "../src/app/console/validation/templates",
);
const libraries = validationService.options;

describe("validation library registry", () => {
  test("resolves known libraries and rejects unknown ones", () => {
    expect(resolveValidationLibrary("zod").value).toBe("zod");
    expect(resolveValidationLibrary("none").hasHelper).toBe(false);
    expect(() => resolveValidationLibrary("nope")).toThrow(
      /unexpected validation provider: nope/,
    );
  });

  test("prompt lists every library, with None last after a separator", () => {
    const choices = validationService.choices?.() ?? [];
    const values = choices
      .filter((c) => !(c instanceof Separator))
      .map((c: any) => c.value);
    expect([...values].sort()).toEqual(libraries.map((l) => l.value).sort());
    expect(values.at(-1)).toBe("none");
    expect(choices.at(-2)).toBeInstanceOf(Separator);
  });

  test.each(libraries.map((l) => [l.value, l]))(
    "%s has the templates it declares",
    async (_, library) => {
      const files = await fs.readdir(path.join(templatesDir, library.value));
      expect(files).toContain("schemas.ts.tpl");
      expect(files.includes("helper.ts.tpl")).toBe(library.hasHelper);
    },
  );

  test("libraries without a helper install nothing", () => {
    for (const library of libraries.filter((l) => !l.hasHelper)) {
      expect(library.packages ?? []).toEqual([]);
    }
  });

  test("packageName strips version ranges", () => {
    expect(packageName("zod@^4")).toBe("zod");
    expect(packageName("yup")).toBe("yup");
    expect(packageName("@scope/pkg@1.2.3")).toBe("@scope/pkg");
  });
});

describe("create project validation templates", () => {
  let outDir: string;
  const cmd = new CreateProjectCommand();

  beforeAll(async () => {
    outDir = await fs.mkdtemp(path.join(os.tmpdir(), "pashmak-validation-"));
  });

  afterAll(async () => {
    await fs.rm(outDir, { recursive: true, force: true });
  });

  const renderInitialize = async (validation_library: string) => {
    const dest = path.join(outDir, `${validation_library}-initialize.ts`);
    await cmd.processTplFile(
      path.join(baseProjectSrc, "initialize.ts.tpl"),
      dest,
      {
        validation_library,
        validation_helper:
          resolveValidationLibrary(validation_library).hasHelper,
      },
    );
    return (await fs.readFile(dest)).toString();
  };

  test.each(libraries.map((l) => [l.value, l]))(
    "initialize.ts for %s does not import a validation library",
    async (value, library) => {
      const out = await renderInitialize(value);
      for (const other of libraries) {
        for (const spec of other.packages ?? []) {
          expect(out).not.toContain(`from "${packageName(spec)}"`);
        }
      }
      expect(
        out.includes(
          'import { formatValidationError } from "@/helpers/validation";',
        ),
      ).toBe(library.hasHelper);
      expect(out.includes("res.writeHead(422")).toBe(library.hasHelper);
    },
  );

  test.each(libraries.map((l) => [l.value, l]))(
    "writeValidationHelper for %s",
    async (value, library) => {
      cmd.projectPath = await fs.mkdtemp(path.join(outDir, "project-"));
      await cmd.writeValidationHelper(value);
      const helperPath = path.join(
        cmd.projectPath,
        "src",
        "helpers",
        "validation.ts",
      );
      const exists = await fs.stat(helperPath).then(
        () => true,
        () => false,
      );
      expect(exists).toBe(library.hasHelper);
      if (exists) {
        const helper = await fs.readFile(helperPath, "utf-8");
        expect(helper).toContain("export function ValidatedRequest");
        expect(helper).toContain('part: RequestPart = "body"');
        expect(helper).not.toMatch(/ValidatedRequest[A-Z]/);
        expect(helper).toContain("export function formatValidationError(");
        // every library validates the same input, read by the framework
        expect(helper.replace(/\s+/g, "")).toContain(
          'getRequestPart(ctx().get<Request>("request"),part)',
        );
        for (const spec of library.packages ?? []) {
          expect(helper).toContain(`from "${packageName(spec)}"`);
        }
      }
    },
  );

  test("zod helper imports z and ZodError and returns the whole error tree", async () => {
    const helper = await renderValidationTemplate(
      resolveValidationLibrary("zod"),
      "helper.ts",
    );
    expect(helper).toContain('import { z, ZodError } from "zod";');
    expect(helper).toContain("return z.treeifyError(err);");
  });

  test("pashmak does not depend on a validation library at runtime", async () => {
    const pkg = JSON.parse(
      await fs.readFile(path.join(__dirname, "../package.json"), "utf-8"),
    );
    for (const library of libraries) {
      for (const spec of library.packages ?? []) {
        expect(pkg.dependencies?.[packageName(spec)]).toBeUndefined();
      }
    }
    expect(pkg.devDependencies?.["@types/yup"]).toBeUndefined();
  });
});

describe("generators use the project validation library", () => {
  const testDir = path.join(os.tmpdir(), "pashmak-generate-validation");

  beforeEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
    await fs.mkdir(path.join(testDir, "src", "app", "features"), {
      recursive: true,
    });
  });

  afterAll(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  const createFeature = async (args: string[]) => {
    const cli = new Cli();
    cli.register(CreateFeatureCommand);
    const originalCwd = process.cwd();
    process.chdir(testDir);
    try {
      await cli.run(["create", "feature", "--validations", ...args, "Book"]);
    } finally {
      process.chdir(originalCwd);
    }
    return fs.readFile(
      path.join(
        testDir,
        "src",
        "app",
        "features",
        "book",
        "BookValidations.ts",
      ),
      "utf-8",
    );
  };

  test.each(libraries.map((l) => [l.value, l]))(
    "create feature --validation-library %s",
    async (value, library) => {
      const out = await createFeature(["--validation-library", value]);
      expect(out).toContain("export type CreateBookType");
      expect(out).toContain("export type UpdateBookType");
      expect(out.includes("export const createBookValidation")).toBe(
        library.hasHelper,
      );
      // schemas import the main package of the library
      if (library.packages?.length) {
        expect(out).toContain(`from "${packageName(library.packages[0])}"`);
      }
    },
  );

  test.each(libraries.map((l) => [l.value, l]))(
    "create feature --controller --validations uses the %s schemas",
    async (value, library) => {
      await createFeature(["--controller", "--validation-library", value]);
      const out = await fs.readFile(
        path.join(
          testDir,
          "src",
          "app",
          "features",
          "book",
          "BookController.ts",
        ),
        "utf-8",
      );
      const uses = [
        'import { ValidatedRequest } from "@/helpers/validation";',
        "@ValidatedRequest(createBookValidation) body: CreateBookType",
        "@ValidatedRequest(updateBookValidation) body: UpdateBookType",
        "this.service.create(body)",
        "this.service.update(id, body)",
      ];
      for (const text of uses) {
        expect(out.includes(text)).toBe(library.hasHelper);
      }
      expect(out.includes("this.service.create({})")).toBe(!library.hasHelper);
    },
  );

  test("create feature --controller without --validations does not validate", async () => {
    const cli = new Cli();
    cli.register(CreateFeatureCommand);
    const originalCwd = process.cwd();
    process.chdir(testDir);
    try {
      await cli.run(["create", "feature", "--controller", "Book"]);
    } finally {
      process.chdir(originalCwd);
    }
    const out = await fs.readFile(
      path.join(testDir, "src", "app", "features", "book", "BookController.ts"),
      "utf-8",
    );
    expect(out).not.toContain("ValidatedRequest");
    expect(out).toContain("this.service.create({})");
  });

  const generateController = async (args: string[]) => {
    const cli = new Cli();
    cli.register(GenerateControllerCommand);
    const originalCwd = process.cwd();
    process.chdir(testDir);
    try {
      await cli.run(["generate", "controller", ...args]);
    } finally {
      process.chdir(originalCwd);
    }
  };

  test.each(libraries.map((l) => [l.value, l]))(
    "generate controller --validation-library %s",
    async (value, library) => {
      await fs.rm(path.join(testDir, "src", "app", "controllers"), {
        recursive: true,
        force: true,
      });
      await generateController(["--validation-library", value, "blogPost"]);
      const out = await fs.readFile(
        path.join(
          testDir,
          "src",
          "app",
          "controllers",
          "BlogPostController.ts",
        ),
        "utf-8",
      );
      expect(out).toContain("export class BlogPostController");
      expect(out).toContain("export type CreateBlogPostType");
      expect(
        out.includes(
          "@ValidatedRequest(createBlogPostValidation) body: CreateBlogPostType",
        ),
      ).toBe(library.hasHelper);
      expect(
        out.includes(
          "@ValidatedRequest(updateBlogPostValidation) body: UpdateBlogPostType",
        ),
      ).toBe(library.hasHelper);
    },
  );

  test("generate controller asks for the library when the flag is omitted", async () => {
    vi.mocked(select).mockResolvedValueOnce("valibot");
    await generateController(["Book"]);
    const out = await fs.readFile(
      path.join(testDir, "src", "app", "controllers", "BookController.ts"),
      "utf-8",
    );
    expect(out).toContain('import * as v from "valibot";');
    expect(out).toContain("@ValidatedRequest(createBookValidation)");
  });

  test("create feature asks for the library when the flag is omitted", async () => {
    // a dependency in package.json must not decide anything
    await fs.writeFile(
      path.join(testDir, "package.json"),
      JSON.stringify({ dependencies: { yup: "^1.0.0" } }),
    );
    vi.mocked(select).mockClear();
    vi.mocked(select).mockResolvedValueOnce("zod");
    const out = await createFeature([]);
    expect(select).toHaveBeenCalledTimes(1);
    expect(out).toContain('import { z } from "zod";');
  });

  test.each(libraries.map((l) => [l.value, l]))(
    "controller template for %s",
    async (_, library) => {
      const raw = await fs.readFile(
        path.join(__dirname, "../src/app/console/generate/controller.tpl"),
        "utf-8",
      );
      const out = handlebars.compile(raw)({
        className: "Book",
        classNameLower: "book",
        routeName: "books",
        hasValidatedRequest: library.hasHelper,
        validationSchemas: await renderValidationTemplate(
          library,
          "schemas.ts",
          { className: "Book" },
        ),
      });
      expect(
        out.includes(
          'import { ValidatedRequest } from "@/helpers/validation";',
        ),
      ).toBe(library.hasHelper);
      expect(
        out.includes(
          "@ValidatedRequest(createBookValidation) body: CreateBookType",
        ),
      ).toBe(library.hasHelper);
      // ValidatedRequest lives in the project helper, not in the framework router
      expect(out.split("\n")[0]).not.toContain("ValidatedRequest");
      expect(out).toContain("export type CreateBookType");
    },
  );
});
