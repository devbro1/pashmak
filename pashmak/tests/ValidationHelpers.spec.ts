import * as fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  renderValidationTemplate,
  resolveValidationLibrary,
  validationService,
} from "../src/app/console/validation/validationLibraries.mjs";

// The generated helpers read the request from the context and wrap the
// validation in a parameter decorator. Mock both so the validation can be
// run directly: ValidatedRequest(schema) returns the function that validates.
const request: { body: unknown } = { body: undefined };
vi.mock("@devbro/pashmak/context", () => ({
  ctx: () => ({ get: () => request }),
}));
vi.mock("@devbro/pashmak/router", () => ({
  createParamDecorator: (fn: () => unknown) => fn,
}));

/** Generated helpers are written here so they resolve this package's node_modules. */
const generatedDir = path.join(__dirname, ".generated");

/**
 * Builds a `{ name: string with at least 2 characters }` schema, per library.
 * Every library with a helper must have an entry.
 */
const schemas: Record<string, () => Promise<unknown>> = {
  yup: async () => {
    const yup = await import("yup");
    return yup.object({ name: yup.string().required().min(2) });
  },
  zod: async () => {
    const { z } = await import("zod");
    return z.object({ name: z.string().min(2) });
  },
};

type Helper = {
  ValidatedRequest: (schema: unknown) => () => Promise<unknown>;
  formatValidationError: (err: unknown) => unknown;
};

const loadHelper = async (library: string): Promise<Helper> => {
  const content = await renderValidationTemplate(
    resolveValidationLibrary(library),
    "helper.ts",
  );
  const file = path.join(generatedDir, library, "validation.ts");
  await fs.mkdir(path.dirname(file), { recursive: true });
  if (content === undefined) throw new Error(`${library} has no helper`);
  await fs.writeFile(file, content);
  return (await import(file)) as Helper;
};

const helperLibraries = validationService.options
  .filter((l) => l.hasHelper)
  .map((l) => l.value);

describe("generated validation helpers", () => {
  beforeEach(() => {
    request.body = undefined;
  });

  afterAll(async () => {
    await fs.rm(generatedDir, { recursive: true, force: true });
  });

  test("every library with a helper is covered here", () => {
    expect(Object.keys(schemas).sort()).toEqual([...helperLibraries].sort());
  });

  describe.each(helperLibraries)("%s", (library) => {
    test("ValidatedRequest returns the validated body", async () => {
      const helper = await loadHelper(library);
      request.body = { name: "pashmak" };
      const validate = helper.ValidatedRequest(await schemas[library]());
      await expect(validate()).resolves.toEqual({ name: "pashmak" });
    });

    test("ValidatedRequest accepts a function returning the schema", async () => {
      const helper = await loadHelper(library);
      const schema = await schemas[library]();
      request.body = { name: "pashmak" };
      await expect(helper.ValidatedRequest(() => schema)()).resolves.toEqual({
        name: "pashmak",
      });
    });

    test("invalid bodies throw an error formatValidationError understands", async () => {
      const helper = await loadHelper(library);
      request.body = { name: "a" };
      const err = await helper
        .ValidatedRequest(await schemas[library]())()
        .then(() => undefined)
        .catch((e: unknown) => e);

      expect(err).toBeDefined();
      const payload = helper.formatValidationError(err);
      expect(payload).toBeDefined();
      expect(JSON.stringify(payload)).toContain("name");
    });

    test("formatValidationError ignores other errors", async () => {
      const helper = await loadHelper(library);
      expect(helper.formatValidationError(new Error("boom"))).toBeUndefined();
    });
  });
});
