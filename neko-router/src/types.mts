import type { IncomingMessage, ServerResponse } from 'http';
import type { Middleware } from './Middleware.mjs';

export type Request = IncomingMessage & {
  params: any;
  method: HttpMethod;
  headers?: Record<string, string>;
  body?: any;
  /** The body as received. Undefined for multipart bodies and methods without a body. */
  rawBody?: Buffer;
  /**
   * Set by neko-http when `handlerTimeout` is used; aborted when the request times out, before the 503 is sent.
   * Pass it to `fetch`, timers, etc. so the work stops too. `reason` is the 503 error.
   */
  timeoutSignal?: AbortSignal;
  files?: any;
  query?: Record<string, string>;
};

export type Response = ServerResponse;

export type LexerToken = {
  type: string;
  value: string;
};

export type HandlerType = (req: Request, res: Response, next?: (() => any) | undefined) => Promise<any> | any;

export type ControllerDecoratorOptions = {
  middlewares?: MiddlewareProvider[];
};

export type MiddlewareProvider =
  | typeof Middleware
  | Middleware
  | ((request: Request, response: Response, next: () => Promise<void>) => Promise<void>);

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'QUERY';

export type RouteCheck = (req: Request, res: Response) => boolean;
