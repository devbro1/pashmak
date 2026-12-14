import { MiddlewareFactory } from './MiddlewareFactory.mjs';
import type {
  HandlerType,
  HttpMethod,
  LexerToken,
  MiddlewareProvider,
  Request,
  Response,
  RouteCheck,
} from './types.mjs';

/**
 * Thrown by {@link Route.match} when a route parameter is not valid
 * percent-encoding (e.g. `/users/%E0%A4%A`). Servers should answer it with
 * 400 Bad Request.
 */
export class RouteParamDecodeError extends Error {
  readonly statusCode = 400;
  constructor(
    public paramName: string,
    public rawValue: string
  ) {
    super(`Route parameter "${paramName}" is not valid percent-encoding`);
    this.name = 'RouteParamDecodeError';
  }
}

const PLAIN_PATH = /^\/(?!\/)[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/;
const DOT_SEGMENT = /\/(?:\.|%2e)/i;

/**
 * Returns the pathname of a request URL (e.g. `/users/1?x=y` gives `/users/1`).
 * Plain paths are cut at `?`/`#` without building a `URL`, which is much
 * faster. Anything else (absolute URLs, `//` prefixes, dot segments, spaces,
 * non-ASCII, ...) falls back to `new URL()`, so the result is always the same
 * as `new URL(url, 'http://localhost').pathname`.
 * @param url request url, defaults to `/`
 * @returns the url's pathname
 */
export function getRequestPath(url: string | undefined): string {
  if (!url) {
    return '/';
  }
  let end = url.length;
  const q = url.indexOf('?');
  if (q !== -1) end = q;
  const h = url.indexOf('#');
  if (h !== -1 && h < end) end = h;
  const path = end === url.length ? url : url.slice(0, end);
  if (PLAIN_PATH.test(path) && !DOT_SEGMENT.test(path)) {
    return path;
  }
  return new URL(url, 'http://localhost').pathname;
}

export class Route {
  private middlewares: MiddlewareProvider[] = [];
  private checks: RouteCheck[] = [];
  private urlRegex: RegExp;
  constructor(
    public methods: HttpMethod[],
    public path: string,
    public handler: HandlerType
  ) {
    this.urlRegex = this.pathToRegex(path);
  }
  pathToRegex(path: string): RegExp {
    const lex = this.lexUrlPath(path);
    return this.tokensToRegex(lex);
  }

  lexUrlPath(path: string) {
    const tokens = [];
    let i = 0;

    while (i < path.length) {
      const char = path[i];

      if (char === '/') {
        tokens.push({ type: 'SLASH', value: '/' });
        i++;
      } else if (char === ':') {
        let start = i + 1;
        while (start < path.length && /[a-zA-Z0-9_]/.test(path[start])) {
          start++;
        }
        tokens.push({ type: 'PARAM', value: path.slice(i + 1, start) });
        i = start;
      } else if (char === '*') {
        let start = i + 1;
        while (start < path.length && /[a-zA-Z0-9_]/.test(path[start])) {
          start++;
        }
        tokens.push({ type: 'WILDCARD', value: path.slice(i + 1, start) });
        i = start;
      } else {
        let start = i;
        while (start < path.length && !['/', ':', '*'].includes(path[start])) {
          start++;
        }
        tokens.push({ type: 'TEXT', value: path.slice(i, start) });
        i = start;
      }
    }

    return tokens;
  }
  tokensToRegex(tokens: LexerToken[]) {
    const regexParts = [];

    for (const token of tokens) {
      if (token.type === 'SLASH') {
        regexParts.push('\\/');
      } else if (token.type === 'PARAM') {
        regexParts.push(`(?<${token.value}>[^\\/]+)`);
      } else if (token.type === 'WILDCARD') {
        regexParts.push('(.+)');
      } else if (token.type === 'TEXT') {
        regexParts.push(token.value.replace(/[-/\\^$.*+?()[\]{}|]/g, '\\$&'));
      }
    }

    if (regexParts.length > 0 && regexParts[regexParts.length - 1] === '\\/') {
      regexParts[regexParts.length - 1] = '\\/?';
    } else {
      regexParts.push('\\/?');
    }

    return new RegExp(`^${regexParts.join('')}$`);
  }

  /**
   * to evaluadate if request is a match for this route
   * @param request http request
   * @returns return true if route is a match for this request
   */
  test(request: Request) {
    if (this.methods.indexOf(request.method as HttpMethod) === -1) {
      return false;
    }
    return this.testPath(getRequestPath(request.url));
  }

  testPath(pathname: string) {
    return this.urlRegex.test(pathname);
  }

  /**
   * returns true if this route accepts the given HTTP method
   * @param method http method of the request
   */
  hasMethod(method: string | undefined) {
    return this.methods.indexOf(method as HttpMethod) !== -1;
  }

  /**
   * matches a pathname (no query string) against this route, without checking the method.
   * Runs the regex once and URL-decodes each parameter.
   * @param pathname pathname, as returned by {@link getRequestPath}
   * @returns matched (decoded) params, or false when the path does not match
   * @throws RouteParamDecodeError when a parameter is not valid percent-encoding
   */
  matchPath(pathname: string): Record<string, string> | false {
    const r = this.urlRegex.exec(pathname);
    if (!r) {
      return false;
    }

    const params: Record<string, string> = {};
    const groups = r.groups;
    if (groups) {
      for (const name in groups) {
        const value = groups[name];
        if (value.indexOf('%') === -1) {
          params[name] = value;
          continue;
        }
        try {
          params[name] = decodeURIComponent(value);
        } catch {
          throw new RouteParamDecodeError(name, value);
        }
      }
    }
    return params;
  }

  /**
   * returns details of the match, otherwise it returns false.
   * Matching runs on the encoded path (so `%2F` stays inside one parameter);
   * each matched parameter is then URL-decoded.
   * @param request the request to match
   * @returns object cotaining details of match including matched (decoded) params
   * @throws RouteParamDecodeError when a parameter is not valid percent-encoding
   */
  match(request: Request) {
    if (this.methods.indexOf(request.method as HttpMethod) === -1) {
      return false;
    }

    const url = new URL(request.url || '/', 'http://localhost');

    const params = this.matchPath(url.pathname);
    if (!params) {
      return false;
    }

    return {
      url,
      params,
    };
  }

  prependMiddleware(middlewares: MiddlewareProvider | MiddlewareProvider[]) {
    this.middlewares = ([] as MiddlewareProvider[]).concat(middlewares, this.middlewares);
    return this;
  }

  addMiddleware(middlewares: MiddlewareProvider | MiddlewareProvider[]) {
    this.middlewares = this.middlewares.concat(middlewares);
    return this;
  }

  getMiddlewares() {
    return this.middlewares;
  }

  addCheck(checks: RouteCheck | RouteCheck[]) {
    this.checks = this.checks.concat(checks);
    return this;
  }

  getChecks() {
    return [...this.checks];
  }

  callHanlder(request: Request, response: Response) {
    return this.handler(request, response);
  }
}
