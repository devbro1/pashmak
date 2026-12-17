// Deterministic set of unique request targets (path + optional query, like `req.url`) used by URL parsing tests/benchmarks.

const URL_COUNT = 1200;
const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789-_';

// Deterministic PRNG so every run benchmarks the same URLs.
let seed = 0x9e3779b9;
function rand(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const word = (min: number, max: number) => {
  let s = '';
  for (let i = int(min, max); i > 0; i--) s += CHARS[int(0, CHARS.length - 1)];
  return s;
};

/** Pathname of 6..255 chars; anything over 10 chars has at least two segments. */
function makePath(): string {
  const target = rand() < 0.3 ? int(6, 40) : int(6, 255);
  if (target <= 10) return `/${word(target - 1, target - 1)}`;
  const segs: string[] = [];
  let len = 0;
  while (len < target) {
    const seg = word(1, Math.min(30, target - len - 1) || 1);
    segs.push(seg);
    len += seg.length + 1;
  }
  if (segs.length < 2) {
    const seg = segs[0];
    const cut = int(1, seg.length - 2);
    segs.splice(0, 1, seg.slice(0, cut), seg.slice(cut + 1));
  }
  return `/${segs.join('/')}`.slice(0, 255);
}

// Keys are prefixed with their index so they are unique within a URL.
const makeQuery = () => Array.from({ length: int(1, 6) }, (_, i) => `k${i}${word(0, 9)}=${word(0, 20)}`).join('&');

function generateUrls(count: number): string[] {
  const set = new Set<string>();
  while (set.size < count) {
    let url = makePath();
    // Half split: none / query.
    if (set.size % 2 === 1) url += `?${makeQuery()}`;
    set.add(url);
  }
  return [...set];
}

export const URLS = generateUrls(URL_COUNT);
