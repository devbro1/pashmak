import { describe, expect, test } from 'vitest';
import { parseRequestUrl, Route, RouteParamDecodeError, Router } from '../src';
import type { Request } from '../src/types.mjs';

const req = (url: string) => ({ method: 'GET', url }) as Request;

describe('route parameters', () => {
  const route = new Route(['GET'], '/users/:name', async () => 'ok');

  test.each([
    ['/users/john%20doe', 'john doe'],
    ['/users/é', 'é'],
    ['/users/%E2%82%AC', '€'],
    ['/users/a%2Fb', 'a/b'],
    ['/users/plain', 'plain'],
  ])('%s is decoded to %s', (url, expected) => {
    const m = route.match(req(url));
    expect(m && m.params.name).toBe(expected);
  });

  test('encoded slash stays in one parameter', () => {
    const r = new Route(['GET'], '/:a/:b', async () => 'ok');
    const m = r.match(req('/x%2Fy/z'));
    expect(m && m.params).toEqual({ a: 'x/y', b: 'z' });
  });

  test('invalid percent-encoding throws RouteParamDecodeError', () => {
    expect(() => route.match(req('/users/%E0%A4%A'))).toThrow(RouteParamDecodeError);
    try {
      route.match(req('/users/%E0%A4%A'));
    } catch (e: any) {
      expect(e.statusCode).toBe(400);
      expect(e.paramName).toBe('name');
    }
  });

  test('parameters need at least one character', () => {
    const r = new Route(['GET'], '/:id', async () => 'ok');
    expect(r.match(req('//'))).toBe(false);
    expect(r.test(req('//'))).toBe(false);
    expect(route.match(req('/users/'))).toBe(false);
    expect(route.match(req('/users//'))).toBe(false);
    const r2 = new Route(['GET'], '/a/:id/b', async () => 'ok');
    expect(r2.match(req('/a//b'))).toBe(false);
  });

  test('a path starting with // is not read as a host', () => {
    expect(parseRequestUrl('//users').pathname).toBe('//users');
    expect(parseRequestUrl('//').pathname).toBe('//');
    expect(parseRequestUrl(undefined).pathname).toBe('/');
    const router = new Router();
    router.addRoute(['GET'], '/:id', async () => 'ok');
    expect(router.resolve(req('//users'))).toBeUndefined();
    expect(router.resolveMultiple(req('//'))).toEqual([]);
  });
});
