import { Readable, Stream } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isClass } from '@devbro/neko-helper';
import { Middleware } from './Middleware.mjs';
import { MiddlewareFactory } from './MiddlewareFactory.mjs';
import type { Route } from './Route.mjs';
import type { HandlerType, MiddlewareProvider, Request, Response } from './types.mjs';

export class CompiledRoute {
  constructor(
    public route: Route,
    public request: Request,
    public response: Response,
    public globalMiddlewares: MiddlewareProvider[] = []
  ) {
    this.prepareMiddlewares();
  }

  private middlewares: Middleware[] = [];

  getMiddlewares() {
    return this.middlewares;
  }

  private prepareMiddlewares() {
    this.middlewares = [];
    for (const middleware of [...this.globalMiddlewares, ...this.route.getMiddlewares()]) {
      if (middleware instanceof Middleware) {
        this.middlewares.push(middleware);
      } else if (isClass(middleware)) {
        this.middlewares.push((middleware as any).getInstance({}));
      } else if (typeof middleware === 'function') {
        this.middlewares.push(MiddlewareFactory.create(middleware as HandlerType));
      } else {
        throw new Error('Invalid middleware type');
      }
    }
  }

  async run() {
    return await this.runMiddlewares(this.middlewares, this.request, this.response);
  }

  prepareOutputJsonFormat<T>(obj: object | Array<any>): T {
    function traverse(value: any): any {
      if (value === undefined || value === null) {
        return null;
      }

      if (!value || typeof value !== 'object') {
        return value;
      }

      if (typeof value.toJson === 'function') {
        return traverse(value.toJson());
      }

      // to handle Date and other built-in types
      if (typeof value.toJSON === 'function') {
        return traverse(value.toJSON());
      }

      if (Array.isArray(value)) {
        return value.map(traverse);
      }

      const result: Record<string, any> = {};
      for (const key in value) {
        if (Object.hasOwn(value, key)) {
          result[key] = traverse(value[key]);
        }
      }
      return result;
    }

    return traverse(obj);
  }

  convertToString(obj: any) {
    if (typeof obj === 'string') {
      return obj;
    } else if (obj instanceof Buffer) {
      return obj.toString();
    } else if (typeof obj === 'object') {
      return JSON.stringify(this.prepareOutputJsonFormat(obj));
    }
    return String(obj);
  }

  async processResponseBody(res: Response, controllerRc: any) {
    if (controllerRc && res.writableEnded) {
      throw new Error('cannot write to response, response has already ended');
    }

    if (res.writableEnded) {
      return;
    }

    if (controllerRc) {
      const headerContentType = res.getHeader('Content-Type');
      if (controllerRc instanceof Readable) {
        // pipe the stream into the response; this also ends the response
        await pipeline(controllerRc, res);
      } else if (controllerRc instanceof Stream || Buffer.isBuffer(controllerRc)) {
        await this.writeAsync(res, controllerRc);
      } else if (!headerContentType && typeof controllerRc === 'object') {
        res.setHeader('Content-Type', 'application/json');
        res.write(this.convertToString(controllerRc));
      } else if (!headerContentType) {
        res.setHeader('Content-Type', 'text/plain');
        res.write(this.convertToString(controllerRc));
      } else {
        res.write(this.convertToString(controllerRc));
      }
      return;
    } else {
      // no body returned: 200 becomes 204, unless a stream is piping into the response
      // (stream.pipe() registers an 'unpipe' listener on its destination)
      const piped = typeof res.listenerCount === 'function' && res.listenerCount('unpipe') > 0;
      if (res.statusCode === 200 && !piped) {
        res.statusCode = 204;
      }
    }
  }

  async writeAsync(res: any, chunk: any) {
    return new Promise((resolve, reject) => {
      const ok = res.write(chunk, (err: any) => {
        if (err) reject(err);
      });
      if (ok) {
        // write went through immediately
        resolve(0);
      } else {
        // wait for 'drain' when buffer is flushed
        res.once('drain', resolve);
      }
    });
  }

  async runMiddlewares(middlewares: Middleware[], req: Request, res: Response) {
    let index = 0;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const me = this;

    async function next() {
      // the request timed out: do not start the next middleware or the handler
      req.timeoutSignal?.throwIfAborted();
      if (index >= middlewares.length) {
        const controllerRc = await me.route.callHandler(req, res);
        if (req.timeoutSignal?.aborted) {
          // too late to send the result
          if (controllerRc instanceof Readable) {
            controllerRc.destroy();
          }
          throw req.timeoutSignal.reason;
        }
        await me.processResponseBody(res, controllerRc);
        return;
      }

      const middleware: Middleware | any = middlewares[index++];

      if (middleware instanceof Middleware) {
        await middleware.call(req, res, next);
      } else if (typeof middleware === 'function') {
        await middleware(req, res, next);
      } else {
        throw new Error('does not know how to run middleware');
      }
    }

    await next();
  }
}
