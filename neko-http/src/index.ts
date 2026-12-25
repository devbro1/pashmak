import { randomUUID, randomUUIDv7 } from 'node:crypto';
import type { EventEmitter } from 'node:events';
import { rm, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createSecureServer as createHttp2SecureServer, createServer as createHttp2Server } from 'node:http2';
import { createServer as createServerSecured } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { context_provider, ctx } from '@devbro/neko-context';
import { CompiledRoute, type HttpMethod, type Request, Route, type Router } from '@devbro/neko-router';
import formidable from 'formidable';
// @ts-expect-error
import { firstValues } from 'formidable/src/helpers/firstValues.js';
import qs from 'qs';
import { BunServerResponse } from './bun.mjs';
import {
  BunNotAvailableError,
  HttpBadRequestError,
  HttpError,
  HttpNotFoundError,
  HttpPayloadTooLargeError,
  HttpServiceUnavailableError,
  UploadWriteError,
} from './errors.mjs';

export * from './errors.mjs';

type PemInput = string | Buffer | Array<string | Buffer>;

/**
 * TLS options for `enableHttps`. Only options that Node (`https`/`http2`) and `Bun.serve` both accept
 * under the same name are listed; they are passed through unchanged.
 */
export type HttpsOptions = {
  /** Private key(s) in PEM format. */
  key: PemInput;
  /** Certificate chain(s) in PEM format. */
  cert: PemInput;
  /** Trusted CA certificates, e.g. to verify client certificates. */
  ca?: PemInput;
  /** Certificate revocation lists in PEM format. */
  crl?: PemInput;
  /** Passphrase for an encrypted `key`. */
  passphrase?: string;
  minVersion?: 'TLSv1' | 'TLSv1.1' | 'TLSv1.2' | 'TLSv1.3';
  maxVersion?: 'TLSv1' | 'TLSv1.1' | 'TLSv1.2' | 'TLSv1.3';
  /** OpenSSL cipher list. */
  ciphers?: string;
  /** OpenSSL `SSL_OP_*` bitmask. */
  secureOptions?: number;
  /** Ask clients for a certificate (mTLS). */
  requestCert?: boolean;
  /** Reject clients whose certificate is not signed by `ca`. Used with `requestCert`. */
  rejectUnauthorized?: boolean;
};

/** Returns the ID stored in the request context as `requestId`. */
export type RequestIdGenerator = (request: Request, response: ServerResponse) => string;

