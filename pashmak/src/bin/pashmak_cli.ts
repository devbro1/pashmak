#!/usr/bin/env node

import { Builtins, Cli } from "clipanion";

const args = process.argv.slice(2);
const cli = new Cli({
  binaryLabel: `Pashmak CLI`,
  binaryName: `pashmak`,
  binaryVersion: `1.0.0`,
});

import { CreateProjectCommand } from "../app/console/project/CreateProjectCommand.mjs";

cli.register(Builtins.HelpCommand);
cli.register(Builtins.VersionCommand);
cli.register(CreateProjectCommand);

cli
  .run(args)
  .then((code) => {
    // a command's catch() sets process.exitCode on failure; clipanion still
    // reports 0 for errors handled by catch(), so keep the non-zero code
    process.exitCode ||= code;
  })
  .catch((err: any) => {
    console.error("Fatal error:", err.message);
    process.exit(1);
  });
