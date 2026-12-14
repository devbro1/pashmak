import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";
import * as v from "valibot";

type Schema = v.GenericSchema | v.GenericSchemaAsync;

/** A Valibot schema, or a function returning one (built per request). */
export type ValidationSchema = Schema | (() => Schema);

/**
 * Validates the request body against a Valibot schema and injects the parsed
 * value. Keys not in a `v.object()` schema are removed.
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

    return await v.parseAsync(schema, requestBody);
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
