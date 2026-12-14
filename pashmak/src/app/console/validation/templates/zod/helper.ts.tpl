import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import { z, ZodError } from "zod";

/** A Zod schema, or a function returning one (built per request). */
export type ValidationSchema = z.ZodType<any> | (() => z.ZodType<any>);

/**
 * Validates one part of the request with Zod.
 * Keys not in a `z.object()` schema are removed. Query, params, headers and
 * cookies are strings: use `z.coerce.number()` and friends to convert them.
 *
 * @param validationRules - the schema, or a function returning it
 * @param part - the request part to validate: `"body"` (default), `"params"`,
 *   `"query"`, `"headers"` or `"cookies"`
 */
export function ValidatedRequest(
  validationRules: ValidationSchema,
  part: RequestPart = "body",
): ParameterDecorator {
  return createParamDecorator(async () => {
    const schema =
      typeof validationRules === "function"
        ? validationRules()
        : validationRules;
    const data = getRequestPart(ctx().get<Request>("request"), part);

    return await schema.parseAsync(data);
  });
}

/**
 * Builds the `errors` payload of a 422 response from a validation error.
 *
 * @param err - any error thrown while handling a request
 * @returns the `z.treeifyError()` tree, or undefined when `err` is not a ZodError
 */
export function formatValidationError(err: unknown): unknown {
  if (!(err instanceof ZodError)) {
    return undefined;
  }
  return z.treeifyError(err);
}
