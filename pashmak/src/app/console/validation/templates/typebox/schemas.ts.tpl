import { type Static, Type } from "typebox";

export const create{{className}}Validation = Type.Object({
  // TODO: define validation schema
});

export const update{{className}}Validation = Type.Partial(create{{className}}Validation);

export type Create{{className}}Type = Static<typeof create{{className}}Validation>;
export type Update{{className}}Type = Static<typeof update{{className}}Validation>;
