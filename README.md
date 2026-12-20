# Feedback

<!--
front-matter
slot: ENTRY
reader: someone deciding whether to use the service, or embedding it
cadence: when a route, a CLI or the embed tag changes
last-reviewed: 2026-12-20
-->

I built this to collect bug reports and suggestions from the small apps I make. It is one Cloudflare Worker with one
D1 database, and a button you add to a page with a single script tag:

```html
<script src="https://feedback.<your-subdomain>.workers.dev/embed.js" data-app="your-app" defer></script>
```

The button opens a short form. Each report records which app it came from, so one deployment can serve every app you
have instead of one tracker per app. If the button cannot work (no app id, no `<dialog>` support, a second copy of the
tag on the page) it does not appear at all.

`data-app` is required and has to match an app you have registered. `data-build` is optional and is stored with the
report. The success text in the form ("It's with me now.") is written in the first person, so if you deploy your own copy,
edit it in [`src/embed/embed.ts`](src/embed/embed.ts). The tag needs to be a classic script loaded from the service's own origin, because the embed finds where to
send reports from its own `src`.

## How it is protected

Anyone can post a report, but only for a registered app and only from that app's registered origin, and each app and
address is rate limited. Reading reports needs a bearer token. The token lives as a Worker secret. At each request the Worker hashes it and the presented
token with SHA-256 and compares the digests in constant time. It refuses every read when no token is set.

The Origin check stops browsers on other sites from posting, but a non-browser client can set any Origin, which is why the
POST is also rate limited. When the host page sits behind Cloudflare Access, the embed reads the page's Access identity
endpoint and sends the signed-in email with the report. Without Access the report is anonymous.

## Deploying your own copy

You need a Cloudflare account, Node 26 or newer, and `npm ci` run once.

1. Create the database with `npx wrangler d1 create feedback`, then put the `database_id` it prints into
   `wrangler.jsonc`.
2. Apply the schema with `npx wrangler d1 migrations apply DB --remote`.
3. Set the read token with `npx wrangler secret put FEEDBACK_TOKEN`.
4. Run `npm run check`, then `npx wrangler deploy`. The Worker URL it prints is the one that goes in your script tag.
5. Register each app with `npm run register -- <id> <origin> --remote`.

The `workers.dev` address is public on purpose, because every host page loads the embed from it.

Reading and triaging reports, and the alert workflow, are described in [`docs/cli.md`](docs/cli.md).

## What it is made of

TypeScript, Cloudflare Workers and D1. There are no runtime dependencies, and the embed is hand-written and about 7 KB
minified. The gate is `npm run check` (types, lint, tests, an embed size and purity check, a dependency audit and a
check that nothing private is in the tree).

[`ARCHITECTURE.md`](ARCHITECTURE.md) is the map, [`DECISIONS.md`](DECISIONS.md) holds the reasons behind the code,
[`PROMPT.md`](PROMPT.md) is the original brief, and [`CLAUDE.md`](CLAUDE.md) holds the conventions I work to. The
code is under the MIT licence, see [`LICENSE`](LICENSE). To report a security problem, see
[`SECURITY.md`](SECURITY.md).
