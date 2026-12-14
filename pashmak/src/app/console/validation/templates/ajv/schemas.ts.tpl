import type { JSONSchemaType } from "ajv";

export type Create{{className}}Type = {
  // TODO: define the request body
};

export type Update{{className}}Type = Partial<Create{{className}}Type>;

export const create{{className}}Validation: JSONSchemaType<Create{{className}}Type> = {
  type: "object",
  properties: {
    // TODO: define validation schema
  },
  required: [],
  additionalProperties: false,
};

export const update{{className}}Validation: JSONSchemaType<Update{{className}}Type> = {
  type: "object",
  properties: {
    // TODO: define validation schema
  },
  required: [],
  additionalProperties: false,
};
