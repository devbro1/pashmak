import * as v from "valibot";

export const create{{className}}Validation = v.object({
  // TODO: define validation schema
});

export const update{{className}}Validation = v.partial(create{{className}}Validation);

export type Create{{className}}Type = v.InferOutput<typeof create{{className}}Validation>;
export type Update{{className}}Type = v.InferOutput<typeof update{{className}}Validation>;
