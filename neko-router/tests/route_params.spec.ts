import { describe, expect, test } from 'vitest';
import { Route, RouteParamDecodeError } from '../src';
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
});
