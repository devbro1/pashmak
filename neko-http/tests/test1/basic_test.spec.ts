import { type Request, type Response, Router } from '@devbro/neko-router';
import supertest from 'supertest';
import { describe, expect, test } from 'vitest';
import { HttpServer } from '../../src';

describe('general http server', () => {
  test('basic testing', async () => {
    const router = new Router();
    router.addRoute(['GET'], '/', (req: Request, res: Response) => {
      res.statusCode = 200;
      res.write('Hello World!');
      res.end();
    });

    router.addRoute(['GET'], '/22', (req: Request, res: Response) => {
      return 'Hello World!2';
    });

    const server = new HttpServer();
    server.setRouter(router);

    const s = supertest(server.getHttpHanlder());

    let r = await s.get('/');
    expect(r.status).toBe(200);
    expect(r.text).toBe('Hello World!');

    r = await s.get('/22');
    expect(r.status).toBe(200);
    expect(r.text).toBe('Hello World!2');
  });

  test('handle OPTIONS request', async () => {
    const router = new Router();
    router.addRoute(['GET'], '/route1', (req: Request, res: Response) => {
      res.statusCode = 200;
      res.write('Hello World!');
      res.end();
    });

    router.addRoute(['POST'], '/route1', (req: Request, res: Response) => {
      res.statusCode = 200;
      res.write('Hello World!');
      res.end();
    });

    router.addRoute(['DELETE'], '/route1', (req: Request, res: Response) => {
      res.statusCode = 200;
      res.write('Hello World!');
      res.end();
    });

    router.addRoute(['PATCH'], '/route2', (req: Request, res: Response) => {
      res.statusCode = 200;
      res.write('Hello World!');
      res.end();
    });

    const server = new HttpServer();
    server.setRouter(router);

    const s = supertest(server.getHttpHanlder());

    let r = await s.options('/route1');
    expect(r.status).toBe(204);
    expect(r.headers['access-control-allow-methods']).toBe('GET, POST, DELETE');

    r = await s.options('/route2');
    expect(r.status).toBe(204);
    expect(r.headers['access-control-allow-methods']).toBe('PATCH');

    r = await s.options('/route3');
    expect(r.status).toBe(404);
  });

  test('sets rawBody and keeps deprecated raw_body alias in sync', async () => {
    const router = new Router();
    router.addRoute(['GET'], '/raw', (req: Request) => {
      return { hasRawBody: 'rawBody' in req, inSync: req.rawBody === req.raw_body };
    });

    const server = new HttpServer();
    server.setRouter(router);

    const r = await supertest(server.getHttpHanlder()).get('/raw');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ hasRawBody: true, inSync: true });
  });

  test('route parameters are URL-decoded; invalid encoding is 400', async () => {
    const router = new Router();
    router.addRoute(['GET'], '/users/:name', (req: Request) => {
      return req.params.name;
    });
    const server = new HttpServer();
    server.setRouter(router);
    const s = supertest(server.getHttpHanlder());

    let r = await s.get('/users/john%20doe');
    expect(r.status).toBe(200);
    expect(r.text).toBe('john doe');

    r = await s.get('/users/a%2Fb');
    expect(r.status).toBe(200);
    expect(r.text).toBe('a/b');

    r = await s.get('/users/%E0%A4%A');
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_ROUTE_PARAMETER');

    r = await s.get('/users//');
    expect(r.status).toBe(404);
  });
});
