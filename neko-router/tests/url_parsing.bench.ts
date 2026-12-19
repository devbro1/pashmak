import type { IncomingMessage } from 'node:http';
import { parse as parseQs } from 'node:querystring';
import type { Url } from 'node:url';
import fastDecode from 'fast-decode-uri-component';
import findMyWay from 'find-my-way';
import parseurl from 'parseurl';
import { bench, describe } from 'vitest';
import { UrlPathParser } from '../src/UrlPathParser.mjs';
import { URLS } from './fixtures/urls';

// Compares parsers over request targets as the router receives them (`req.url`: path + query).
// Add new parsers to `PARSERS`; a parser runs only in the scenarios it implements.

type Parser = Partial<{
  pathname(u: string): string;
  pathQuery(u: string): number;
}>;

function countParams(params: Iterable<unknown>): number {
  let n = 0;
  for (const _ of params) n++;
  return n;
}

const pu = (u: string) => parseurl({ url: u } as IncomingMessage) as Url;

// find-my-way only exposes URL parsing through route lookup: a catch-all route
// yields the path (`*` param) and parsed query.
const fmw = findMyWay();
fmw.on('GET', '*', () => {});
// biome-ignore lint/style/noNonNullAssertion: catch-all route always matches
const fmwFind = (u: string) => fmw.find('GET', u)!;

// fast-decode-uri-component is only a decoder: split path/query by hand and decode
// every key and value with it.
function fastDecodeQuery(u: string): [string, Record<string, string>] {
  const q = u.indexOf('?');
  const pathEnd = q < 0 ? u.length : q;
  const query: Record<string, string> = {};
  if (q >= 0) {
    for (const pair of u.slice(q + 1).split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const key = eq < 0 ? pair : pair.slice(0, eq);
      const value = eq < 0 ? '' : pair.slice(eq + 1);
      query[fastDecode(key) ?? key] = fastDecode(value) ?? value;
    }
  }
  return [u.slice(0, pathEnd) || '/', query];
}

// Native URL needs a base for path-only input.
const BASE = 'http://localhost';

const PARSERS: Record<string, Parser> = {
  'URL (native)': {
    pathname: (u) => new URL(u, BASE).pathname,
    pathQuery: (u) => {
      const p = new URL(u, BASE);
      return p.pathname.length + countParams(p.searchParams);
    },
  },
  // parseurl caches on the req object, so a fresh one is passed each call.
  parseurl: {
    pathname: (u) => pu(u).pathname ?? '',
    pathQuery: (u) => {
      const p = pu(u);
      return (p.pathname ?? '').length + Object.keys(parseQs((p.query as string) ?? '')).length;
    },
  },
  UrlPathParser: {
    pathname: (u) => new UrlPathParser(u).pathname(),
    pathQuery: (u) => {
      const p = new UrlPathParser(u);
      return p.pathname().length + Object.keys(p.query()).length;
    },
  },
  'fast-decode-uri-component': {
    pathQuery: (u) => {
      const [path, query] = fastDecodeQuery(u);
      return path.length + Object.keys(query).length;
    },
  },
  'find-my-way': {
    pathname: (u) => fmwFind(u).params['*'] as string,
    pathQuery: (u) => {
      const r = fmwFind(u);
      return (r.params['*'] as string).length + Object.keys(r.searchParams).length;
    },
  },
};

// Sanity check: every parser must agree with native URL before we time it.
const ref = PARSERS['URL (native)'] as Required<Parser>;
for (const u of URLS) {
  for (const [name, p] of Object.entries(PARSERS)) {
    for (const k of ['pathname', 'pathQuery'] as const) {
      const fn = p[k];
      if (fn && fn(u) !== ref[k](u)) throw new Error(`${name}.${k} mismatch for ${u}`);
    }
  }
}

const SCENARIOS: Array<[string, keyof Parser]> = [
  ['pathname only', 'pathname'],
  ['pathname + query params', 'pathQuery'],
];

// Exported so results are observably used and not optimized away.
export let sink = 0;
for (const [title, key] of SCENARIOS) {
  describe(`${title} (${URLS.length} urls)`, () => {
    for (const [name, parser] of Object.entries(PARSERS)) {
      const fn = parser[key] as ((u: string) => string | number) | undefined;
      if (!fn) continue;
      bench(
        name,
        () => {
          for (let i = 0; i < URLS.length; i++) {
            const r = fn(URLS[i]);
            sink += typeof r === 'number' ? r : r.length;
          }
        },
        { time: 1000 }
      );
    }
  });
}
