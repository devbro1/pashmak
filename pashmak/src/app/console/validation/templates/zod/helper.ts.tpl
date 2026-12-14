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
 * Builds a decorator that validates one part of the request with Zod.
 * Keys not in a `z.object()` schema are removed. Query, params, headers and
 * cookies are strings: use `z.coerce.number()` and friends to convert them.
 */
function validated(part: RequestPart) {
  return (validationRules: ValidationSchema): ParameterDecorator =>
    createParamDecorator(async () => {
      const schema =
        typeof validationRules === "function" ? validationRules() : validationRules;
      const data = getRequestPart(ctx().get<Request>("request"), part);

      return await schema.parseAsync(data);
    });
}

/**
 * Validates the request body and injects the validated value.
 *
 * @param validationRules - the schema, or a function returning it
 */
export const ValidatedRequestBody = validated("body");

/** Validates the route parameters (e.g. `:id`) and injects the validated value. */
export const ValidatedRequestParams = validated("params");

/** Validates the parsed query string and injects the validated value. */
export const ValidatedRequestQuery = validated("query");

/** Validates the request headers (lower case names) and injects the validated value. */
export const ValidatedRequestHeaders = validated("headers");

/** Validates the cookies of the `Cookie` header and injects the validated value. */
export const ValidatedRequestCookies = validated("cookies");

/** Same as {@link ValidatedRequestBody}. */
export const ValidatedRequest = ValidatedRequestBody;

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
