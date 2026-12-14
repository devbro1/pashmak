import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";
import { Ajv, type AnySchema, type ErrorObject } from "ajv";
import addFormats from "ajv-formats";

/**
 * Shared Ajv instance: every error is reported, `default` values are applied
 * and properties not allowed by `additionalProperties: false` are removed.
 * Formats such as `email` and `date-time` come from ajv-formats.
 */
export const ajv = new Ajv({
  allErrors: true,
  removeAdditional: true,
  useDefaults: true,
});
addFormats(ajv);

/** A JSON schema, or a function returning one (built per request). */
export type ValidationSchema = AnySchema | (() => AnySchema);

/** Thrown when a request body does not match its JSON schema. */
export class ValidationError extends Error {
  constructor(readonly errors: ErrorObject[]) {
    super(ajv.errorsText(errors));
    this.name = "ValidationError";
  }
}

/**
 * Validates the request body against a JSON schema with Ajv and injects the
 * validated copy of the body (defaults applied, extra properties removed).
 *
 * @param validationRules - the schema, or a function returning it
 */
export function ValidatedRequest(
  validationRules: ValidationSchema,
): ParameterDecorator {
  return createParamDecorator(async () => {
    const built = typeof validationRules === "function";
    const schema = built ? validationRules() : validationRules;
    // Ajv changes the data it validates, so validate a copy of the body
    const body = structuredClone(ctx().get<Request>("request").body);
    try {
      // Ajv caches compiled schemas by object
      const validate = ajv.compile(schema);
      if (!validate(body)) {
        throw new ValidationError(validate.errors ?? []);
      }
      return body;
    } finally {
      // a schema built per request is a new object: drop it from the cache
      if (built) ajv.removeSchema(schema);
    }
  });
}

/**
 * Builds the `errors` payload of a 422 response from a validation error.
 *
 * @param err - any error thrown while handling a request
 * @returns messages by field path (`"address.city": ["must be string"]`,
 *   `root` for the body itself), or undefined when `err` is not a ValidationError
 */
export function formatValidationError(
  err: unknown,
): Record<string, string[]> | undefined {
  if (!(err instanceof ValidationError)) {
    return undefined;
  }

  const errs: Record<string, string[]> = {};
  for (const e of err.errors) {
    const parts = e.instancePath.split("/").slice(1);
    if (e.keyword === "required") {
      parts.push(e.params.missingProperty);
    }
    const key = parts.join(".") || "root";
    (errs[key] ??= []).push(e.message ?? e.keyword);
  }
  return errs;
}
