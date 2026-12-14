import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import * as yup from "yup";

/**
 * A Yup schema, or a function returning one (built per request). Bodies are
 * usually objects (`yup.object()`), but a `text/plain` body is a string, so
 * any schema such as `yup.string()` works too.
 */
export type ValidationSchema = yup.Schema<any> | (() => yup.Schema<any>);

/**
 * Validates one part of the request with Yup.
 * Keys the schema does not list are dropped, so only validated values reach
 * the controller. Strings are cast to the schema types, so `yup.number()`
 * accepts `"5"` from a query string.
 * Every error is reported, not only the first.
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

    return await schema.validate(data, {
      abortEarly: false,
      stripUnknown: true,
    });
  });
}

/**
 * Builds the `errors` payload of a 422 response from a validation error.
 * Values of password fields are masked.
 *
 * @param err - any error thrown while handling a request
 * @returns the payload, or undefined when `err` is not a Yup validation error
 */
export function formatValidationError(
  err: unknown,
): Record<string, unknown> | undefined {
  if (!(err instanceof yup.ValidationError)) {
    return undefined;
  }

  const errs: Record<string, unknown> = {};
  // a single error (e.g. from schema.validateSync) has no inner errors
  const list = err.inner.length > 0 ? err.inner : [err];
  list.forEach((e: yup.ValidationError) => {
    // Sanitize sensitive fields
    const sanitizedParams = { ...e.params };
    // errors about the part itself (e.g. a string body) have no path
    const path = e.path || "root";
    if (/passw/i.test(path)) {
      sanitizedParams.value = "******";
      sanitizedParams.originalValue = "******";
    }

    errs[path] = {
      type: e.type,
      message: e.message,
      params: sanitizedParams,
    };
  });
  return errs;
}
