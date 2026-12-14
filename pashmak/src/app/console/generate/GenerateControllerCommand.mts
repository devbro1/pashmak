import { Case } from "change-case-all";
import { Command, Option } from "clipanion";
import * as fs from "fs/promises";
import handlebars from "handlebars";
import path from "path";
import pluralize from "pluralize";
import { fileURLToPath } from "url";
import { cli } from "../../../facades.mjs";
import {
  chooseValidationLibrary,
  renderValidationTemplate,
  validationLibraryKeys,
} from "../validation/validationLibraries.mjs";

export class GenerateControllerCommand extends Command {
  static paths = [
    [`make`, `controller`],
    [`generate`, `controller`],
  ];

  name = Option.String({ required: true });

  validationLibrary = Option.String("--validation-library", {
    description: `Validation library for the request schemas (${validationLibraryKeys()}). Asked when omitted`,
    required: false,
  });

  /**
   * Writes `src/app/controllers/<Name>Controller.ts`: a CRUD controller whose
   * create and update bodies are validated with the selected library (no
   * validation with `none`).
   */
  async execute() {
    const rootDir = process.cwd();
    const className = Case.pascal(this.name);

    // resolved before writing anything, so an unknown library fails early
    const validation = await chooseValidationLibrary(this.validationLibrary);

    let dirname = typeof __dirname === "string" ? __dirname : undefined;
    if (!dirname) {
      dirname = path.dirname(fileURLToPath(import.meta.url));
    }

    const compiledTemplate = handlebars.compile(
      (await fs.readFile(path.join(dirname, "./controller.tpl"))).toString(),
    );
    const template = compiledTemplate({
      hasValidatedRequest: validation.hasHelper,
      validationSchemas: await renderValidationTemplate(
        validation,
        "schemas.ts",
        { className },
      ),
      className,
      classNameLower: Case.snake(this.name),
      routeName: Case.kebab(pluralize(this.name)),
    });

    const controllersDir = path.join(rootDir, "src", "app", "controllers");
    const filename = `${className}Controller.ts`;
    await fs.mkdir(controllersDir, { recursive: true });
    await fs.writeFile(path.join(controllersDir, filename), template);
    this.context.stdout.write(
      `Created src/app/controllers/${filename} (${validation.value})\n`,
    );
  }
}

cli().register(GenerateControllerCommand);