export type ErrorHandler = (err: Error, req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** Options for `new HttpServer(options)`. Omitted options keep their defaults. */
export type HttpServerOptions = {
  /** Folder for multipart file uploads. Default `<os.tmpdir()>/uploads`. It is not created for you: if it is unset, missing or not writable, uploading a file is an `UploadWriteError` (500). */
  uploadPath?: string;
  /** Answer `OPTIONS` requests for known paths automatically. Default `true`. */
  handleOptionsMethod?: boolean;
  useHttp2?: boolean;
  /** With `useHttp2`, also accept HTTP/1.1 clients on the same port. Node: HTTPS only; Bun: with or without HTTPS. */
  allowHttp1?: boolean;
  preferBun?: boolean;
  /** Max size in bytes of a non-multipart body (JSON, form, text, other). Default 10 MB. Larger bodies get 413. */
  maxBodySize?: number;
  /** Max total size in bytes of the files in a multipart body. Default 200 MB. Larger uploads get 413. */
  maxUploadSize?: number;
  /** Max total time in ms for a request, from when processing starts (body parsing, middlewares, handler). Default none. Slower requests get 503, after `req.timeoutSignal` is aborted. */
  handlerTimeout?: number;
  /** Max time in ms to receive the request headers (Node `http`/`https` only). Default Node's (60 s). */
  headersTimeout?: number;
  /** How long in ms an idle keep-alive connection stays open (Node `http`/`https` only). Default Node's (5 s). */
  keepAliveTimeout?: number;
  /** Close a connection with no activity for this many ms. Node: `server.setTimeout()`; Bun: `idleTimeout` (rounded up to seconds, max 255). Default runtime's. */
  idleTimeout?: number;
  /** How `requestId` is made: `'uuid7'` (UUID v7; default), `'uuid'` (UUID v4), `'counter'` (`'1'`, `'2'`, … per server instance) or a function. */
  requestId?: 'uuid7' | 'uuid' | 'counter' | RequestIdGenerator;
};

const DEFAULT_OPTIONS: HttpServerOptions = {
  uploadPath: join(tmpdir(), 'uploads'),
  handleOptionsMethod: true,
  maxBodySize: 10 * 1024 * 1024,
  maxUploadSize: 200 * 1024 * 1024,
  requestId: 'uuid7',
};

const BODY_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE', 'QUERY'];

const isBunRuntime = (): boolean => typeof (globalThis as Record<string, unknown>).Bun !== 'undefined';

export class HttpServer {
  private httpsOptions: HttpsOptions | undefined = undefined;
  private options: HttpServerOptions;
  private requestCounter: number = 1;
  private router: Router | undefined;

  constructor(options: HttpServerOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const requestId = this.options.requestId;
    if (typeof requestId === 'function') {
      this.generateRequestId = requestId;
    } else if (requestId === 'uuid') {
      this.generateRequestId = () => randomUUID();
    } else if (requestId === 'counter') {
      this.generateRequestId = () => String(this.requestCounter++);
    }
  }

  setRouter(router: Router) {
    this.router = router;
  }

  getRouter() {
    return this.router;
  }

  /** Returns a Node request listener that runs requests through this server, e.g. for `supertest`. */
  getHttpHandler() {
    return (req: IncomingMessage, res: ServerResponse) => {
      return this.handle(req, res);
    };
  }

  private async errorHandler(err: Error, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (res.headersSent) {
      return;
    }
    if (err instanceof HttpError) {
      res.writeHead(err.statusCode, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          message: err.message,
          code: err.code,
        })
      );
      return;
    }

    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Internal Server Error');
  }

  setErrorHandler(handler: ErrorHandler) {
    this.errorHandler = handler;
  }

  generateRequestId(request: IncomingMessage, response: ServerResponse): string {
    return randomUUIDv7();
  }

  setRequestIdGenerator(func: RequestIdGenerator) {
    this.generateRequestId = func as (request: IncomingMessage, response: ServerResponse) => string;
  }

  /**
   * Reads the body up to `limit` bytes.
   * @throws HttpPayloadTooLargeError when the body is larger than `limit`
   */
  private async readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
    if (Number(req.headers['content-length']) > limit) {
      throw new HttpPayloadTooLargeError();
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) {
        throw new HttpPayloadTooLargeError();
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  private uploadWriteError(cause: unknown): UploadWriteError {
    return new UploadWriteError(
      `cannot write uploaded file to "${this.options.uploadPath}". make sure the folder exists and is writable.`,
      { cause }
    );
  }

  /**
   * Checks that every uploaded file is on disk in full. formidable can report success before a failed
   * write is known, so its result alone is not enough.
   * @throws UploadWriteError when a file is missing or incomplete; the other files are deleted
   */
  private async checkUploads(files: { filepath: string; size: number }[], writeError: Error | undefined) {
    try {
      for (const file of files) {
        const { size } = await stat(file.filepath);
        if (size !== file.size) {
          throw new Error(`"${file.filepath}" has ${size} of ${file.size} bytes`);
        }
      }
    } catch (err) {
      await Promise.allSettled(files.map((file) => rm(file.filepath, { force: true })));
      throw this.uploadWriteError(writeError ?? err);
    }
  }

  /**
   * Parses the query string and, for POST/PUT/PATCH/DELETE/QUERY, the body.
   * Sets `req.body` (object for JSON/form, string for `text/*`, Buffer otherwise), `req.rawBody` (Buffer;
   * undefined for multipart and bodyless methods) and `req.files` (multipart).
   * @throws HttpBadRequestError on a malformed body, HttpPayloadTooLargeError when over a size limit,
   * UploadWriteError when an uploaded file cannot be stored
   */
  async preprocessRequest(req: Request): Promise<Request> {
    req.query = qs.parse(req.url?.split('?')[1] || '', {
      ignoreQueryPrefix: true,
      depth: 10,
      interpretNumericEntities: true,
    }) as Record<string, any>;

    req.rawBody = undefined;

    if (!BODY_METHODS.includes(req.method)) {
      return req;
    }

    const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();

    if (contentType === 'multipart/form-data') {
      const uploadPath = this.options.uploadPath;
      let fileWithoutUploadPath = false;
      const form = formidable({
        multiples: true,
        uploadDir: uploadPath,
        keepExtensions: true,
        maxFieldsSize: this.options.maxBodySize,
        maxFileSize: this.options.maxUploadSize,
        maxTotalFileSize: this.options.maxUploadSize,
        // only called for file parts: skip files when there is nowhere to store them
        filter: () => {
          fileWithoutUploadPath ||= !uploadPath;
          return !!uploadPath;
        },
      });
      const uploads: { filepath: string; size: number }[] = [];
      let writeError: Error | undefined;
      form.on('fileBegin', (_name, file) => {
        uploads.push(file);
        (file as unknown as EventEmitter).on('error', (err: Error) => {
          writeError ??= err;
        });
      });
      // on a timeout, stop storing files and delete the ones already written
      req.timeoutSignal?.addEventListener('abort', () => (form as any)._error(req.timeoutSignal?.reason), {
        once: true,
      });
      let fields: formidable.Fields;
      let files: formidable.Files;
      try {
        [fields, files] = await form.parse(req);
      } catch (err: any) {
        // formidable stops reading on an error; drain the rest so the connection does not stall
        req.resume();
        if (writeError) {
          throw this.uploadWriteError(writeError);
        }
        // formidable marks client errors with httpCode 4xx; anything else is a server error (500)
        if (err?.httpCode === 413) {
          throw new HttpPayloadTooLargeError();
        }
        if (err?.httpCode >= 400 && err?.httpCode < 500) {
          throw new HttpBadRequestError('Malformed multipart body');
        }
        throw err;
      }
      if (fileWithoutUploadPath) {
        throw new UploadWriteError('http upload folder is not set. cannot handle file upload without it.');
      }
      await this.checkUploads(uploads, writeError);
      req.body = firstValues(form, fields);
      req.files = firstValues(form, files);
      return req;
    }

    const raw = await this.readBody(req, this.options.maxBodySize ?? Number.POSITIVE_INFINITY);
    req.rawBody = raw;
    if (raw.length === 0) {
      return req;
    }

    if (contentType === 'application/json' || contentType.endsWith('+json')) {
      try {
        req.body = JSON.parse(raw.toString('utf8'));
      } catch {
        throw new HttpBadRequestError('Malformed JSON body');
      }
    } else if (contentType === 'application/x-www-form-urlencoded') {
      // first value wins for repeated keys, as before
      const body: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(raw.toString('utf8'))) {
        if (!(key in body)) {
          body[key] = value;
        }
      }
      req.body = body;
    } else if (contentType.startsWith('text/')) {
      req.body = raw.toString('utf8');
    } else {
      req.body = raw;
    }
    return req;
  }

  async handleOptionsRequest(req: Request, res: ServerResponse): Promise<CompiledRoute | undefined> {
    if (this.options.handleOptionsMethod === false) {
      return undefined;
    }

    //get all routes regardless of method
    const routes = this.router?.resolveMultiple(req);

    if (routes?.length === 0 || routes === undefined) {
      return;
    }

    let methods: HttpMethod[] = [];
    for (const route of routes || []) {
      methods = methods.concat(route.methods);
    }

    //remove duplicates
    methods = Array.from(new Set(methods));

    const r: Route = new Route(['OPTIONS'], req.url || '/', async (req: Request, res: ServerResponse) => {
      res.statusCode = 204; // No Content
      res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
      return;
    });

    const cr = new CompiledRoute(r, req, res, this.router?.getMiddlewares() || []);

    return cr;
  }

  /** Runs the error handler. If the response already started, the connection is closed so the client sees it as cut off. */
  private async handleError(err: Error, req: IncomingMessage, res: ServerResponse) {
    if (res.writableEnded) {
      return;
    }
    const headersSent = res.headersSent;
    try {
      await this.errorHandler(err, req, res);
    } catch {
      // the error handler failed (e.g. writeHead after headers were sent)
      if (!res.headersSent) {
        res.statusCode = 500;
      }
    }
    if (headersSent) {
      res.destroy();
    }
  }

  /**
   * Processes the request, for at most `handlerTimeout` ms. On a timeout, `req.timeoutSignal` is aborted
   * first (no further middleware or handler starts, and code that uses the signal stops), then the
   * returned promise rejects with the 503.
   */
  private processWithTimeout(req: IncomingMessage, res: ServerResponse): Promise<unknown> {
    const ms = this.options.handlerTimeout;
    if (!ms) {
      return this.processRequest(req, res);
    }
    const controller = new AbortController();
    (req as Request).timeoutSignal = controller.signal;
    const work = this.processRequest(req, res);
    // after a timeout the response is already sent, so a later failure has nowhere to go
    work.catch(() => {});
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new HttpServiceUnavailableError('Request timed out', 'REQUEST_TIMEOUT');
        // code that ignores the signal may still write to the ended response; without a listener that
        // 'error' event would crash the process
        res.on?.('error', () => {});
        controller.abort(error);
        reject(error);
      }, ms);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  /** Parses the body, finds the route and runs it. */
  private async processRequest(req: IncomingMessage, res: ServerResponse) {
    await this.preprocessRequest(req as Request);

    let compiledRoute = this.router?.getCompiledRoute(req as Request, res);

    if (req.method === 'OPTIONS' && compiledRoute === undefined) {
      compiledRoute = await this.handleOptionsRequest(req as Request, res);
    }

    if (compiledRoute === undefined) {
      throw new HttpNotFoundError(`Route ${req.method} ${req.url} not found`);
    }
    await compiledRoute.run();
  }

  async handle(req: IncomingMessage, res: ServerResponse) {
    // a response piped from a stream is ended by the stream, not here
    let piped = false;
    res.once?.('pipe', () => {
      piped = true;
    });

    // everything, including error handling, runs in the request context with the request ID set first
    await context_provider.run(async () => {
      try {
        ctx().set('requestId', this.generateRequestId(req, res));
        ctx().set('request', req);
        ctx().set('response', res);
        await this.processWithTimeout(req, res);
      } catch (err) {
        await this.handleError(err as Error, req, res);
      } finally {
        // make sure the response is ended, otherwise it is never sent
        // (HTTP/2 compat responses have no `destroyed`; their stream does)
        const destroyed = res.destroyed || (res as any).stream?.destroyed;
        if (!piped && !res.writableEnded && !destroyed) {
          res.end();
        }
      }
    });
  }

  /**
   * Serve over TLS. Call before `listen()`.
   * @param options key/cert plus optional TLS options, passed to Node or `Bun.serve` unchanged
   */
  enableHttps(options: HttpsOptions) {
    this.httpsOptions = options;
  }

  private bunHandler(
    bunReq: globalThis.Request,
    server: { requestIP?: (r: globalThis.Request) => { address: string; port: number } | null }
  ): Promise<globalThis.Response> {
    const readable = bunReq.body ? Readable.fromWeb(bunReq.body as any) : Readable.from([]);
    const url = new URL(bunReq.url);
    const ip = server?.requestIP?.(bunReq);

    const req = Object.assign(readable, {
      method: bunReq.method,
      url: url.pathname + url.search,
      headers: Object.fromEntries(bunReq.headers.entries()),
      httpVersion: '1.1',
      httpVersionMajor: 1,
      httpVersionMinor: 1,
      socket: { remoteAddress: ip?.address, remotePort: ip?.port, encrypted: url.protocol === 'https:' },
    }) as unknown as IncomingMessage;

    const res = new BunServerResponse();
    bunReq.signal?.addEventListener('abort', () => res.destroy());
    this.handle(req, res as unknown as ServerResponse).catch(() => res.destroy());
    return res.response;
  }

  /**
   * Starts listening. Returns the Node server, or the `Bun.serve` server with `preferBun`.
   * @param port port to listen on
   * @param callback called once the server is listening
   */
  async listen(port: number, callback: () => void) {
    if (this.options.preferBun) {
      if (!isBunRuntime()) {
        throw new BunNotAvailableError();
      }
      const me = this;
      const bunGlobal = globalThis as unknown as {
        Bun: { serve: (opts: Record<string, unknown>) => unknown };
      };
      const idle = this.options.idleTimeout;
      const bunServer = bunGlobal.Bun.serve({
        port,
        tls: this.httpsOptions ? { ...this.httpsOptions } : undefined,
        maxRequestBodySize: Math.max(this.options.maxBodySize ?? 0, this.options.maxUploadSize ?? 0) || undefined,
        idleTimeout: idle === undefined ? undefined : Math.min(255, Math.ceil(idle / 1000)),
        // HTTP/2 in Bun.serve is experimental; like Node, HTTP/1.1 is refused unless allowHttp1 is set
        ...(this.options.useHttp2 ? { http2: true, http1: this.options.allowHttp1 === true } : {}),
        async fetch(req: globalThis.Request, server: any) {
          return me.bunHandler(req, server);
        },
      });
      callback();
      return bunServer;
    }

    let server: any;

    if (this.options.useHttp2) {
      if (this.httpsOptions) {
        server = createHttp2SecureServer(
          { ...this.httpsOptions, allowHTTP1: this.options.allowHttp1 ?? false },
          this.getHttpHandler() as unknown as Parameters<typeof createHttp2SecureServer>[1]
        );
      } else {
        server = createHttp2Server(this.getHttpHandler() as unknown as Parameters<typeof createHttp2Server>[0]);
      }
    } else if (this.httpsOptions) {
      server = createServerSecured(this.httpsOptions, this.getHttpHandler());
    } else {
      server = createServer(this.getHttpHandler());
    }

    if (this.options.headersTimeout !== undefined && 'headersTimeout' in server) {
      server.headersTimeout = this.options.headersTimeout;
    }
    if (this.options.keepAliveTimeout !== undefined && 'keepAliveTimeout' in server) {
      server.keepAliveTimeout = this.options.keepAliveTimeout;
    }
    if (this.options.idleTimeout !== undefined) {
      server.setTimeout(this.options.idleTimeout);
    }

    return server.listen(port, callback);
  }
}
