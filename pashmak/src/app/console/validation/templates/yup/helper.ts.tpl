import { ctx } from "@devbro/pashmak/context";
import {
  createParamDecorator,
  getRequestPart,
  type Request,
  type RequestPart,
} from "@devbro/pashmak/router";
import * as yup from "yup";

/** A Yup object schema, or a function returning one (built per request). */
export type ValidationSchema =
  | yup.ObjectSchema<any>
  | (() => yup.ObjectSchema<any>);

/**
 * Builds a decorator that validates one part of the request with Yup.
 * Unknown keys are rejected in the body and removed from the other parts
 * (which always carry extra keys, such as headers). Strings are cast to the
 * schema types, so `yup.number()` accepts `"5"` from a query string.
 * Every error is reported, not only the first.
 */
function validated(part: RequestPart) {
  return (validationRules: ValidationSchema): ParameterDecorator =>
    createParamDecorator(async () => {
      const schema =
        typeof validationRules === "function" ? validationRules() : validationRules;
      const data = getRequestPart(ctx().get<Request>("request"), part);

      if (part === "body") {
        return await schema.noUnknown().validate(data, { abortEarly: false });
      }
      return await schema.validate(data, { abortEarly: false, stripUnknown: true });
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
  err.inner.forEach((e: yup.ValidationError) => {
    // Sanitize sensitive fields
    const sanitizedParams = { ...e.params };
    if (/passw/i.test(e.path!)) {
      sanitizedParams.value = "******";
      sanitizedParams.originalValue = "******";
    }

    errs[e.path!] = {
      type: e.type,
      message: e.message,
      params: sanitizedParams,
    };
  });
  return errs;
}
