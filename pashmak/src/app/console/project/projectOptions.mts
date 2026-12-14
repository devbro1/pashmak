import { Separator } from "@inquirer/prompts";

/**
 * A selectable provider for one of the project services (cache, queue,
 * storage) offered by `pashmak create project`.
 */
export type ProviderOption = {
  /** Provider key written to the generated config (e.g. `redis`, `local`). */
  value: string;
  /** Human readable name shown in the prompt. */
  name: string;
  /** Description shown in the prompt. */
  description: string;
  /** Whether the provider runs without any external service. */
  local: boolean;
  /** Runtime packages to install when this provider is selected. */
  packages?: string[];
  /** Dev packages to install when this provider is selected. */
  devPackages?: string[];
};

/** A choice shown by `@inquirer/prompts` `select`. */
export type ProviderChoice =
  Separator | { name: string; value: string; description: string };

/** Definition of a service question asked by `pashmak create project`. */
export type ServiceDefinition<T extends ProviderOption = ProviderOption> = {
  /** Label used in prompts and error messages. */
  label: string;
  /** Available providers; local providers are listed first. */
  options: T[];
  /**
   * Legacy values (package names accepted by the old `--*-library` flags)
   * mapped to their provider key.
   */
  aliases: Record<string, string>;
  /**
   * Builds the prompt choices. Defaults to {@link buildProviderChoices},
   * which groups local providers before external ones.
   */
  choices?: () => ProviderChoice[];
};

export const cacheService: ServiceDefinition = {
  label: "cache",
  options: [
    {
      value: "memory",
      name: "Memory",
      description: "In-process memory cache, no external service needed",
      local: true,
    },
    {
      value: "file",
      name: "File",
      description: "Stores cache entries as files on the local disk",
      local: true,
    },
    {
      value: "disabled",
      name: "Disabled",
      description: "No caching, every lookup is a miss",
      local: true,
    },
    {
      value: "redis",
      name: "Redis",
      description: "Redis server (installs redis)",
      local: false,
      packages: ["redis"],
    },
    {
      value: "memcached",
      name: "Memcached",
      description: "Memcached server (installs memcached)",
      local: false,
      packages: ["memcached"],
    },
  ],
  aliases: { none: "disabled" },
};

export const queueService: ServiceDefinition = {
  label: "queue",
  options: [
    {
      value: "memory",
      name: "Memory",
      description:
        "In-process queue, messages are lost on restart. Good for development",
      local: true,
    },
    {
      value: "database",
      name: "Database",
      description:
        "Stores messages in your database (adds a queue_messages migration)",
      local: true,
    },
    {
      value: "redis",
      name: "Redis",
      description: "Redis server (installs redis)",
      local: false,
      packages: ["redis"],
    },
    {
      value: "sqs",
      name: "AWS SQS",
      description: "Amazon SQS (installs @aws-sdk/client-sqs)",
      local: false,
      packages: ["@aws-sdk/client-sqs"],
    },
    {
      value: "amqp",
      name: "RabbitMQ (AMQP)",
      description: "AMQP 0-9-1 broker such as RabbitMQ (installs amqplib)",
      local: false,
      packages: ["amqplib"],
      devPackages: ["@types/amqplib"],
    },
    {
      value: "azure_service_bus",
      name: "Azure Service Bus",
      description: "Azure Service Bus (installs @azure/service-bus)",
      local: false,
      packages: ["@azure/service-bus"],
    },
    {
      value: "google_pubsub",
      name: "Google Cloud Pub/Sub",
      description: "Google Cloud Pub/Sub (installs @google-cloud/pubsub)",
      local: false,
      packages: ["@google-cloud/pubsub"],
    },
  ],
  aliases: {
    none: "memory",
    "@aws-sdk/client-sqs": "sqs",
    amqplib: "amqp",
    "@azure/service-bus": "azure_service_bus",
    "@google-cloud/pubsub": "google_pubsub",
  },
};

export const storageService: ServiceDefinition = {
  label: "storage",
  options: [
    {
      value: "local",
      name: "Local file system",
      description: "Stores files in a folder on the local disk",
      local: true,
    },
    {
      value: "s3",
      name: "AWS S3",
      description: "Amazon S3 bucket (installs @aws-sdk/client-s3)",
      local: false,
      packages: ["@aws-sdk/client-s3"],
    },
    {
      value: "gcp",
      name: "Google Cloud Storage",
      description:
        "Google Cloud Storage bucket (installs @google-cloud/storage)",
      local: false,
      packages: ["@google-cloud/storage"],
    },
    {
      value: "azure",
      name: "Azure Blob Storage",
      description:
        "Azure Blob Storage container (installs @azure/storage-blob)",
      local: false,
      packages: ["@azure/storage-blob"],
    },
    {
      value: "ftp",
      name: "FTP",
      description: "FTP server (installs basic-ftp)",
      local: false,
      packages: ["basic-ftp"],
    },
    {
      value: "sftp",
      name: "SFTP",
      description: "SFTP server (installs ssh2-sftp-client)",
      local: false,
      packages: ["ssh2-sftp-client"],
      devPackages: ["@types/ssh2-sftp-client"],
    },
  ],
  aliases: {
    none: "local",
    "@aws-sdk/client-s3": "s3",
    "@google-cloud/storage": "gcp",
    "@azure/storage-blob": "azure",
    "basic-ftp": "ftp",
    "ssh2-sftp-client": "sftp",
  },
};

