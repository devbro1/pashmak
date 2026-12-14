import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";

// This project uses its own request validation. Everything below is a
// starting point: change it to fit the way you validate requests.

/**
 * Checks a request body. Returns the validated value, or throws a
 * {@link ValidationError} describing what is wrong.
 */
export type Validator<T = unknown> = (body: unknown) => T | Promise<T>;

/** Thrown by validators when a request body is invalid. */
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
 * Validates the request body with `validator` and injects its result.
 *
 * @param validator - function that checks the body, see {@link Validator}
 */
export function ValidatedRequest<T>(validator: Validator<T>): ParameterDecorator {
  return createParamDecorator(async () => {
    const requestBody = ctx().get<Request>("request").body;

    // TODO: add anything every request needs before or after validation,
    // e.g. trimming strings or calling a validation library
    return await validator(requestBody);
  });
}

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
