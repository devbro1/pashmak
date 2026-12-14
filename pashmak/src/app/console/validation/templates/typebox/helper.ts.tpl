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
    super(errors.map((e) => `${e.instancePath || "/"} ${e.message}`).join(", "));
    this.name = "ValidationError";
  }
}

/**
 * Builds a decorator that validates a copy of one part of the request with
 * TypeBox and injects it: `default` values are applied and unknown properties
 * removed. Params, query, headers and cookies are also converted from strings
 * to the schema types (`"5"` to `5`).
 */
function validated(part: RequestPart) {
  return (validationRules: ValidationSchema): ParameterDecorator =>
    createParamDecorator(async () => {
      const schema =
        typeof validationRules === "function" ? validationRules() : validationRules;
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
