import { EventEmitter } from 'node:events';

type HeaderValue = string | number | string[];
type Callback = (err?: Error | null) => void;

/**
 * A minimal `ServerResponse` for `Bun.serve`. Emits `finish`/`close` and sets `headersSent` like Node.
 * A response ended in the same tick as its first write is sent with a buffered body; one that keeps
 * writing (piped or streamed) is sent as a stream.
 */
export class BunServerResponse extends EventEmitter {
  statusCode = 200;
  statusMessage = '';
  headersSent = false;
  writableEnded = false;
  writableFinished = false;
  destroyed = false;
  /** Resolves with the `Response` to return from Bun's `fetch` handler. */
  readonly response: Promise<Response>;

  private headers: Record<string, HeaderValue> = {};
  private chunks: Buffer[] = [];
  private controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  private commitScheduled = false;
  private resolveResponse!: (r: Response) => void;

  constructor() {
    super();
    this.response = new Promise((resolve) => {
      this.resolveResponse = resolve;
    });
  }

  get finished() {
    return this.writableEnded;
  }

  setHeader(name: string, value: HeaderValue) {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  getHeader(name: string) {
    return this.headers[name.toLowerCase()];
  }

  getHeaders() {
    return { ...this.headers };
  }

  getHeaderNames() {
    return Object.keys(this.headers);
  }

  hasHeader(name: string) {
    return name.toLowerCase() in this.headers;
  }

  removeHeader(name: string) {
    delete this.headers[name.toLowerCase()];
  }

  writeHead(code: number, msgOrHeaders?: string | Record<string, HeaderValue>, hdrs?: Record<string, HeaderValue>) {
    this.statusCode = code;
    const headers = typeof msgOrHeaders === 'object' ? msgOrHeaders : hdrs;
    if (typeof msgOrHeaders === 'string') {
      this.statusMessage = msgOrHeaders;
    }
    for (const [k, v] of Object.entries(headers ?? {})) {
      this.setHeader(k, v);
    }
    this.headersSent = true;
    return this;
  }

  flushHeaders() {
    this.headersSent = true;
    this.startStream();
  }

  write(chunk: unknown, encoding?: BufferEncoding | Callback, cb?: Callback) {
    const callback = typeof encoding === 'function' ? encoding : cb;
    if (this.writableEnded || this.destroyed) {
      callback?.(new Error('write after end'));
      return false;
    }
    this.headersSent = true;
    const buf = toBuffer(chunk, typeof encoding === 'string' ? encoding : undefined);
    if (buf.length > 0) {
      if (this.controller) {
        this.controller.enqueue(buf);
      } else {
        this.chunks.push(buf);
        this.scheduleStream();
      }
    }
    callback?.();
    return true;
  }

  end(chunk?: unknown, encoding?: BufferEncoding | Callback, cb?: Callback) {
    const callback = [chunk, encoding, cb].find((a) => typeof a === 'function') as Callback | undefined;
    if (this.writableEnded) {
      callback?.();
      return this;
    }
    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      this.write(chunk, typeof encoding === 'string' ? encoding : undefined);
    }
    this.headersSent = true;
    this.writableEnded = true;
    if (this.controller) {
      this.controller.close();
    } else {
      this.resolveResponse(
        new Response(this.chunks.length > 0 ? Buffer.concat(this.chunks) : null, this.responseInit())
      );
    }
    this.writableFinished = true;
    callback?.();
    this.emit('finish');
    this.emit('close');
    return this;
  }

  destroy(err?: Error) {
    if (this.destroyed) {
      return this;
    }
    // send what we have, then abort the body so the client sees the response cut off
    this.startStream();
    this.destroyed = true;
    this.writableEnded = true;
    this.controller?.error(err ?? new Error('response destroyed'));
    this.emit('close');
    return this;
  }

  private scheduleStream() {
    if (this.commitScheduled) {
      return;
    }
    this.commitScheduled = true;
    setImmediate(() => this.startStream());
  }

  private startStream() {
    if (this.controller || this.writableEnded) {
      return;
    }
    const pending = this.chunks;
    this.chunks = [];
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.controller = controller;
        for (const c of pending) {
          controller.enqueue(c);
        }
      },
      cancel: () => {
        this.destroyed = true;
        this.writableEnded = true;
        this.emit('close');
      },
    });
    this.resolveResponse(new Response(body, this.responseInit()));
  }

  private responseInit(): ResponseInit {
    const headers = new Headers();
    for (const [key, value] of Object.entries(this.headers)) {
      for (const v of Array.isArray(value) ? value : [value]) {
        headers.append(key, String(v));
      }
    }
    return { status: this.statusCode, statusText: this.statusMessage || undefined, headers };
  }
}

function toBuffer(chunk: unknown, encoding?: BufferEncoding): Buffer {
  if (Buffer.isBuffer(chunk)) {
    return chunk;
  }
  if (chunk instanceof Uint8Array) {
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (chunk === undefined || chunk === null) {
    return Buffer.alloc(0);
  }
  return Buffer.from(String(chunk), encoding);
}
