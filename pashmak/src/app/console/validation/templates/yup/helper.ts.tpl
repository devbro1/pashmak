import { ctx } from "@devbro/pashmak/context";
import { createParamDecorator, type Request } from "@devbro/pashmak/router";
import * as yup from "yup";

/** A Yup object schema, or a function returning one (built per request). */
export type ValidationSchema =
  | yup.ObjectSchema<any>
  | (() => yup.ObjectSchema<any>);

/**
 * Validates the request body against a Yup schema and injects the result.
 * Unknown keys are rejected and every error is reported, not only the first.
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

    return await schema
      .noUnknown()
      .validate(requestBody, { abortEarly: false });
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
