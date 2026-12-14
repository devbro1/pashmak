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
const request: Record<string, any> = {};
vi.mock("@devbro/pashmak/context", () => ({
  ctx: () => ({ get: () => request }),
}));
vi.mock("@devbro/pashmak/router", async () => {
  const { getRequestPart } = await import("../src/router.mjs");
  return {
    createParamDecorator: (fn: () => unknown) => fn,
    getRequestPart,
  };
});

/** Generated helpers are written here so they resolve this package's node_modules. */
const generatedDir = path.join(__dirname, ".generated");

/**
 * Builds a `{ name: string with at least 2 characters }` schema, per library.
 * Every library with a helper must have an entry.
 */
const schemas: Record<string, (helper: any) => Promise<unknown>> = {
  yup: async () => {
    const yup = await import("yup");
    return yup.object({ name: yup.string().required().min(2) });
  },
  zod: async () => {
    const { z } = await import("zod");
    return z.object({ name: z.string().min(2) });
  },
  typebox: async () => {
    const { Type } = await import("typebox");
    return Type.Object({ name: Type.String({ minLength: 2 }) });
  },
  valibot: async () => {
    const v = await import("valibot");
    return v.object({ name: v.pipe(v.string(), v.minLength(2)) });
  },
  // the generic helper takes a validator function written by the project
  generic: async (helper) => (body: { name?: unknown }) => {
    if (typeof body.name !== "string" || body.name.length < 2) {
      throw new helper.ValidationError({ name: ["min 2 characters"] });
    }
    return { name: body.name };
  },
  ajv: async () => ({
    type: "object",
    properties: { name: { type: "string", minLength: 2 } },
    required: ["name"],
    // no additionalProperties: false, unknown keys are still dropped
  }),
};

/**
 * Builds a schema for a `text/plain` body: a string of at least 3
 * characters. Every library with a helper must have an entry.
 */
const stringSchemas: Record<string, (helper: any) => Promise<unknown>> = {
  yup: async () => (await import("yup")).string().required().min(3),
  zod: async () => (await import("zod")).z.string().min(3),
  ajv: async () => ({ type: "string", minLength: 3 }),
  typebox: async () => (await import("typebox")).Type.String({ minLength: 3 }),
  valibot: async () => {
    const v = await import("valibot");
    return v.pipe(v.string(), v.minLength(3));
  },
  generic: async (helper) => (body: unknown) => {
    if (typeof body !== "string" || body.length < 3) {
      throw new helper.ValidationError({ root: ["min 3 characters"] });
    }
    return body;
  },
};

/**
 * Builds a `{ page: number }` schema that accepts the string `"2"`, as found
 * in params, query, headers and cookies. Every library with a helper must
 * have an entry.
 */
const pageSchemas: Record<string, (helper: any) => Promise<unknown>> = {
  yup: async () => {
    const yup = await import("yup");
    return yup.object({ page: yup.number().required() });
  },
  zod: async () => {
    const { z } = await import("zod");
    return z.object({ page: z.coerce.number() });
  },
  valibot: async () => {
    const v = await import("valibot");
    return v.object({ page: v.pipe(v.string(), v.toNumber()) });
  },
  ajv: async () => ({
    type: "object",
    properties: { page: { type: "number" } },
    required: ["page"],
  }),
  typebox: async () => {
    const { Type } = await import("typebox");
    return Type.Object({ page: Type.Number() });
  },
  generic: async () => (data: { page: string }) => ({
    page: Number(data.page),
  }),
};

