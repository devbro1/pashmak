import { execSync } from "node:child_process";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { input, Separator, select } from "@inquirer/prompts";
import { Case } from "change-case-all";
import { Command, Option } from "clipanion";
import handlebars from "handlebars";
import {
  renderValidationTemplate,
  resolveValidationLibrary,
  validationLibraryKeys,
  validationService,
} from "../validation/validationLibraries.mjs";
import {
  buildProviderChoices,
  cacheService,
  executorOptions,
  linterOptions,
  packageManagerOptions,
  QUEUE_MIGRATION_FILE,
  queueService,
  resolveBasicOption,
  resolveProvider,
  type ServiceDefinition,
  storageService,
  validateExecutorFlags,
} from "./projectOptions.mjs";

export class CreateProjectCommand extends Command {
  static paths = [[`create`, `project`]];

  static usage = Command.Usage({
    category: `Project`,
    description: `Create a new project`,
    details: `
      This command creates a new project interactively.
      You will be prompted for the project path and other configuration options.
      Every option can be passed as a flag instead; when all of them are given
      the command runs without any prompt.
    `,
    examples: [
      [`Create a new project`, `create project`],
      [
        `Create a project without prompts`,
        `create project --path ./my-app --no-git --executor tsx --package-manager npm --linter biome --validation-library zod --database-type sqlite --cache-provider memory --mailer-library none --queue-provider memory --storage-provider local`,
      ],
    ],
  });

  pathFlag = Option.String("--path", {
    description:
      "Project directory, must be empty or missing (use . for the current directory)",
    required: false,
  });
  executor = Option.String("--executor", {
    description: `TypeScript executor to use (${executorOptions.map((o) => o.value).join(", ")})`,
    required: false,
  });
  packageManager = Option.String("--package-manager", {
    description: `Package manager to use (${packageManagerOptions.map((o) => o.value).join(", ")}); the bun executor always uses bun`,
    required: false,
  });
  linter = Option.String("--linter", {
    description: `Linter to use (${linterOptions.map((o) => o.value).join(", ")})`,
    required: false,
  });
  projectPath: string = "";
  validation_library = Option.String("--validation-library", {
    description: `Validation library to use (${validationLibraryKeys()})`,
    required: false,
  });
  database_type = Option.String("--database-type", {
    description: "Database type to use (postgresql, mysql, sqlite)",
    required: false,
  });
  cache_provider = Option.String("--cache-provider,--cache-library", {
    description:
      "Cache provider to use (memory, file, disabled, redis, memcached)",
    required: false,
  });
  mailer_library = Option.String("--mailer-library", {
    description:
      "Mailer library to use (@aws-sdk/client-ses, nodemailer, none)",
    required: false,
  });
  queue_provider = Option.String("--queue-provider,--queue-library", {
    description:
      "Queue provider to use (memory, database, redis, sqs, amqp, azure_service_bus, google_pubsub)",
    required: false,
  });
  storage_provider = Option.String("--storage-provider,--storage-library", {
    description: "Storage provider to use (local, s3, gcp, azure, ftp, sftp)",
    required: false,
  });
  initGit = Option.Boolean("--git", {
    description: "Initialize a git repository (use --no-git to skip)",
    required: false,
  });

  async folderExists(folderPath: string): Promise<boolean> {
    try {
      const stats = await fs.stat(folderPath);
      return stats.isDirectory();
    } catch (error: any) {
      if (error.code === "ENOENT") {
        return false; // Folder does not exist
      }
      throw error; // Other errors (e.g., permission issues)
    }
  }

  async execute() {
    this.validateFlags();
    //setup project
    await this.setupProjectPath();
    await this.setupGit();
    await this.setupExecutorAndPackageManager();
    await this.setupLinter();
    await this.setupGeneralPackages();
    await this.setupBaseProject();
    await this.installPackages();
  }

  /**
   * Validates the executor, package manager and linter flags before anything
   * is written to disk, so a typo fails fast.
   *
   * @throws Error when a flag has an unknown value
   */
  validateFlags() {
    validateExecutorFlags(this.executor, this.packageManager);
    if (this.linter !== undefined) {
      resolveBasicOption("linter", linterOptions, this.linter);
    }
  }

