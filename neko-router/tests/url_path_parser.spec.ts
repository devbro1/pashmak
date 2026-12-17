import { describe, expect, test } from 'vitest';
import { FORBIDDEN_QUERY_KEYS, UrlPathParser } from '../src/UrlPathParser.mjs';
import { URLS } from './fixtures/urls';

describe('UrlPathParser', () => {
  test('parses all parts', () => {
    const p = new UrlPathParser('/a/b?x=1&y=a%20b&x=2&z');
    expect(p.pathname()).toBe('/a/b');
    expect(p.search()).toBe('?x=1&y=a%20b&x=2&z');
    expect(p.query()).toEqual({ x: ['1', '2'], y: 'a b', z: '' });
    expect(p.href()).toBe('/a/b?x=1&y=a%20b&x=2&z');
  });

  test.each([
    ['', '/', ''],
    ['/', '/', ''],
    ['?q=1', '/', '?q=1'],
    ['/p?', '/p', ''],
  ])('edge case %j', (url, pathname, search) => {
    const p = new UrlPathParser(url);
    expect(p.pathname()).toBe(pathname);
    expect(p.search()).toBe(search);
  });

  test.each([
    // [input, pathname]
    ['/', '/'],
    ['/a/b?x=1', '/a/b'],
    ['//users', '//users'],
    ['/a//b', '/a//b'],
    ['/a/b/', '/a/b/'],
    ['/a/.hidden', '/a/.hidden'],
    ['/a/b.json', '/a/b.json'],
    ['/a/%41', '/a/%41'],
    ['/a/%zz', '/a/%zz'],
    ['/é', '/é'],
    ['*', '*'],
    // dot segments are resolved, never above `/`
    ['/a/../b', '/b'],
    ['/a/./b', '/a/b'],
    ['/a/%2e%2E/b', '/b'],
    ['/a/.%2e/b', '/b'],
    ['/../../etc', '/etc'],
    ['/a/b/..', '/a/'],
    ['/a/.', '/a/'],
    // backslash is converted to slash before parsing
    ['/a\\b', '/a/b'],
    ['/a\\..\\..\\etc', '/etc'],
    // absolute-form
    ['http://x.com/p?q', '/p'],
    ['https://x.com:8080/a/../b', '/b'],
    ['http://x.com?q', '/'],
    ['http://x.com', '/'],
  ])('pathname of %j is %j', (url, pathname) => {
    expect(new UrlPathParser(url).pathname()).toBe(pathname);
  });

  test('undefined url is /', () => {
    expect(new UrlPathParser(undefined).pathname()).toBe('/');
  });

  test('backslash in query is converted too', () => {
    expect(new UrlPathParser('/p?a=x\\y').query()).toEqual({ a: 'x/y' });
  });

  test('drops object-specific query keys', () => {
    const p = new UrlPathParser(
      '/p?__proto__=x&constructor=y&toString=1&hasOwnProperty=1&prototype=1&valueOf=1&%5F%5Fproto%5F%5F=z&ok=1'
    );
    const q = p.query();
    expect(q).toEqual({ ok: '1' });
    expect(Object.getPrototypeOf(q)).toBe(Object.prototype);
  });

  test('forbidden keys cover Object.prototype', () => {
    for (const k of Object.getOwnPropertyNames(Object.prototype)) {
      expect(FORBIDDEN_QUERY_KEYS.has(k)).toBe(true);
    }
  });

  test('memoizes results', () => {
    const p = new UrlPathParser('/p?x=1');
    expect(p.query()).toBe(p.query());
  });

  test('matches native URL on generated urls', () => {
    for (const u of URLS) {
      const p = new UrlPathParser(u);
      const n = new URL(u, 'http://localhost');
      expect([p.pathname(), p.search()]).toEqual([n.pathname, n.search]);
    }
  });
});
