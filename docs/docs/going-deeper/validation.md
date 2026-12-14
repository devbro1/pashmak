---
sidebar_position: 11
---

# Validation

Pashmak does not implement its own validation library. Instead, it provides validation support through the `@ValidatedRequest` decorator, which integrates with popular validation libraries.

## Choosing a library

`pashmak create project` asks which validation library to use, or takes it from `--validation-library`:

| Value  | Library                               | Installs |
| ------ | ------------------------------------- | -------- |
| `yup`  | [Yup](https://github.com/jquense/yup) | `yup`    |
| `zod`  | [Zod](https://zod.dev/)               | `zod@^4` |
| `none` | no request validation                 | nothing  |

Only the library you select is installed in your project: `@devbro/pashmak` itself does not depend on any validation library.

## How it is wired

The selected library gets its own helper, written to `src/helpers/validation.ts`. Every helper exports the same two functions, so the rest of the project does not depend on which library you picked:

- `ValidatedRequest(schema)`: a parameter decorator that validates the request body against `schema` (or a function returning a schema) and injects the validated value.
- `formatValidationError(err)`: returns the `errors` payload of a 422 response when `err` is a validation error of that library, and `undefined` for any other error.

The error handler in `src/initialize.ts` only calls `formatValidationError()`. With `none`, no helper is written and the error handler has no validation branch.

The helper is your code: change it as you like, for example to report errors in another shape.

## Code generators

`pashmak create feature --validations` and `pashmak generate controller` write create/update schemas for the project's library. The library is detected from the dependencies in `package.json`; pass `--validation-library <name>` to choose it yourself.

## Switching or combining libraries

To switch libraries, install the new one and replace `src/helpers/validation.ts` with a helper for it that exports `ValidatedRequest` and `formatValidationError`. The helper templates live in the pashmak package under `src/app/console/validation/templates/<library>/helper.ts.tpl`.

If you decide to use both Yup and Zod, you can do that as well:

```ts
import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";
import * as yup from "yup";
import { z, ZodError } from "zod";

export function ValidatedRequest(
  validationRules:
    | yup.ObjectSchema<any>
    | (() => yup.ObjectSchema<any>)
    | z.ZodType<any>
    | (() => z.ZodType<any>),
): ParameterDecorator {
  return createParamDecorator(async () => {
    const schema =
      typeof validationRules === "function"
        ? validationRules()
        : validationRules;
    const requestBody = ctx().get<Request>("request").body;

    if (schema instanceof z.ZodType) {
      return await schema.parseAsync(requestBody);
    }

    return await schema
      .noUnknown()
      .validate(requestBody, { abortEarly: false });
  });
}

export function formatValidationError(err: unknown): unknown {
  if (err instanceof ZodError) {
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
2. Add `templates/<key>/helper.ts.tpl`, exporting `ValidatedRequest` and `formatValidationError`.
3. Add `templates/<key>/schemas.ts.tpl`, exporting `create<Name>Validation`, `update<Name>Validation`, `Create<Name>Type` and `Update<Name>Type`.
4. Add a valid/invalid schema for it in `pashmak/tests/ValidationHelpers.spec.ts`; the other tests pick the new entry up from the registry.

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
import { z } from "zod";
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

  logger().error({ msg: "Error: " + err.message, err });
  res.writeHead(500, { "Content-Type": "" });
  res.end(JSON.stringify({ error: "Internal Server Error" }));
});
```

The `errors` payload depends on the library:

| Library | `errors`                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------- |
| Yup     | `{ "<path>": { type, message, params } }`; values of fields named like `password` are masked   |
| Zod     | the `z.treeifyError()` tree: `{ errors: [...], properties: { "<field>": { errors: [...] } } }` |

## Validation Best Practices

1. **Reuse schemas**: Create common validation schemas in a shared location
2. **Provide clear error messages**: Use clear and specific error messages for better user experience
3. **Validate early**: Use validation to catch errors before they reach your controllers or services
4. **Type safety**: Leverage TypeScript types whenever possible for end-to-end type safety
