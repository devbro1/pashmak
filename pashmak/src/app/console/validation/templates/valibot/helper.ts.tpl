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
 * Validates one part of the request with Valibot.
 * Keys not in a `v.object()` schema are removed. Query, params, headers and
 * cookies are strings: convert them in the schema, e.g.
 * `v.pipe(v.string(), v.toNumber())`.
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

    return await v.parseAsync(schema, data);
  });
}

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
