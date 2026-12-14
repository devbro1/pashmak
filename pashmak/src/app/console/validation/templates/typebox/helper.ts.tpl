import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";
import type { TSchema } from "typebox";
import type { TLocalizedValidationError } from "typebox/error";
import { Value } from "typebox/value";

/** A TypeBox schema, or a function returning one (built per request). */
export type ValidationSchema = TSchema | (() => TSchema);

/** Thrown when a request body does not match its TypeBox schema. */
export class ValidationError extends Error {
  constructor(readonly errors: TLocalizedValidationError[]) {
    super(errors.map((e) => `${e.instancePath || "/"} ${e.message}`).join(", "));
    this.name = "ValidationError";
  }
}

/**
 * Validates the request body against a TypeBox schema and injects a validated
 * copy of it: `default` values are applied and unknown properties removed.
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

    const value = Value.Clean(
      schema,
      Value.Default(schema, Value.Clone(requestBody)),
    );
    if (!Value.Check(schema, value)) {
      throw new ValidationError(Value.Errors(schema, value));
    }
    return value;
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
  const add = (parts: string[], message: string) => {
    const key = parts.join(".") || "root";
    (errs[key] ??= []).push(message);
  };
  for (const e of err.errors) {
    const parts = e.instancePath.split("/").slice(1);
    if (e.keyword === "required") {
      // one error lists every missing property of an object
      for (const property of (e.params as { requiredProperties: string[] })
        .requiredProperties) {
        add([...parts, property], "is required");
      }
    } else {
      add(parts, e.message);
    }
  }
  return errs;
}