  async processTplFolder(src: string, dest: string, data: any = {}) {
    const files = await fs.readdir(src, { withFileTypes: true });
    for (const file of files) {
      const srcPath = path.join(src, file.name);
      const destPath =
        file.isFile() && file.name.endsWith(".tpl")
          ? path.join(dest, file.name.substring(0, file.name.length - 4))
          : path.join(dest, file.name);

      if (file.isDirectory()) {
        await fs.mkdir(destPath, { recursive: true });
        await this.processTplFolder(srcPath, destPath, data);
      } else if (file.name.endsWith(".tpl")) {
        await this.processTplFile(srcPath, destPath, data);
      } else {
        throw new Error(`unexpected non tpl file: ${srcPath} ${file.name}`);
      }
    }
  }

  async processTplFile(src: string, dest: string, data: any = {}) {
    handlebars.registerHelper("eq", (a, b) => a === b);

    const compiledTemplate = handlebars.compile(
      (await fs.readFile(src)).toString(),
    );
    const template = await compiledTemplate(data);
    await fs.writeFile(dest, template);
  }

  async setupProjectPath() {
    // Ask for project path unless given with --path
    const pathInput =
      this.pathFlag ??
      (await input({
        message: "Enter project path (leave empty to use current directory):",
        default: "",
      }));

    // Create the project directory path
    this.projectPath = pathInput.trim()
      ? path.resolve(pathInput.trim())
      : process.cwd();

    // Create directory if it doesn't exist
    await fs.mkdir(this.projectPath, { recursive: true });

    // Check if directory is empty
    const files = await fs.readdir(this.projectPath);
    if (files.length > 0) {
      throw new Error(
        `Directory ${this.projectPath} is not empty. Please use an empty directory.`,
      );
    }
  }

  async setupExecutorAndPackageManager() {
    // ask what executor to use
    this.executor =
      this.executor ??
      (await select({
        message: "Select a TypeScript executor",
        choices: executorOptions,
      }));

    // ask what package manager to use (skip if executor is bun)
    this.packageManager =
      this.executor === "bun"
        ? "bun"
        : (this.packageManager ??
          (await select({
            message: "Select a package manager",
            choices: packageManagerOptions,
            default: "yarn",
          })));

    // use executor as package manager to start a new project
    // run command to init a project with the selected executor and package manager
    // pnpm init is non-interactive and does not accept -y
    const init_command =
      this.packageManager === "pnpm"
        ? "pnpm init"
        : `${this.packageManager} init -y`;
    execSync(init_command, {
      stdio: "inherit",
      cwd: this.projectPath,
    });

    // add commands to package.json based on the selected executor
    const packageJsonPath = path.join(this.projectPath, `package.json`);
    const packageJson = JSON.parse(await fs.readFile(packageJsonPath, `utf-8`));
    packageJson.type = "module";
    packageJson.scripts = packageJson.scripts || {};
    // NOTE: the husky "prepare" script is added in setupBaseProject(), after
    // husky has been added as a dependency. Adding it here breaks `bun add`,
    // which runs the project's prepare script before husky is installed.
    packageJson.scripts.clean = "rm -rf dist";
    if (this.executor === "bun") {
      // bun runs TypeScript and resolves tsconfig "paths" natively
      packageJson.scripts.dev =
        "bun --watch src/index.ts start --all | bunx pino-pretty";
      packageJson.scripts.cli = "bun src/index.ts";
      packageJson.scripts.start = "bun dist/index.js";
      packageJson.scripts.build =
        "bun build src/index.ts --outdir dist --target bun --packages external";
      packageJson.scripts.test = "vitest";
      packageJson.scripts["test:watch"] = "vitest --watch";
      packageJson.scripts["test:coverage"] = "vitest run --coverage";
    } else if (this.executor === "tsx") {
      packageJson.scripts.dev =
        "tsx --watch -r tsconfig-paths/register src/index.ts start --all | npx pino-pretty";
      packageJson.scripts.cli = "tsx -r tsconfig-paths/register src/index.ts";
      packageJson.scripts.start = "tsx dist/index.js";
      packageJson.scripts.build = "tsc";
      packageJson.scripts.test = "vitest";
      packageJson.scripts["test:watch"] = "vitest --watch";
      packageJson.scripts["test:coverage"] = "vitest run --coverage";
    }
    //save back to package.json
    await fs.writeFile(packageJsonPath, JSON.stringify(packageJson, null, 2));
  }

