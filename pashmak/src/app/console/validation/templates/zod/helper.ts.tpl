import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";
import { z, ZodError } from "zod";

/** A Zod schema, or a function returning one (built per request). */
export type ValidationSchema = z.ZodType<any> | (() => z.ZodType<any>);

/**
 * Validates the request body against a Zod schema and injects the parsed value.
 * Keys not in a `z.object()` schema are stripped.
 *
 * @param validationRules - the schema, or a function returning it
 */
export function ValidatedRequest(
  validationRules: ValidationSchema,
): ParameterDecorator {
  return createParamDecorator(async () => {
    const schema =
      typeof validationRules === "function" ? validationRules() : validationRules;
    const requestBody = ctx().get<Request>("request").body;

    return await schema.parseAsync(requestBody);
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
