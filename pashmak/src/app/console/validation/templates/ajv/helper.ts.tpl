import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import { Ajv, type AnySchema, type ErrorObject } from "ajv";
import addFormats from "ajv-formats";

const options = {
  allErrors: true,
  removeAdditional: "all" as const,
  useDefaults: true,
};

/**
 * Shared Ajv instance for the body: every error is reported, `default` values
 * are applied and properties not listed in `properties` (or matched by
 * `patternProperties`) are removed, so only validated values are kept.
 * Formats such as `email` and `date-time` come from ajv-formats.
 */
export const ajv = new Ajv(options);
addFormats(ajv);

/**
 * Ajv instance for params, query, headers and cookies: same as {@link ajv},
 * but it also converts strings to the schema types (`"5"` to `5`).
 */
export const ajvCoerce = new Ajv({ ...options, coerceTypes: true });
addFormats(ajvCoerce);

/** A JSON schema, or a function returning one (built per request). */
export type ValidationSchema = AnySchema | (() => AnySchema);

/** Thrown when a request part does not match its JSON schema. */
export class ValidationError extends Error {
  constructor(readonly errors: ErrorObject[]) {
    super(ajv.errorsText(errors));
    this.name = "ValidationError";
  }
}

/**
 * Validates a copy of one part of the request with
 * Ajv and injects the validated copy (defaults applied, extra properties
 * removed).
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
    const instance = part === "body" ? ajv : ajvCoerce;
    const built = typeof validationRules === "function";
    const schema = built ? validationRules() : validationRules;
    // Ajv changes the data it validates, so validate a copy
    const data = structuredClone(
      getRequestPart(ctx().get<Request>("request"), part),
    );
    try {
      // Ajv caches compiled schemas by object
      const validate = instance.compile(schema);
      if (!validate(data)) {
        throw new ValidationError(validate.errors ?? []);
      }
      return data;
    } finally {
      // a schema built per request is a new object: drop it from the cache
      if (built) instance.removeSchema(schema);
    }
  });
}

/**
 * Builds the `errors` payload of a 422 response from a validation error.
 *
 * @param err - any error thrown while handling a request
 * @returns messages by field path (`"address.city": ["must be string"]`,
 *   `root` for the part itself), or undefined when `err` is not a ValidationError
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
