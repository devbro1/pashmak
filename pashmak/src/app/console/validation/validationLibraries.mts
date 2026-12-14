import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Separator } from "@inquirer/prompts";
import handlebars from "handlebars";
import {
  type ProviderOption,
  resolveProvider,
  type ServiceDefinition,
} from "../project/projectOptions.mjs";

/**
 * A validation library offered by `pashmak create project` and understood by
 * the code generators.
 *
 * Every library lives in its own folder, `templates/<value>/`, holding:
 * - `helper.ts.tpl`: written to the project as `src/helpers/validation.ts`
 *   (only when {@link ValidationLibrary.hasHelper} is true). It must export
 *   `ValidatedRequest(schema)` and `formatValidationError(err)`.
 * - `schemas.ts.tpl`: the create/update validations written by
 *   `create feature --validations` and `generate controller`. It must export
 *   `create<Name>Validation`, `update<Name>Validation` (when the library has
 *   a helper), `Create<Name>Type` and `Update<Name>Type`.
 *
 * Adding a library means adding an entry to {@link validationService} and
 * its template folder; nothing else has to change.
 */
export type ValidationLibrary = ProviderOption & {
  /** Whether the project gets a `src/helpers/validation.ts` helper. */
  hasHelper: boolean;
};

/** Value used when the project has no validation library. */
export const NO_VALIDATION = "none";

/** Value of the generic helper, where the project writes its own validation. */
export const GENERIC_VALIDATION = "generic";

const libraries: ValidationLibrary[] = [
  {
    value: "yup",
    name: "Yup",
    description: "https://github.com/jquense/yup",
    local: true,
    hasHelper: true,
    packages: ["yup"],
  },
  {
    value: "zod",
    name: "Zod",
    description: "https://zod.dev/",
    local: true,
    hasHelper: true,
    // z.treeifyError(), used by the helper, needs zod 4
    packages: ["zod@^4"],
  },
  {
    value: "ajv",
    name: "Ajv",
    description: "JSON Schema validator, https://ajv.js.org/",
    local: true,
    hasHelper: true,
    packages: ["ajv", "ajv-formats"],
  },
  {
    value: "typebox",
    name: "TypeBox",
    description:
      "JSON Schema type builder, https://github.com/sinclairzx81/typebox",
    local: true,
    hasHelper: true,
    packages: ["typebox"],
  },
  {
    value: "valibot",
    name: "Valibot",
    description: "Modular schema library, https://valibot.dev/",
    local: true,
    hasHelper: true,
    packages: ["valibot"],
  },
  {
    value: GENERIC_VALIDATION,
    name: "Generic (write your own)",
    description:
      "Installs nothing; adds a ValidatedRequest template to fill in with your own validation",
    local: true,
    hasHelper: true,
  },
  {
    value: NO_VALIDATION,
    name: "None",
    description: "Do not add request validation",
    local: true,
    hasHelper: false,
  },
];

/** The validation libraries, in the shape of a `create project` service. */
export const validationService: ServiceDefinition<ValidationLibrary> = {
  label: "validation",
  options: libraries,
  aliases: {},
  choices: () => [
    ...libraries
      .filter((l) => l.value !== NO_VALIDATION)
      .map(({ name, value, description }) => ({ name, value, description })),
    new Separator(),
    { name: "None", value: NO_VALIDATION, description: "No validation" },
  ],
};

/** Keys of all validation libraries, for help texts: `yup, zod, ..., none`. */
export function validationLibraryKeys(): string {
  return libraries.map((l) => l.value).join(", ");
}

/**
 * Resolves a validation library by its key.
 *
 * @param value - library key such as `yup` or `none`
 * @returns the library definition
 * @throws Error when the key is unknown
 */
export function resolveValidationLibrary(value: string): ValidationLibrary {
  return resolveProvider(validationService, value);
}

/**
 * Strips the version range from a package spec (`zod@^4` -> `zod`,
 * `@scope/pkg@1` -> `@scope/pkg`).
 */
export function packageName(spec: string): string {
  const at = spec.indexOf("@", 1);
  return at === -1 ? spec : spec.slice(0, at);
}

/**
 * Finds the validation library a project uses from its `package.json`:
 * the first library whose main package (the first in its `packages`) is
 * listed as a dependency. A project with none of them but with a
 * `src/helpers/validation.ts` helper uses the generic helper.
 *
 * @param rootDir - project root folder
 * @returns the library key: a library, `generic`, or `none`
 */
export async function detectValidationLibrary(
  rootDir: string,
): Promise<string> {
  let deps: Record<string, string> = {};
  try {
    const pkg = JSON.parse(
      await fs.readFile(path.join(rootDir, "package.json"), "utf-8"),
    );
    deps = { ...pkg.dependencies, ...pkg.devDependencies };
  } catch {}

  const found = libraries.find(
    (l) => l.packages?.length && packageName(l.packages[0]) in deps,
  );
  if (found) return found.value;

  const helper = path.join(rootDir, "src", "helpers", "validation.ts");
  const hasHelper = await fs.stat(helper).then(
    () => true,
    () => false,
  );
  return hasHelper ? GENERIC_VALIDATION : NO_VALIDATION;
}

/**
 * Picks the validation library for a code generator: the given value when
 * present, otherwise the one detected in the project at `rootDir`.
 */
export async function chooseValidationLibrary(
  rootDir: string,
  given: string | undefined,
): Promise<ValidationLibrary> {
  return resolveValidationLibrary(
    given ?? (await detectValidationLibrary(rootDir)),
  );
}

async function templatesDir(): Promise<string> {
  const dirname =
    typeof __dirname === "string"
      ? __dirname
      : path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(dirname, "templates"),
    // bundled cli running from dist/cjs/bin/
    path.join(dirname, "../app/console/validation/templates"),
  ];
  for (const candidate of candidates) {
    try {
      if ((await fs.stat(candidate)).isDirectory()) return candidate;
    } catch {}
  }
  throw new Error(
    `validation templates not found in: ${candidates.join(", ")}`,
  );
}

/**
 * Renders one template of a validation library.
 *
 * @param library - library to render the template of
 * @param file - template name without `.tpl`, e.g. `helper.ts`
 * @param data - handlebars data (e.g. `className`)
 * @returns the rendered text, or undefined when the library has no such template
 */
export async function renderValidationTemplate(
  library: ValidationLibrary,
  file: string,
  data: Record<string, unknown> = {},
): Promise<string | undefined> {
  const tplPath = path.join(await templatesDir(), library.value, `${file}.tpl`);
  let raw: string;
  try {
    raw = await fs.readFile(tplPath, "utf-8");
  } catch (e: any) {
    if (e.code === "ENOENT") return undefined;
    throw e;
  }
  return handlebars.compile(raw, { noEscape: true })(data);
}