/**
 * Resolves a value passed on the command line (a provider key or a legacy
 * package name) to a provider option.
 *
 * @param service - service definition to resolve against
 * @param value - provider key or legacy alias
 * @returns the matching provider option
 * @throws Error when the value is not a known provider or alias
 */
export function resolveProvider<T extends ProviderOption>(
  service: ServiceDefinition<T>,
  value: string,
): T {
  const key = service.aliases[value] ?? value;
  const option = service.options.find((o) => o.value === key);
  if (!option) {
    throw new Error(
      `unexpected ${service.label} provider: ${value}. Valid options are: ${service.options
        .map((o) => o.value)
        .join(", ")}`,
    );
  }
  return option;
}

/**
 * File name (inside `src/database/migrations`) of the migration that creates
 * the `queue_messages` table used by the database queue provider. It is only
 * kept in the generated project when the database queue is selected.
 */
export const QUEUE_MIGRATION_FILE = "2025_05_30_41330_queue_messages.ts";

/**
 * Builds the prompt choices for a service, grouping local providers (no
 * external service needed) before external ones.
 *
 * @param service - service definition to build choices for
 * @returns choices for `@inquirer/prompts` `select`
 */
export function buildProviderChoices(
  service: ServiceDefinition,
): ProviderChoice[] {
  const toChoice = (o: ProviderOption) => ({
    name: o.name,
    value: o.value,
    description: o.description,
  });
  return [
    new Separator("-- Local --"),
    ...service.options.filter((o) => o.local).map(toChoice),
    new Separator("-- External services --"),
    ...service.options.filter((o) => !o.local).map(toChoice),
  ];
}

/** A fixed choice (executor, package manager, linter) of `create project`. */
export type BasicOption = {
  /** Key accepted on the command line and stored on the command. */
  value: string;
  /** Human readable name shown in the prompt. */
  name: string;
  /** Description shown in the prompt. */
  description: string;
};

/** TypeScript executors offered by `create project` (`--executor`). */
export const executorOptions: BasicOption[] = [
  {
    name: "Bun",
    value: "bun",
    description: "Fast all-in-one JavaScript runtime",
  },
  {
    name: "TSX",
    value: "tsx",
    description: "TypeScript execute (tsx) - Node.js enhanced with esbuild",
  },
];

/** Package managers offered by `create project` (`--package-manager`). */
export const packageManagerOptions: BasicOption[] = [
  {
    name: "Yarn",
    value: "yarn",
    description: "Fast, reliable, and secure dependency management",
  },
  {
    name: "npm",
    value: "npm",
    description: "Node package manager (default)",
  },
  {
    name: "pnpm",
    value: "pnpm",
    description:
      "Fast, disk space efficient package manager with a shared store",
  },
  {
    name: "Bun",
    value: "bun",
    description: "Ultra-fast package manager built into Bun",
  },
];

/** Linters offered by `create project` (`--linter`). */
export const linterOptions: BasicOption[] = [
  {
    name: "Biome",
    value: "biome",
    description:
      "Fast formatter and linter for JavaScript, TypeScript, and more",
  },
  {
    name: "ESLint",
    value: "eslint",
    description: "Find and fix problems in your JavaScript code",
  },
  {
    name: "Oxlint",
    value: "oxlint",
    description:
      "Extremely fast JavaScript/TypeScript linter and formatter (oxlint + oxfmt)",
  },
];

/**
 * Checks a value passed on the command line against a list of fixed choices.
 *
 * @param label - name of the option, used in the error message
 * @param options - allowed choices
 * @param value - value given on the command line
 * @returns the value, when it is one of the choices
 * @throws Error when the value is not one of the choices
 */
export function resolveBasicOption(
  label: string,
  options: BasicOption[],
  value: string,
): string {
  if (!options.some((o) => o.value === value)) {
    throw new Error(
      `unexpected ${label}: ${value}. Valid options are: ${options.map((o) => o.value).join(", ")}`,
    );
  }
  return value;
}

/**
 * Validates the executor and package manager given on the command line.
 * The Bun executor always uses the Bun package manager.
 *
 * @param executor - value of `--executor`, if given
 * @param packageManager - value of `--package-manager`, if given
 * @throws Error when a value is unknown or the combination is not supported
 */
export function validateExecutorFlags(
  executor: string | undefined,
  packageManager: string | undefined,
): void {
  if (executor !== undefined) {
    resolveBasicOption("executor", executorOptions, executor);
  }
  if (packageManager !== undefined) {
    resolveBasicOption(
      "package manager",
      packageManagerOptions,
      packageManager,
    );
  }
  if (
    executor === "bun" &&
    packageManager !== undefined &&
    packageManager !== "bun"
  ) {
    throw new Error(
      `the bun executor always uses the bun package manager, got --package-manager ${packageManager}`,
    );
  }
}
