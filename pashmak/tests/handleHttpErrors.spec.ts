import { RouteParamDecodeError } from '@devbro/neko-router';
import { describe, expect, test, vi } from 'vitest';
import { handleHttpErrors } from '../src/http.mjs';

vi.mock('../src/facades.mjs', () => ({
  logger: () => ({ warn: () => {}, error: () => {} }),
}));

function fakeResponse() {
  const res = {
    status: 0,
    body: '',
    writeHead: (s: number) => (res.status = s),
    write: (b: string) => (res.body += b),
  };
  return res;
}

describe('handleHttpErrors', () => {
  test('RouteParamDecodeError becomes 400 Bad Request', async () => {
    const res = fakeResponse();
    await handleHttpErrors(new RouteParamDecodeError('name', '%E0%A4%A'), {}, res);
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_ROUTE_PARAMETER');
  });

  test('other errors are 500', async () => {
    const res = fakeResponse();
    await handleHttpErrors(new Error('boom'), {}, res);
    expect(res.status).toBe(500);
  });
});
