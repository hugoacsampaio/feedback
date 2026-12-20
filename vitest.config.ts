import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

/**
 * Tests run inside real workerd against a real (local) D1, with the real
 * migrations applied — see DECISIONS.md, 2026-08-20, for why that was worth a
 * dev dependency. `readD1Migrations` reads `migrations/` at config time and
 * hands the SQL to the test worker as a binding, so the schema under test is
 * the one that will be deployed rather than a copy that can drift.
 */
const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'));

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          // The real secret is set with `wrangler secret put` at deploy time and
          // exists nowhere in the repo. This is the fixture the auth tests
          // compare against, and its only job is to be a string the tests know.
          FEEDBACK_TOKEN: 'test-token',
        },
      },
    }),
  ],
  test: {
    setupFiles: ['./test/apply-migrations.ts'],
  },
});