  async setupLinter() {
    // ask what linter to use
    this.linter =
      this.linter ??
      (await select({
        message: "Select a linter",
        choices: linterOptions,
      }));

    // add linter configuration to package.json based on the selected linter
    const packageJsonPath = path.join(this.projectPath, `package.json`);
    const packageJson = JSON.parse(await fs.readFile(packageJsonPath, `utf-8`));
    if (this.linter === "biome") {
      packageJson.scripts.lint = "biome check . --ext .ts,.tsx";
      packageJson.scripts.format = "biome format . --ext .ts,.tsx --write";
      this.addPackage("@biomejs/biome", true);
    } else if (this.linter === "eslint") {
      packageJson.scripts.lint = "eslint . --ext .ts,.tsx";
      packageJson.scripts.format = "eslint . --ext .ts,.tsx --fix";
      this.addPackage("eslint", true);
    } else if (this.linter === "oxlint") {
      packageJson.scripts.lint = "oxlint .";
      packageJson.scripts.format = "oxfmt .";
      this.addPackage("oxlint", true);
      this.addPackage("@oxc-project/oxfmt", true);
    }
    //save back to package.json
    await fs.writeFile(packageJsonPath, JSON.stringify(packageJson, null, 2));
  }

  async setupGeneralPackages() {
    // ask what library to use for validation and install its packages
    this.validation_library = await this.selectProvider(
      validationService,
      this.validation_library,
    );

    this.database_type =
      this.database_type ??
      (await select({
        message: "Select a database type (you can add more databases later)",
        choices: [
          {
            name: "PostgreSQL",
            value: "postgresql",
            description:
              "A powerful, open source object-relational database system",
          },
          {
            name: "MySQL",
            value: "mysql",
            description: "The world's most popular open source database",
          },
          {
            name: "SQLite",
            value: "sqlite",
            description:
              "A C library that provides a lightweight disk-based database",
          },
        ],
      }));

    if (this.database_type === "postgresql") {
      await this.addPackage("pg pg-cursor");
    } else if (this.database_type === "mysql") {
      await this.addPackage("mysql2");
    } else if (this.database_type === "sqlite") {
      await this.addPackage("sqlite3");
    } else {
      throw new Error(
        "unexpected database type: " +
          this.database_type +
          ". Valid options are: postgresql, mysql, sqlite",
      );
    }

    this.cache_provider = await this.selectProvider(
      cacheService,
      this.cache_provider,
    );

    // ask for mailer library to use
    this.mailer_library =
      this.mailer_library ??
      (await select({
        message: "Select a mailer library",
        choices: [
          {
            name: "AWS SES",
            value: "@aws-sdk/client-ses",
            description: "AWS SDK for JavaScript v3 - SES client",
          },
          {
            name: "Nodemailer",
            value: "nodemailer",
            description: "Send emails with Node.js",
          },
          new Separator(),
          {
            name: "None",
            value: "none",
            disabled: false,
          },
        ],
      }));

    if (this.mailer_library === "@aws-sdk/client-ses") {
      await this.addPackage("@aws-sdk/client-ses");
    } else if (this.mailer_library === "nodemailer") {
      await this.addPackage("nodemailer");
      await this.addPackage("@types/nodemailer", true);
    } else if (this.mailer_library === "none") {
    } else {
      throw new Error(
        "unexpected mailer library: " +
          this.mailer_library +
          ". Valid options are: @aws-sdk/client-ses, nodemailer, none",
      );
    }

    this.queue_provider = await this.selectProvider(
      queueService,
      this.queue_provider,
    );

    this.storage_provider = await this.selectProvider(
      storageService,
      this.storage_provider,
    );

    // add other packages
    await this.addPackage("@devbro/pashmak tsconfig-paths dotenv ");
    await this.addPackage(
      "husky vitest supertest @types/supertest pino-pretty typescript tsx",
      true,
    );
  }

  /**
   * Resolves the provider for a service: uses the value given on the command
   * line when present, otherwise prompts with local providers listed first.
   * Installs the packages the chosen provider needs.
   *
   * @returns the selected provider key
   */
  async selectProvider(
    service: ServiceDefinition,
    given: string | undefined,
  ): Promise<string> {
    const value =
      given ??
      (await select({
        message: `Select a ${service.label} provider`,
        choices: service.choices?.() ?? buildProviderChoices(service),
      }));

    const option = resolveProvider(service, value);
    if (option.packages?.length) {
      await this.addPackage(option.packages.join(" "));
    }
    if (option.devPackages?.length) {
      await this.addPackage(option.devPackages.join(" "), true);
    }
    return option.value;
  }

