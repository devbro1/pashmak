import { ValidationError, type Validator } from "@/helpers/validation";

export type Create{{className}}Type = {
  // TODO: define the request body
};

export type Update{{className}}Type = Partial<Create{{className}}Type>;

export const create{{className}}Validation: Validator<Create{{className}}Type> = (data) => {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new ValidationError({ root: ["must be an object"] });
  }
  // TODO: check the fields and throw a ValidationError listing what is wrong
  return data as Create{{className}}Type;
};

export const update{{className}}Validation: Validator<Update{{className}}Type> = (data) => {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new ValidationError({ root: ["must be an object"] });
  }
  // TODO: check the fields and throw a ValidationError listing what is wrong
  return data as Update{{className}}Type;
};
