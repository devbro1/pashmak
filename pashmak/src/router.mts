import { ctx } from '@devbro/neko-context';
import { HttpNotFoundError } from '@devbro/neko-http/errors';
import type { BaseModel } from '@devbro/neko-orm';
import { createParamDecorator, type Request, type Response } from '@devbro/neko-router';

export * from '@devbro/neko-router';

export function Model(
  model: typeof BaseModel,
  param_name: string = 'id',
  model_field: string = 'id'
): ParameterDecorator {
  return createParamDecorator(async () => {
    const rc = await model.findOne({
      [model_field]: ctx().get<Request>('request').params[param_name],
    });
    if (!rc) {
      throw new HttpNotFoundError('Object not found', 'OBJECT_NOT_FOUND');
    }

    return rc;
  });
}

/**
 * Injects a route parameter, URL-decoded and returned as is.
 * Returns `undefined` only when the parameter is absent.
 * @param param_name name of the route parameter, e.g. `id` for `/:id`
 */
export function Param(param_name: string): ParameterDecorator {
  return createParamDecorator(() => {
    return ctx().get<Request>('request').params[param_name];
  });
}

/** A part of a request that can be validated. */
export type RequestPart = 'body' | 'params' | 'query' | 'headers' | 'cookies';

/**
 * Parses a `Cookie` request header into an object. Values are URI decoded
 * when possible; the first value wins when a cookie name repeats.
 *
 * Security: cookies named like a property of a plain object (`__proto__`,
 * `constructor`, `toString`, ...) are ignored on purpose, so a client cannot
 * change the prototype of the result or replace its built-in methods.
 *
 * @param header - value of the `Cookie` header
 * @returns cookie values by name
 */
export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const pair of (header ?? '').split(';')) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const name = pair.slice(0, eq).trim();
    if (!name || name in cookies) continue;
    let value = pair.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length > 1) {
      value = value.slice(1, -1);
    }
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

/**
 * Returns one part of a request, as used by the `ValidatedRequest`
 * decorators of `src/helpers/validation.ts`.
 *
 * - `body`: the parsed body
 * - `params`: route parameters such as `:id`
 * - `query`: the parsed query string
 * - `headers`: request headers; names are lower case
 * - `cookies`: cookies parsed from the `Cookie` header
 *
 * Values are not converted: a JSON body keeps its numbers and booleans, while
 * form fields, params, query, headers and cookies are strings. Every
 * validation helper validates exactly this value, whatever its library.
 *
 * @param request - the current request
 * @param part - the part to return
 */
export function getRequestPart(request: Request, part: RequestPart): unknown {
  switch (part) {
    case 'body':
      return request.body;
    case 'params':
      return { ...request.params };
    case 'query':
      return { ...request.query };
    case 'headers':
      return { ...request.headers };
    case 'cookies':
      return parseCookies(request.headers?.cookie);
    default:
      throw new Error(`unknown request part: ${part as string}`);
  }
}

export function ApiDocumentation(open_api_url: string, renderer: 'redoc' | 'rapidoc' = 'redoc') {
  if (renderer === 'redoc') {
    return (req: Request, res: Response) => {
      const html = `<!DOCTYPE html>
<html>
  <head>
    <title>Redoc</title>
    <!-- needed for adaptive design -->
    <meta charset="utf-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link href="https://fonts.googleapis.com/css?family=Montserrat:300,400,700|Roboto:300,400,700" rel="stylesheet">

    <!--
    Redoc doesn't change outer page styles
    -->
    <style>
      body {
        margin: 0;
        padding: 0;
      }
    </style>
  </head>
  <body>
    <redoc spec-url='${open_api_url}'></redoc>
    <script src="https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js"> </script>
  </body>
</html>`;

      res.setHeader('Content-Type', 'text/html');
      return html;
    };
  }

  if (renderer === 'rapidoc') {
    return (req: Request, res: Response) => {
      const html = `<!DOCTYPE html>
<html>
  <head>
    <title>Redoc</title>
    <!-- needed for adaptive design -->
    <meta charset="utf-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link href="https://fonts.googleapis.com/css?family=Montserrat:300,400,700|Roboto:300,400,700" rel="stylesheet">

    <!--
    Redoc doesn't change outer page styles
    -->
    <style>
      body {
        margin: 0;
        padding: 0;
      }
    </style>
  </head>
  <body>
    <script type="module" src="https://unpkg.com/rapidoc/dist/rapidoc-min.js"></script>
    <rapi-doc spec-url="${open_api_url}" theme="dark" render-style="read" show-header="false"
      show-method-in-nav-bar="as-colored-text" allow-server-selection="true"
    ></rapi-doc>
  </body>
</html>`;

      res.setHeader('Content-Type', 'text/html');
      return html;
    };
  }
}
