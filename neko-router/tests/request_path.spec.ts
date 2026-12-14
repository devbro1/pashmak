import { describe, expect, test } from 'vitest';
import { getRequestPath } from '../src';

describe('getRequestPath', () => {
  test.each([
    '/',
    '/a/b?x=1',
    '/a/b#h',
    '/a?b#c',
    '/a#b?c',
    '//users',
    '/a/../b',
    '/a/%2e%2E/b',
    '/a/./b',
    '/a/.hidden',
    '/a/b.json',
    '/a/b c',
    '/é',
    '/a\\b',
    '/a\tb',
    'http://x.com/p?q',
    '/a/%41',
    '/a/%zz',
    '',
    '/a/b/',
    '?x',
    '/a//b',
    '/a|b',
    '/a"b',
    '/a{b}',
    '/a^b',
    '/a`b',
  ])('%j gives the same pathname as new URL()', (url) => {
    expect(getRequestPath(url)).toBe(new URL(url || '/', 'http://localhost').pathname);
  });

  test('// throws like new URL() does', () => {
    expect(() => getRequestPath('//')).toThrow();
  });

  test('undefined url is /', () => {
    expect(getRequestPath(undefined)).toBe('/');
  });
});
