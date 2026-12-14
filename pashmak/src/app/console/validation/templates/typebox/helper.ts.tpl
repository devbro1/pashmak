import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import type { TSchema } from "typebox";
import type { TLocalizedValidationError } from "typebox/error";
import { Value } from "typebox/value";

/** A TypeBox schema, or a function returning one (built per request). */
export type ValidationSchema = TSchema | (() => TSchema);

/** Thrown when a request part does not match its TypeBox schema. */
export class ValidationError extends Error {
  constructor(readonly errors: TLocalizedValidationError[]) {
    super(
      errors.map((e) => `${e.instancePath || "/"} ${e.message}`).join(", "),
    );
    this.name = "ValidationError";
  }
}

/**
 * Validates a copy of one part of the request with
 * TypeBox and injects it: `default` values are applied and unknown properties
 * removed. Params, query, headers and cookies are also converted from strings
 * to the schema types (`"5"` to `5`).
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

    let value = Value.Default(schema, Value.Clone(data));
    if (part !== "body") {
      value = Value.Convert(schema, value);
    }
    value = Value.Clean(schema, value);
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
 *   `root` for the part itself), or undefined when `err` is not a ValidationError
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
