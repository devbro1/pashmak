import * as z from "zod";

export const create{{className}}Validation = z.object({
  // TODO: define validation schema
});

export const update{{className}}Validation = z.object({
  // TODO: define validation schema
});

export type Create{{className}}Type = z.infer<typeof create{{className}}Validation>;
export type Update{{className}}Type = z.infer<typeof update{{className}}Validation>;
