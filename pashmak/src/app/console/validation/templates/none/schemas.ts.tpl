// This project has no validation library, so request bodies are not validated.
// Run `pashmak create feature --validations --validation-library <name>` after
// installing one, or check the body yourself before using these types.

export type Create{{className}}Type = {
  // TODO: define the request body
};

export type Update{{className}}Type = Partial<Create{{className}}Type>;
