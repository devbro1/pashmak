import { createRequire } from 'node:module';

// In the CJS build import.meta.url is undefined, so fall back to __filename there.
const req = createRequire(typeof __filename !== 'undefined' ? __filename : import.meta.url);

export function loadPackage(name: string) {
  try {
    return req(name);
  } catch (error: any) {
    // @ts-expect-error
    if (Error.isError(error) && error.code === 'MODULE_NOT_FOUND') {
      error.message = `Package "${name}" is not installed. Please install proper db driver to use this database connection.`;
    }

    throw error;
  }
}
