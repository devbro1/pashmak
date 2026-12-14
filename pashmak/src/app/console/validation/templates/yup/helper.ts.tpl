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
  yup.ObjectSchema<any> | (() => yup.ObjectSchema<any>);

/**
 * Validates one part of the request with Yup.
 * Unknown keys are rejected in the body and removed from the other parts
 * (which always carry extra keys, such as headers). Strings are cast to the
 * schema types, so `yup.number()` accepts `"5"` from a query string.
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

    if (part === "body") {
      return await schema.noUnknown().validate(data, { abortEarly: false });
    }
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
