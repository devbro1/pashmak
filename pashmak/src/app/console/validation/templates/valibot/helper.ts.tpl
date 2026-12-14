import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import * as v from "valibot";

type Schema = v.GenericSchema | v.GenericSchemaAsync;

/** A Valibot schema, or a function returning one (built per request). */
export type ValidationSchema = Schema | (() => Schema);

/**
 * Builds a decorator that validates one part of the request with Valibot.
 * Keys not in a `v.object()` schema are removed. Query, params, headers and
 * cookies are strings: convert them in the schema, e.g.
 * `v.pipe(v.string(), v.toNumber())`.
 */
function validated(part: RequestPart) {
  return (validationRules: ValidationSchema): ParameterDecorator =>
    createParamDecorator(async () => {
      const schema =
        typeof validationRules === "function" ? validationRules() : validationRules;
      const data = getRequestPart(ctx().get<Request>("request"), part);

      return await v.parseAsync(schema, data);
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
 * @returns the `v.flatten()` result (`{ root?, nested?: { "a.b": [...] } }`),
 *   or undefined when `err` is not a ValiError
 */
export function formatValidationError(err: unknown): unknown {
  if (!(err instanceof v.ValiError)) {
    return undefined;
  }
  return v.flatten(err.issues);
}
