{{#if (eq cache_provider "file")}}
import path from 'path';

{{/if}}
export default {
  default: {
{{#if (eq cache_provider "memory")}}
    provider: 'memory',
    config: {
      maxSize: 1000,
      defaultTTL: 3600, // seconds
    },
{{else if (eq cache_provider "file")}}
    provider: 'file',
    config: {
      cacheDirectory: path.join(process.cwd(), 'storage', 'cache'),
    },
{{else if (eq cache_provider "redis")}}
    provider: 'redis',
    config: {
      url: process.env.REDIS_URL || 'redis://localhost:6379',
    },
{{else if (eq cache_provider "memcached")}}
    provider: 'memcached',
    config: {
      location: process.env.MEMCACHED_LOCATION || 'localhost:11211',
    },
{{else}}
    provider: 'disabled',
    config: {},
{{/if}}
  },
};

export const $test = {
  default: {
    provider: 'memory',
    config: {},
  },
};
