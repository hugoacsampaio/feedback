declare namespace Cloudflare {
  interface Env {
    /** The SQL from `migrations/`, injected by vitest.config.ts. Tests only. */
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