type Decorator = (schema: unknown, part?: string) => () => Promise<unknown>;
type Helper = {
  ValidatedRequest: Decorator;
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
    for (const key of Object.keys(request)) delete request[key];
  });

  afterAll(async () => {
    await fs.rm(generatedDir, { recursive: true, force: true });
  });

  test("every library with a helper is covered here", () => {
    expect(Object.keys(schemas).sort()).toEqual([...helperLibraries].sort());
    expect(Object.keys(pageSchemas).sort()).toEqual(
      [...helperLibraries].sort(),
    );
    expect(Object.keys(stringSchemas).sort()).toEqual(
      [...helperLibraries].sort(),
    );
  });

  describe.each(helperLibraries)("%s", (library) => {
    test("ValidatedRequest returns the validated body", async () => {
      const helper = await loadHelper(library);
      request.body = { name: "pashmak" };
      const validate = helper.ValidatedRequest(await schemas[library](helper));
      await expect(validate()).resolves.toEqual({ name: "pashmak" });
    });

    // the generic validator decides itself what it returns
    test.skipIf(library === "generic")(
      "ValidatedRequest drops keys the schema does not list",
      async () => {
        const helper = await loadHelper(library);
        request.body = { name: "pashmak", isAdmin: true };
        await expect(
          helper.ValidatedRequest(await schemas[library](helper))(),
        ).resolves.toEqual({ name: "pashmak" });
      },
    );

    test("ValidatedRequest accepts a string body", async () => {
      const helper = await loadHelper(library);
      request.body = "hello";
      await expect(
        helper.ValidatedRequest(await stringSchemas[library](helper))(),
      ).resolves.toBe("hello");
    });

    test("errors about a string body are reported", async () => {
      const helper = await loadHelper(library);
      request.body = "hi";
      const err = await helper
        .ValidatedRequest(await stringSchemas[library](helper))()
        .then(() => undefined)
        .catch((e: unknown) => e);

      const payload = helper.formatValidationError(err) as object;
      expect(payload).toBeDefined();
      expect(JSON.stringify(payload)).not.toContain("undefined");
      // Zod puts errors about the value itself under `errors`
      expect(payload).toHaveProperty(library === "zod" ? "errors" : "root");
    });

    // a generic validator is itself a function, so it has no schema factory
    test.skipIf(library === "generic")(
      "ValidatedRequest accepts a function returning the schema",
      async () => {
        const helper = await loadHelper(library);
        const schema = await schemas[library](helper);
        request.body = { name: "pashmak" };
        await expect(helper.ValidatedRequest(() => schema)()).resolves.toEqual({
          name: "pashmak",
        });
      },
    );

    test("invalid bodies throw an error formatValidationError understands", async () => {
      const helper = await loadHelper(library);
      request.body = { name: "a" };
      const err = await helper
        .ValidatedRequest(await schemas[library](helper))()
        .then(() => undefined)
        .catch((e: unknown) => e);

      expect(err).toBeDefined();
      const payload = helper.formatValidationError(err);
      expect(payload).toBeDefined();
      expect(JSON.stringify(payload)).toContain("name");
    });

    test("ValidatedRequest validates the body by default", async () => {
      const helper = await loadHelper(library);
      Object.assign(request, { body: { page: "9" }, query: { page: "2" } });
      await expect(
        helper.ValidatedRequest(await pageSchemas[library](helper), "query")(),
      ).resolves.toMatchObject({ page: 2 });
      await expect(
        helper.ValidatedRequest(await schemas[library](helper))(),
      ).rejects.toBeDefined();
    });

    test.each([
      ["params", { params: { page: "2", id: "7" } }],
      ["query", { query: { page: "2", sort: "name" } }],
      ["headers", { headers: { page: "2", host: "x" } }],
      ["cookies", { headers: { cookie: "page=2; sid=abc" } }],
    ] as const)(
      'ValidatedRequest(schema, "%s") reads its part and converts strings',
      async (part, parts) => {
        const helper = await loadHelper(library);
        Object.assign(request, { body: { page: "9" } }, parts);
        const result = (await helper.ValidatedRequest(
          await pageSchemas[library](helper),
          part,
        )()) as { page: unknown };
        expect(result.page).toBe(2);
      },
    );

    test("formatValidationError ignores other errors", async () => {
      const helper = await loadHelper(library);
      expect(helper.formatValidationError(new Error("boom"))).toBeUndefined();
    });
  });

  describe("ajv", () => {
    const schema = {
      type: "object",
      properties: {
        email: { type: "string", format: "email" },
        role: { type: "string", default: "user" },
        address: {
          type: "object",
          properties: { city: { type: "string" } },
          required: ["city"],
        },
      },
      required: ["email"],
      additionalProperties: false,
    };

    test("applies defaults and removes extra properties on a copy", async () => {
      const helper = await loadHelper("ajv");
      const body = { email: "a@b.co", extra: 1 };
      request.body = body;
      await expect(helper.ValidatedRequest(schema)()).resolves.toEqual({
        email: "a@b.co",
        role: "user",
      });
      expect(body).toEqual({ email: "a@b.co", extra: 1 });
    });

    test("reports every error by field path", async () => {
      const helper = await loadHelper("ajv");
      request.body = { email: "nope", address: {} };
      const err = await helper
        .ValidatedRequest(schema)()
        .catch((e: unknown) => e);
      expect(helper.formatValidationError(err)).toEqual({
        email: ['must match format "email"'],
        "address.city": ["must have required property 'city'"],
      });
    });

    test("schemas built per request can be reused with the same $id", async () => {
      const helper = await loadHelper("ajv");
      request.body = { email: "a@b.co" };
      const build = () => ({ ...schema, $id: "user" });
      await helper.ValidatedRequest(build)();
      await expect(helper.ValidatedRequest(build)()).resolves.toBeDefined();
    });
  });

  describe("typebox", () => {
    const schema = async () => {
      const { Type } = await import("typebox");
      return Type.Object({
        email: Type.String({ format: "email" }),
        role: Type.Optional(Type.String({ default: "user" })),
        address: Type.Optional(
          Type.Object({ city: Type.String(), zip: Type.String() }),
        ),
      });
    };

    test("applies defaults and removes unknown properties on a copy", async () => {
      const helper = await loadHelper("typebox");
      const body = { email: "a@b.co", extra: 1 };
      request.body = body;
      await expect(helper.ValidatedRequest(await schema())()).resolves.toEqual({
        email: "a@b.co",
        role: "user",
      });
      expect(body).toEqual({ email: "a@b.co", extra: 1 });
    });

    test("reports every error by field path", async () => {
      const helper = await loadHelper("typebox");
      request.body = { email: "nope", address: {} };
      const err = await helper
        .ValidatedRequest(await schema())()
        .catch((e: unknown) => e);
      expect(helper.formatValidationError(err)).toEqual({
        email: ['must match format "email"'],
        "address.city": ["is required"],
        "address.zip": ["is required"],
      });
    });
  });

  describe("valibot", () => {
    test("removes unknown keys and reports nested errors by path", async () => {
      const v = await import("valibot");
      const helper = await loadHelper("valibot");
      const schema = v.object({
        email: v.pipe(v.string(), v.email()),
        address: v.object({ city: v.string() }),
      });

      request.body = { email: "a@b.co", address: { city: "Tehran" }, extra: 1 };
      await expect(helper.ValidatedRequest(schema)()).resolves.toEqual({
        email: "a@b.co",
        address: { city: "Tehran" },
      });

      request.body = { email: "nope", address: {} };
      const err = await helper
        .ValidatedRequest(schema)()
        .catch((e: unknown) => e);
      const payload = helper.formatValidationError(err) as {
        nested: Record<string, string[]>;
      };
      expect(Object.keys(payload.nested).sort()).toEqual([
        "address.city",
        "email",
      ]);
    });

    test("accepts async schemas", async () => {
      const v = await import("valibot");
      const helper = await loadHelper("valibot");
      const schema = v.objectAsync({
        name: v.pipeAsync(
          v.string(),
          v.checkAsync(async (name) => name !== "taken", "name is taken"),
        ),
      });
      request.body = { name: "taken" };
      const err = await helper
        .ValidatedRequest(schema)()
        .catch((e: unknown) => e);
      expect(helper.formatValidationError(err)).toEqual({
        nested: { name: ["name is taken"] },
      });
    });
  });

  describe("generic", () => {
    test("validators get the request part unconverted", async () => {
      const helper = await loadHelper("generic");
      const received: unknown[] = [];
      const spy = (data: unknown) => {
        received.push(data);
        return data;
      };
      request.body = { age: 5, ok: true, name: "5", none: null };
      request.query = { page: "2" };
      await helper.ValidatedRequest(spy)();
      await helper.ValidatedRequest(spy, "query")();
      expect(received).toEqual([
        { age: 5, ok: true, name: "5", none: null },
        { page: "2" },
      ]);
    });

    test("formatValidationError returns the errors of a ValidationError", async () => {
      const helper = (await loadHelper("generic")) as Helper & {
        ValidationError: new (errors: Record<string, string[]>) => Error;
      };
      const errors = { email: ["must be an email"] };
      expect(
        helper.formatValidationError(new helper.ValidationError(errors)),
      ).toEqual(errors);
    });

    test("async validators are awaited", async () => {
      const helper = await loadHelper("generic");
      request.body = { id: 1 };
      const validate = helper.ValidatedRequest(async (body: any) => ({
        ...body,
        checked: true,
      }));
      await expect(validate()).resolves.toEqual({ id: 1, checked: true });
    });
  });
});
