import type { IncomingMessage, ServerResponse } from 'http';
import type { Middleware } from './Middleware.mjs';

export type Request = IncomingMessage & {
  params: any;
  method: HttpMethod;
  headers?: Record<string, string>;
  body?: any;
  rawBody?: any;
  /** @deprecated Use `rawBody` instead. */
  raw_body?: any;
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

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type RouteCheck = (req: Request, res: Response) => boolean;
