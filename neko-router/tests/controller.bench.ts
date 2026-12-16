import { bench, describe, expect } from 'vitest';
import { Router } from '../src';
import { BaseController, Controller, Get, Post } from '../src/Controller.mjs';
import type { HttpMethod, Request, Response } from '../src/types.mjs';

@Controller('/api/v1/countries')
class CountryController extends BaseController {
  @Get()
  show() {
    return 'GET countries';
  }

  @Get({ path: '/:id' })
  showById() {
    return 'GET countries by id';
  }

  @Post()
  create() {
    return 'POST countries';
  }
}

@Controller('/api/v1/users')
class UserController extends BaseController {
  @Get()
  index() {
    return 'GET users';
  }

  @Post()
  create() {
    return 'POST users';
  }

  @Get({ path: '/:userId' })
  show() {
    return 'GET user';
  }

  @Get({ path: '/:userId/posts/:postId' })
  showPost() {
    return 'GET user post';
  }

  @Post({ path: '/:userId/posts/:postId/comments' })
  createComment() {
    return 'POST user post comment';
  }

  @Get({ path: '/:userId/posts/:postId/comments/:commentId' })
  showComment() {
    return 'GET user post comment';
  }
}

function buildRouter() {
  const router = new Router();
  router.addController(CountryController);
  router.addController(UserController);

  // pure function routes
  router.addRoute(['GET'], '/health', async () => 'ok');
  router.addRoute(['GET'], '/api/v1/shops/:shopId', async (req: Request) => req.params.shopId);
  router.addRoute(['GET'], '/api/v1/shops/:shopId/items/:itemId', async (req: Request) => req.params.itemId);
  router.addRoute(['POST'], '/api/v1/shops/:shopId/items/:itemId/reviews', async () => 'POST review');
  router.addRoute(
    ['GET'],
    '/api/v1/shops/:shopId/items/:itemId/reviews/:reviewId',
    async (req: Request) => req.params.reviewId
  );
  router.addRoute(['GET'], '/public/*filepath', async () => 'file');
  return router;
}

const router = buildRouter();
const res = {} as Response;

const req = (method: HttpMethod, url: string) => ({ method, url }) as Request;

const REQUESTS = {
  static: req('GET', '/api/v1/countries'),
  oneParam: req('GET', '/api/v1/countries/CA'),
  twoParams: req('GET', '/api/v1/users/42/posts/7'),
  threeParams: req('GET', '/api/v1/users/42/posts/7/comments/3'),
  postStatic: req('POST', '/api/v1/users'),
  postTwoParams: req('POST', '/api/v1/users/42/posts/7/comments'),
  fnStatic: req('GET', '/health'),
  fnOneParam: req('GET', '/api/v1/shops/s1'),
  fnTwoParams: req('GET', '/api/v1/shops/s1/items/i9?sort=asc'),
  fnThreeParams: req('GET', '/api/v1/shops/s1/items/i9/reviews/r5'),
  fnPostTwoParams: req('POST', '/api/v1/shops/s1/items/i9/reviews'),
  encoded: req('GET', '/api/v1/users/john%20doe/posts/a%2Fb'),
  wildcard: req('GET', '/public/css/site.css'),
  notFound: req('GET', '/api/v1/unknown/1/2/3'),
};

// sanity check once, outside the timed loops
expect(router.getCompiledRoute(REQUESTS.threeParams, res)?.request.params).toEqual({
  userId: '42',
  postId: '7',
  commentId: '3',
});
expect(router.getCompiledRoute(REQUESTS.fnTwoParams, res)?.request.params).toEqual({ shopId: 's1', itemId: 'i9' });
expect(router.getCompiledRoute(REQUESTS.encoded, res)?.request.params).toEqual({ userId: 'john doe', postId: 'a/b' });
expect(router.getCompiledRoute(REQUESTS.postTwoParams, res)).toBeDefined();
expect(router.getCompiledRoute(REQUESTS.notFound, res)).toBeUndefined();

const OPTIONS = { iterations: 100_000 };

describe('router setup', () => {
  bench('addController + addRoute', () => {
    buildRouter();
  });
});

describe('getCompiledRoute', () => {
  for (const [name, r] of Object.entries(REQUESTS)) {
    bench(
      name,
      () => {
        router.getCompiledRoute(r, res);
      },
      OPTIONS
    );
  }
});

describe('resolve + match', () => {
  bench(
    'all requests',
    () => {
      for (const r of Object.values(REQUESTS)) {
        router.resolve(r)?.match(r);
      }
    },
    OPTIONS
  );
});
