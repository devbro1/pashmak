import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";

// This project uses its own request validation. Everything below is a
// starting point: change it to fit the way you validate requests.

/**
 * Checks one part of a request. Returns the validated value, or throws a
 * {@link ValidationError} describing what is wrong.
 */
export type Validator<T = unknown> = (data: unknown) => T | Promise<T>;

/** Thrown by validators when a request part is invalid. */
export class ValidationError extends Error {
  /**
   * @param errors - messages by field, e.g. `{ email: ["must be an email"] }`
   */
  constructor(readonly errors: Record<string, string[]>) {
    super("validation error");
    this.name = "ValidationError";
  }
}

/**
 * Builds a decorator that runs a validator on one part of the request and
 * injects its result.
 */
function validated(part: RequestPart) {
  return <T,>(validator: Validator<T>): ParameterDecorator =>
    createParamDecorator(async () => {
      const data = getRequestPart(ctx().get<Request>("request"), part);

      // TODO: add anything every request needs before or after validation,
      // e.g. trimming strings or calling a validation library
      return await validator(data);
    });
}

/**
 * Validates the request body and injects the validated value.
 *
 * @param validator - function that checks the body, see {@link Validator}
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
 * @returns the payload, or undefined when `err` is not a validation error
 */
export function formatValidationError(err: unknown): unknown {
  if (!(err instanceof ValidationError)) {
    return undefined;
  }
  // TODO: change the shape of the payload if you need to
  return err.errors;
}
