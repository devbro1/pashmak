---
sidebar_position: 11
---

# Validation

Pashmak does not implement its own validation library. Instead, it provides validation support through the `@ValidatedRequest` decorator, which integrates with popular validation libraries.

## Choosing a library

`pashmak create project` asks which validation library to use, or takes it from `--validation-library`:

| Value     | Library                                                       | Installs             |
| --------- | ------------------------------------------------------------- | -------------------- |
| `yup`     | [Yup](https://github.com/jquense/yup)                         | `yup`                |
| `zod`     | [Zod](https://zod.dev/)                                       | `zod@^4`             |
| `ajv`     | [Ajv](https://ajv.js.org/) (JSON Schema)                      | `ajv`, `ajv-formats` |
| `typebox` | [TypeBox](https://github.com/sinclairzx81/typebox)            | `typebox`            |
| `valibot` | [Valibot](https://valibot.dev/)                               | `valibot`            |
| `generic` | your own validation: a `ValidatedRequest` template to fill in | nothing              |
| `none`    | no request validation                                         | nothing              |

Only the library you select is installed in your project: `@devbro/pashmak` itself does not depend on any validation library.

## How it is wired

The selected library gets its own helper, written to `src/helpers/validation.ts`. Every helper exports the same two functions, so the rest of the project does not depend on which library you picked:

- `ValidatedRequest(schema, part = "body")`: a parameter decorator that validates one part of the request (`"body"`, `"params"`, `"query"`, `"headers"` or `"cookies"`) against `schema` (or a function returning a schema) and injects the validated value.
- `formatValidationError(err)`: returns the `errors` payload of a 422 response when `err` is a validation error of that library, and `undefined` for any other error.

Every helper behaves the same way:

- **Every library gets the same input.** The helper reads the part with `getRequestPart(request, part)` from `@devbro/pashmak/router` and hands it to the library unchanged. The framework does not convert values: a JSON body keeps its numbers, booleans and `null`s (`{"age": 5}` gives the number `5`, `{"age": "5"}` the string `"5"`), while form posts (`multipart/form-data`, `x-www-form-urlencoded`), params, query, headers and cookies only carry strings. What happens next is up to the library, so the same request can pass with one library and fail with another: Yup casts `"5"` to a number, Zod only does so with `z.coerce`, and so on.
- **Only validated values reach the controller.** Keys the schema does not list are dropped, in the body as well as in params, query, headers and cookies. They are not reported as errors. A schema that explicitly allows extra keys (`z.looseObject()`, `v.looseObject()`) keeps them.
- **The body is an object or a string.** JSON and form posts give an object; a `text/plain` body is a string, so validate it with a string schema such as `z.string()` or `{ type: "string" }`. Errors about the value itself (not one of its fields) are reported under `root` (`errors` for Zod).

The error handler in `src/initialize.ts` only calls `formatValidationError()`. With `none`, no helper is written and the error handler has no validation branch.

The helper is your code: change it as you like, for example to report errors in another shape.

## Code generators

`pashmak create feature --validations` and `pashmak generate controller` write create/update schemas for the project's library. The controllers they generate use them: `generate controller` always, `create feature` when given both `--controller` and `--validations`. In both, `create()` and `update()` take a body checked by `@ValidatedRequest(create<Name>Validation)` and `@ValidatedRequest(update<Name>Validation)` and pass it to the service (with `none` the controller is left without validation). Pass the library with `--validation-library <name>`; without it, the command asks which one to use. Nothing is guessed from `package.json` or the project files.

## Switching or combining libraries

To switch libraries, install the new one and replace `src/helpers/validation.ts` with a helper for it that exports `ValidatedRequest` and `formatValidationError`. The helper templates live in the pashmak package under `src/app/console/validation/templates/<library>/helper.ts.tpl`.

If you decide to use both Yup and Zod, you can do that as well:

```ts
import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import * as yup from "yup";
import * as z from "zod";

export function ValidatedRequest(
  validationRules:
    | yup.ObjectSchema<any>
    | (() => yup.ObjectSchema<any>)
    | z.ZodType<any>
    | (() => z.ZodType<any>),
  part: RequestPart = "body",
): ParameterDecorator {
  return createParamDecorator(async () => {
    const schema =
      typeof validationRules === "function"
        ? validationRules()
        : validationRules;
    const data = getRequestPart(ctx().get<Request>("request"), part);

    if (schema instanceof z.ZodType) {
      return await schema.parseAsync(data);
    }

    return await schema.validate(data, {
      abortEarly: false,
      stripUnknown: true,
    });
  });
}

export function formatValidationError(err: unknown): unknown {
  if (err instanceof z.ZodError) {
    return z.treeifyError(err);
  }
  if (err instanceof yup.ValidationError) {
    return Object.fromEntries(err.inner.map((e) => [e.path, e.message]));
  }
  return undefined;
}
```

## Adding support for another library

Each library is self-contained, so adding one does not touch the code of the others:

1. Add an entry to the registry in `pashmak/src/app/console/validation/validationLibraries.mts` with its key, prompt text and the packages to install.
2. Add `templates/<key>/helper.ts.tpl`, exporting `ValidatedRequest(schema, part = "body")` and `formatValidationError`. Read request parts with `getRequestPart(request, part)` from `@devbro/pashmak/router`.
3. Add `templates/<key>/schemas.ts.tpl`, exporting `create<Name>Validation`, `update<Name>Validation`, `Create<Name>Type` and `Update<Name>Type`.
4. Add a schema for it to `schemas` and `pageSchemas` in `pashmak/tests/ValidationHelpers.spec.ts`; the other tests pick the new entry up from the registry.

## Validating params, query, headers and cookies

The second argument of `ValidatedRequest` picks the part of the request to validate:

| `part`             | Validates                               |
| ------------------ | --------------------------------------- |
| `"body"` (default) | the parsed body                         |
| `"params"`         | route parameters, such as `:id`         |
| `"query"`          | the parsed query string                 |
| `"headers"`        | request headers; names are lower case   |
| `"cookies"`        | cookies parsed from the `Cookie` header |

```ts
import * as z from "zod";
import { BaseController, Controller, Get } from "@devbro/pashmak/router";
import { ValidatedRequest } from "@/helpers/validation";

const idParams = z.object({ id: z.coerce.number().int().positive() });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  sort: z.enum(["name", "-name"]).optional(),
});
const tenantHeaders = z.object({ "x-tenant-id": z.string().uuid() });

@Controller("/api/v1/users")
export class UserController extends BaseController {
  @Get()
  async list(
    @ValidatedRequest(listQuery, "query") query: z.infer<typeof listQuery>,
    @ValidatedRequest(tenantHeaders, "headers")
    headers: z.infer<typeof tenantHeaders>,
  ) {
    // query.page is a number
  }

  @Get({ path: "/:id" })
  async get(
    @ValidatedRequest(idParams, "params") params: z.infer<typeof idParams>,
  ) {
    // params.id is a number
  }
}
```

Params, query, headers and cookies arrive as strings, as do the fields of form posts. A schema that expects numbers or booleans in them has to convert them. Each library does it its own way (the helpers do not convert JSON bodies or form posts):

| Library | Converting strings                                                        |
| ------- | ------------------------------------------------------------------------- |
| Yup     | automatic: `yup.number()` casts `"5"`                                     |
| Zod     | `z.coerce.number()`, `z.coerce.boolean()`, ...                            |
| Ajv     | automatic: these parts use the `ajvCoerce` instance (`coerceTypes: true`) |
| TypeBox | automatic: these parts go through `Value.Convert()`                       |
| Valibot | in the schema: `v.pipe(v.string(), v.toNumber())`                         |
| Generic | in your validator                                                         |

Headers and cookies always carry keys your schema does not list, such as `host`. Like unknown keys anywhere else, they are dropped, not rejected.

### Cookie names and security

`parseCookies()` (and so `ValidatedRequest(schema, "cookies")`) ignores cookies whose name is already a property of a plain object, such as `__proto__`, `constructor`, `toString` or `hasOwnProperty`. This is deliberate: cookies are fully controlled by the client, and accepting these names would let a request change the prototype of the parsed object or replace its built-in methods (prototype pollution). Do not use these names for your own cookies. When a cookie name repeats, only its first value is kept.

## Using Yup Validation

Yup is a schema validation library that provides an intuitive API for validating objects.

### Basic Example

```ts
import * as yup from "yup";
import { BaseController, Controller, Post } from "@devbro/pashmak/router";
import { ValidatedRequest } from "@/helpers/validation";

@Controller("/api/v1/users")
export class UserController extends BaseController {
  static createUserSchema = yup.object({
    name: yup.string().required().min(2).max(100),
    email: yup.string().email().required(),
    age: yup.number().positive().integer().min(18),
  });

  @Post()
  async create(@ValidatedRequest(UserController.createUserSchema) data: any) {
    // data is validated and contains: { name, email, age }
    return await User.create(data);
  }
}
```

#### Dynamic Schema

You can also use a function to generate schemas dynamically:

```ts

const validationFunc = () => {
  if (someCondition) {
    return yup.object({
      title: yup.string().required().min(10).max(100),
      content: yup.string().required().min(50),
      published: yup.boolean().default(true),
    });
  }

  return yup.object({
    title: yup.string().required().min(5).max(200),
    content: yup.string().required().min(20),
  });
};


@Post()
async update(@ValidatedRequest(validationFunc) data: any) {
  // Update logic
}
```

## Using Zod Validation

Zod is a TypeScript-first schema validation library with static type inference.

```ts
import * as z from "zod";
import { BaseController, Controller, Post } from "@devbro/pashmak/router";
import { ValidatedRequest } from "@/helpers/validation";

@Controller("/api/v1/posts")
export class PostController extends BaseController {
  static createPostSchema = z.object({
    title: z.string().min(1).max(200),
    content: z.string().min(10),
    published: z.boolean().default(false),
    tags: z.array(z.string()).optional(),
  });

  @Post()
  async create(@ValidatedRequest(PostController.createPostSchema) data: any) {
    // data is validated and type-safe
    return await Post.create(data);
  }
}
```

### Dynamic Schema

Zod validation schemas can also be generated dynamically using functions:

```ts
const validationFunc = () => {
  if (someCondition) {
    return z.object({
      title: z.string().min(10).max(100),
      content: z.string().min(50),
      published: z.boolean().default(true),
    });
  }

  return z.object({
    title: z.string().min(5).max(200),
    content: z.string().min(20),
  });
};

@Post()
async update(@ValidatedRequest(validationFunc) data: any) {
  // Update logic
}
```

## Using Ajv Validation

[Ajv](https://ajv.js.org/) validates the body against a [JSON Schema](https://json-schema.org/). The helper exports the shared `ajv` instance, configured to report every error, apply `default` values and remove every property not listed in `properties` or matched by `patternProperties` (`removeAdditional: "all"`), with or without `additionalProperties: false`. Formats such as `email` and `date-time` come from `ajv-formats`. The body is validated as a copy, so the original request body is left unchanged.

```ts
import type { JSONSchemaType } from "ajv";
import { BaseController, Controller, Post } from "@devbro/pashmak/router";
import { ValidatedRequest } from "@/helpers/validation";

type CreateUser = { name: string; email: string; age?: number };

const createUserSchema: JSONSchemaType<CreateUser> = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 2, maxLength: 100 },
    email: { type: "string", format: "email" },
    age: { type: "integer", minimum: 18, nullable: true },
  },
  required: ["name", "email"],
  additionalProperties: false,
};

@Controller("/api/v1/users")
export class UserController extends BaseController {
  @Post()
  async create(@ValidatedRequest(createUserSchema) data: CreateUser) {
    return await User.create(data);
  }
}
```

A function returning the schema works as well. Ajv caches compiled schemas by object, so a schema built by a function is removed from the cache after each request. Prefer a constant schema when it does not change, so it is compiled only once.

Invalid bodies throw the helper's `ValidationError`, which keeps Ajv's `errors` array.

## Using TypeBox Validation

[TypeBox](https://github.com/sinclairzx81/typebox) builds JSON Schemas with a TypeScript API and infers their static types. The helper validates a copy of the body: `default` values are applied and properties not in the schema are removed before the body is checked.

```ts
import { type Static, Type } from "typebox";
import { BaseController, Controller, Post } from "@devbro/pashmak/router";
import { ValidatedRequest } from "@/helpers/validation";

const createUserSchema = Type.Object({
  name: Type.String({ minLength: 2, maxLength: 100 }),
  email: Type.String({ format: "email" }),
  role: Type.Optional(Type.String({ default: "user" })),
});
type CreateUser = Static<typeof createUserSchema>;

@Controller("/api/v1/users")
export class UserController extends BaseController {
  @Post()
  async create(@ValidatedRequest(createUserSchema) data: CreateUser) {
    return await User.create(data);
  }
}
```

Invalid bodies throw the helper's `ValidationError`, which keeps the errors returned by `Value.Errors()`.

## Using Valibot Validation

[Valibot](https://valibot.dev/) is a modular schema library: only the functions you import end up in your build. The helper uses `v.parseAsync()`, so both sync and async schemas (`v.objectAsync`, `v.checkAsync`, ...) work. Keys not in a `v.object()` schema are removed.

```ts
import * as v from "valibot";
import { BaseController, Controller, Post } from "@devbro/pashmak/router";
import { ValidatedRequest } from "@/helpers/validation";

const createUserSchema = v.object({
  name: v.pipe(v.string(), v.minLength(2), v.maxLength(100)),
  email: v.pipe(v.string(), v.email()),
  age: v.optional(v.pipe(v.number(), v.integer(), v.minValue(18))),
});
type CreateUser = v.InferOutput<typeof createUserSchema>;

@Controller("/api/v1/users")
export class UserController extends BaseController {
  @Post()
  async create(@ValidatedRequest(createUserSchema) data: CreateUser) {
    return await User.create(data);
  }
}
```

Invalid bodies throw Valibot's `ValiError`.

## Writing your own validation (generic)

Choose `generic` to validate requests your own way, without any library. Nothing is installed; `src/helpers/validation.ts` becomes a template marked with `TODO` comments for you to change:

- `Validator<T>`: a function that receives one part of the request and returns the validated value, or throws.
- `ValidationError`: thrown by validators, with messages by field: `new ValidationError({ email: ["must be an email"] })`.
- `ValidatedRequest(validator, part = "body")`: runs the validator on that part of the request and injects its result.
- `formatValidationError(err)`: returns the `errors` of a `ValidationError` for the 422 response.

```ts
import { BaseController, Controller, Post } from "@devbro/pashmak/router";
import {
  ValidatedRequest,
  ValidationError,
  type Validator,
} from "@/helpers/validation";

type CreateUser = { name: string; email: string };

const createUserValidation: Validator<CreateUser> = (body: any) => {
  const errors: Record<string, string[]> = {};
  if (typeof body?.name !== "string" || body.name.length < 2) {
    errors.name = ["must have at least 2 characters"];
  }
  if (typeof body?.email !== "string" || !body.email.includes("@")) {
    errors.email = ["must be an email"];
  }
  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors);
  }
  return { name: body.name, email: body.email };
};

@Controller("/api/v1/users")
export class UserController extends BaseController {
  @Post()
  async create(@ValidatedRequest(createUserValidation) data: CreateUser) {
    return await User.create(data);
  }
}
```

Validators may be `async`, for example to check that an email is not taken. The code generators write a `Validator` for the create and update bodies that you complete. Pass `--validation-library generic` to the generators to get them.

## Error Handling

When validation fails, the helper throws the library's own error. The error handler in `src/initialize.ts` asks the helper to format it and answers with status 422:

```ts
// src/initialize.ts
import { formatValidationError } from "@/helpers/validation";

httpServer().setErrorHandler(async (err: Error, req: any, res: any) => {
  if (err instanceof HttpError) {
    res.writeHead(err.statusCode, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: err.message, error: err.code }));
    logger().warn({ msg: "HttpError: " + err.message, err });
    return;
  }

  const validationErrors = formatValidationError(err);
  if (validationErrors !== undefined) {
    res.writeHead(422, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({ message: "validation error", errors: validationErrors }),
    );
    logger().warn({ msg: "ValidationError: " + err.message, err });
    return;
  }

  logger().error({ msg: "Error: " + err.message, err, method: req.method, url: req.url });
  res.writeHead(500, { "Content-Type": "" });
  res.end(JSON.stringify({ error: "Internal Server Error" }));
});
```

The `errors` payload depends on the library:

| Library | `errors`                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------- |
| Yup     | `{ "<path>": { type, message, params } }`; values of fields named like `password` are masked   |
| Zod     | the `z.treeifyError()` tree: `{ errors: [...], properties: { "<field>": { errors: [...] } } }` |
| Ajv     | messages by field path: `{ "address.city": ["must be string"] }`; `root` for the body itself   |
| TypeBox | messages by field path, like Ajv; missing properties are reported as `is required`             |
| Valibot | the `v.flatten()` result: `{ root?: [...], nested?: { "address.city": [...] } }`               |
| Generic | the `errors` given to the helper's `ValidationError`, e.g. `{ "email": ["must be an email"] }` |

## Validation Best Practices

1. **Reuse schemas**: Create common validation schemas in a shared location
2. **Provide clear error messages**: Use clear and specific error messages for better user experience
3. **Validate early**: Use validation to catch errors before they reach your controllers or services
4. **Type safety**: Leverage TypeScript types whenever possible for end-to-end type safety
