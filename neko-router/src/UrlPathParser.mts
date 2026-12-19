/**
 * Query keys that are dropped by {@link UrlPathParser.query}: every property name of
 * `Object.prototype` (`__proto__`, `constructor`, `toString`, `hasOwnProperty`, ...) plus
 * `prototype`. Such keys could shadow or poison built-in object behaviour (prototype
 * pollution), so they are never exposed to application code.
 */
export const FORBIDDEN_QUERY_KEYS: ReadonlySet<string> = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  'prototype',
]);

const ENCODED_DOT = /\/%2e/i;
const ABSOLUTE_FORM = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Lazy, memoized parser for a request target such as `req.url` (`/a/b?x=1`).
 *
 * Nothing but `\` → `/` conversion happens in the constructor: each getter computes only
 * the boundaries it needs the first time it is called and caches the result.
 *
 * - Every `\` is converted to `/` before parsing (as browsers and Bun do).
 * - Absolute-form targets (`http://host/a?x=1`) are reduced to their path and query.
 * - `.` and `..` segments (also `%2e` forms) are resolved and never go above `/`.
 * - No other normalization is done: the path is not percent-decoded or re-encoded.
 * - An empty path becomes `/`.
 */
export class UrlPathParser {
  readonly #url: string;

  // Boundary indexes (-1 = not computed yet).
  #pathStart = -1; // 0, or start of the path in absolute-form
  #queryStart = -1; // index of '?', or #hashStart when absent
  #hashStart = -1; // index of '#', or url.length when absent

  // Memoized parts.
  #pathname?: string;
  #search?: string;
  #query?: Record<string, string | string[]>;
  #hash?: string;

  /** @param url request target: path with optional query; `undefined`/empty means `/` */
  constructor(url: string | undefined) {
    const u = url ?? '';
    this.#url = u.indexOf('\\') === -1 ? u : u.replace(/\\/g, '/');
  }

  #getHashStart(): number {
    if (this.#hashStart < 0) {
      const i = this.#url.indexOf('#');
      this.#hashStart = i < 0 ? this.#url.length : i;
    }
    return this.#hashStart;
  }

  #getQueryStart(): number {
    if (this.#queryStart < 0) {
      const hashStart = this.#getHashStart();
      const i = this.#url.indexOf('?');
      this.#queryStart = i < 0 || i > hashStart ? hashStart : i;
    }
    return this.#queryStart;
  }

  #getPathStart(): number {
    if (this.#pathStart < 0) {
      const url = this.#url;
      this.#pathStart = 0;
      if (url.charCodeAt(0) !== 47 /* '/' */ && ABSOLUTE_FORM.test(url)) {
        const end = this.#getQueryStart();
        const slash = url.indexOf('/', url.indexOf('://') + 3);
        this.#pathStart = slash < 0 || slash > end ? end : slash;
      }
    }
    return this.#pathStart;
  }

  /** Path, e.g. `/a/b`; `/` when empty. Dot segments are resolved. */
  pathname(): string {
    if (this.#pathname === undefined) {
      const path = this.#url.slice(this.#getPathStart(), this.#getQueryStart()) || '/';
      this.#pathname = path.charCodeAt(0) === 47 && hasDotSegment(path) ? removeDotSegments(path) : path;
    }
    return this.#pathname;
  }

  /** Query string including `?`, or `''` when empty. */
  search(): string {
    if (this.#search === undefined) {
      const s = this.#url.slice(this.#getQueryStart(), this.#getHashStart());
      this.#search = s.length > 1 ? s : '';
    }
    return this.#search;
  }

  /**
   * Decoded query params; repeated keys become arrays.
   * Keys in {@link FORBIDDEN_QUERY_KEYS} (e.g. `__proto__`, `constructor`, `toString`) are
   * dropped, after decoding, as a protection against prototype pollution.
   */
  query(): Record<string, string | string[]> {
    if (this.#query === undefined) {
      const query: Record<string, string | string[]> = {};
      const search = this.search();
      if (search) {
        for (const pair of search.slice(1).split('&')) {
          if (!pair) continue;
          const eq = pair.indexOf('=');
          const key = decodePart(eq < 0 ? pair : pair.slice(0, eq));
          if (FORBIDDEN_QUERY_KEYS.has(key)) continue;
          const value = eq < 0 ? '' : decodePart(pair.slice(eq + 1));
          const prev = query[key];
          if (prev === undefined) query[key] = value;
          else if (Array.isArray(prev)) prev.push(value);
          else query[key] = [prev, value];
        }
      }
      this.#query = query;
    }
    return this.#query;
  }

  /** Fragment including `#`, or `''` when empty. */
  hash(): string {
    if (this.#hash === undefined) {
      const h = this.#url.slice(this.#getHashStart());
      this.#hash = h.length > 1 ? h : '';
    }
    return this.#hash;
  }

  /** The original string, with `\` converted to `/`. */
  href(): string {
    return this.#url;
  }

  toString(): string {
    return this.#url;
  }
}

/** Cheap pre-check: `/.` or `/%2e` somewhere in the path (rare in practice). */
function hasDotSegment(path: string): boolean {
  if (path.indexOf('/.') !== -1) return true;
  return path.indexOf('%') !== -1 && ENCODED_DOT.test(path);
}

/** Resolves `.`/`..` segments (and their `%2e` forms) like the WHATWG URL parser. */
function removeDotSegments(path: string): string {
  const segments = path.split('/');
  const out: string[] = [];
  for (let i = 1; i < segments.length; i++) {
    const s = segments[i];
    const lower = s.length <= 6 ? s.toLowerCase() : s;
    const last = i === segments.length - 1;
    if (lower === '..' || lower === '.%2e' || lower === '%2e.' || lower === '%2e%2e') {
      out.pop();
      if (last) out.push('');
    } else if (lower === '.' || lower === '%2e') {
      if (last) out.push('');
    } else {
      out.push(s);
    }
  }
  return `/${out.join('/')}`;
}

function decodePart(s: string): string {
  if (s.indexOf('+') >= 0) s = s.replace(/\+/g, ' ');
  if (s.indexOf('%') < 0) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