  async setupBaseProject() {
    console.log(`Using project directory: ${this.projectPath}`);

    const dirname =
      typeof __dirname === "undefined"
        ? path.dirname(fileURLToPath(import.meta.url))
        : __dirname;

    let basePath = path.join(dirname, `./base_project`);
    if ((await this.folderExists(basePath)) === false) {
      // we are running a compiled code that was bundled and the code is running from ./dist/bin/ folder.
      basePath = path.join(dirname, `../app/console/project/base_project`);
    }

    console.log(`Using base project path: ${basePath}`);
    //copy content of ./base_project to the new project directory
    const baseProjectPath = basePath;

    const validation = resolveValidationLibrary(
      this.validation_library ?? "none",
    );
    await this.processTplFolder(baseProjectPath, this.projectPath, {
      validation_library: validation.value,
      validation_helper: validation.hasHelper,
      executor: this.executor,
      package_manager: this.packageManager,
      linter: this.linter,
      database_type: this.database_type,
      cache_provider: this.cache_provider,
      queue_provider: this.queue_provider,
      storage_provider: this.storage_provider,
    });

    if (this.queue_provider !== "database") {
      // the queue_messages migration is only needed by the database queue
      await fs.rm(
        path.join(
          this.projectPath,
          "src/database/migrations",
          QUEUE_MIGRATION_FILE,
        ),
        { force: true },
      );
    }
    await this.writeValidationHelper(validation.value);
    console.log(`Copied base project files to: ${this.projectPath}`);

    //modify package.json with foldername
    const packageJsonPath = path.join(this.projectPath, "package.json");
    const packageJson = JSON.parse(await fs.readFile(packageJsonPath, `utf-8`));
    packageJson.name = Case.snake(path.basename(this.projectPath));
    packageJson.scripts = packageJson.scripts || {};
    packageJson.scripts.prepare = "husky";

    await fs.writeFile(packageJsonPath, JSON.stringify(packageJson, null, 2));
    console.log(`Updated package.json with project name: ${packageJson.name}`);
  }

  /**
   * Writes `src/helpers/validation.ts` from the template of the selected
   * validation library. Libraries without a helper (`none`) write nothing.
   *
   * @param validation_library - key of the selected validation library
   */
  async writeValidationHelper(validation_library: string) {
    const helper = await renderValidationTemplate(
      resolveValidationLibrary(validation_library),
      "helper.ts",
    );
    if (helper === undefined) return;

    const helpersDir = path.join(this.projectPath, "src", "helpers");
    await fs.mkdir(helpersDir, { recursive: true });
    await fs.writeFile(path.join(helpersDir, "validation.ts"), helper);
  }

  async addPackage(packageName: string, dev: boolean = false) {
    let install_command = "";
    switch (this.packageManager) {
      case "bun":
        install_command = `bun add ${packageName}${dev ? " -d" : ""}`;
        break;
      case "yarn":
        install_command = `yarn add ${packageName}${dev ? " -D" : ""} --no-install`;
        break;
      case "pnpm":
        install_command = `pnpm add ${packageName}${dev ? " -D" : ""} --lockfile-only`;
        break;
      case "npm":
        install_command = `npm install ${packageName}${dev ? " --save-dev" : ""} --package-lock-only`;
        break;
    }

    execSync(install_command, {
      stdio: "inherit",
      cwd: this.projectPath,
    });
  }

  async installPackages() {
    const install_command =
      this.packageManager === "bun"
        ? `bun install`
        : this.packageManager === "yarn"
          ? `yarn`
          : this.packageManager === "pnpm"
            ? `pnpm install`
            : `npm install`;

    execSync(install_command, {
      stdio: "inherit",
      cwd: this.projectPath,
    });
  }

  async setupGit() {
    // ask if user wants to initialize git repository
    this.initGit =
      this.initGit ??
      (await select({
        message: "Initialize a git repository?",
        choices: [
          {
            name: "Yes",
            value: true,
            description: "Initialize git and create first commit",
          },
          {
            name: "No",
            value: false,
            description: "Skip git initialization",
          },
        ],
      }));

    if (this.initGit) {
      const gitignoreContent = `${[
        "node_modules/",
        "dist/",
        ".env",
        ".env.*",
        "!.env.example",
        "*.log",
        "coverage/",
        ".DS_Store",
      ].join("\n")}\n`;

      await fs.writeFile(
        path.join(this.projectPath, ".gitignore"),
        gitignoreContent,
      );

      execSync(
        `git init; git add --all; git commit --allow-empty -m "chore: first commit"`,
        {
          cwd: this.projectPath,
        },
      );
    }
  }

  async catch(error: unknown) {
    // non-zero exit so scripts and CI see the failure
    process.exitCode = 1;
    if (Error.isError(error)) {
      console.error(error.message);
    } else {
      console.error(error);
    }
  }
}
