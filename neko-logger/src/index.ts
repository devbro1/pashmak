import pino, { type LoggerOptions } from 'pino';

export type MapObject = Record<string, object | string | number | boolean | undefined>;
export type LogLevel = 'info' | 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';
export type LogMessage = MapObject & { msg: string };

/**
 * Builds the destination for `transport.targets`.
 *
 * Pino refuses `transport.targets` together with a level formatter, because its worker thread
 * picks the targets from the numeric level in each line. Picking them here, on the main thread,
 * keeps the level labels (`"level":"info"`) and still honours the `level` of each target.
 * A target without a `level` gets everything the logger writes.
 */
function createTargetsStream(options: LoggerOptions<never, boolean>): pino.DestinationStream {
  const { targets, dedupe, worker } = options.transport as pino.TransportMultiOptions;
  const streams = targets.map(({ level, ...target }) => ({
    level: (level ?? options.level ?? 'info') as pino.Level,
    stream: pino.transport({ worker, ...target } as pino.TransportSingleOptions),
  }));

  return pino.multistream(streams, {
    dedupe: dedupe ?? false,
    levels: options.customLevels as pino.MultiStreamOptions['levels'],
  });
}

/** Structured JSON logger, a thin wrapper around Pino. */
export class Logger {
  private logger;
  private extraFunc: ((message: LogMessage) => LogMessage) | undefined;

  /**
   * @param options - Any Pino option, plus:
   *   - `extrasFunction`: called with every message; the message it returns is logged.
   *   - `stream`: where to write (default: stdout). Cannot be combined with `transport`.
   */
  constructor(
    options: LoggerOptions<never, boolean> & {
      extrasFunction?: (message: LogMessage) => LogMessage;
      stream?: pino.DestinationStream;
    } = {}
  ) {
    const { extrasFunction, stream, ...rest } = options;
    const pinoOptions: LoggerOptions<never, boolean> = {
      formatters: {
        level(label) {
          return { level: label }; // use the label (e.g., 'info', 'error'), not the number (e.g., 30, 50)
        },
      },
      ...rest,
      serializers: {
        err: pino.stdSerializers.err,
        error: pino.stdSerializers.err,
        ...rest.serializers,
      },
    };

    let destination = stream;
    if (!stream && pinoOptions.transport && 'targets' in pinoOptions.transport) {
      destination = createTargetsStream(pinoOptions);
      delete pinoOptions.transport;
    }

    this.logger = pino(pinoOptions, destination);
    this.extraFunc = extrasFunction;
  }

  /** Sets the function that is called with every message; the message it returns is logged. */
  setExtrasFunction(func: typeof this.extraFunc) {
    this.extraFunc = func;
  }

  /**
   * Logs a message at the given level.
   *
   * @param level - The log level
   * @param message - A text, an object with a `msg`, or an `Error`. An `Error` is logged under
   *   `err` (type, message, stack and its own properties), with its message as `msg`.
   * @param details - More fields for the log line, or an `Error` to log under `err`
   */
  logMessage(level: LogLevel, message: string | LogMessage | Error, details: object = {}) {
    let finalMessage: LogMessage;

    if (typeof message === 'string') {
      finalMessage = { msg: message };
    } else if (message instanceof Error) {
      finalMessage = { msg: message.message, err: message };
    } else {
      finalMessage = message;
    }
    // the fields of an Error are not enumerable: spreading it would lose its message and stack
    finalMessage = { ...finalMessage, ...(details instanceof Error ? { err: details } : details) };

    if (this.extraFunc) {
      finalMessage = this.extraFunc(finalMessage);
    }
    this.logger[level](finalMessage);
  }

  trace(message: string | LogMessage | Error, details: object = {}) {
    this.logMessage('trace', message, details);
  }

  debug(message: string | LogMessage | Error, details: object = {}) {
    this.logMessage('debug', message, details);
  }

  info(message: string | LogMessage | Error, details: object = {}) {
    this.logMessage('info', message, details);
  }

  warn(message: string | LogMessage | Error, details: object = {}) {
    this.logMessage('warn', message, details);
  }

  error(message: string | LogMessage | Error, details: object = {}) {
    this.logMessage('error', message, details);
  }

  fatal(message: string | LogMessage | Error, details: object = {}) {
    this.logMessage('fatal', message, details);
  }
}
