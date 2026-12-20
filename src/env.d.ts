/**
 * Bindings that `wrangler types` cannot see.
 *
 * `FEEDBACK_TOKEN` is a secret, so it is not in `wrangler.jsonc` — and while
 * wrangler can infer secret types from `.dev.vars`, that file is gitignored and
 * a type that only exists on my laptop is not a type. It is declared here, in a
 * committed file, so the Worker and the tests agree about it in a fresh clone.
 *
 * Optional on purpose: a deployment where the secret was never set is a real
 * state, and the type says so rather than letting `verifyToken` be written as
 * though a token is always there. See `lib/auth.ts` for what happens then.
 */
interface Env {
  FEEDBACK_TOKEN?: string;
}

declare namespace Cloudflare {
  // `cloudflare:test` types its `env` from this one, not from the global above,
  // so both have to be told. The two are separate interfaces that happen to
  // describe the same object; `test/env.d.ts` extends this one the same way.
  interface Env {
    FEEDBACK_TOKEN?: string;
  }
}
