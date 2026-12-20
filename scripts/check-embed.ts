/**
 * The budget and self-containment check for the embed bundle.
 *
 * This is the only automated check that looks at what the embed actually is.
 * It runs in `npm run check`, and **every failure exits 1** — a check that
 * prints a problem and exits 0 never fails CI. Each assertion below was broken
 * on purpose and watched to fail before it was trusted.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const bundlePath = path.join(root, 'dist', 'embed.min.js.txt');
const metaPath = path.join(root, 'dist', 'embed.meta.json');

/** The embed is injected into every app I build, and every kilobyte is a cost
 * somebody else's page pays. A budget nobody set is a budget that grows. */
const MAX_BYTES = 8192;

const problems: string[] = [];

function require_(condition: boolean, problem: string): void {
  if (!condition) problems.push(problem);
}

let bundle = '';
try {
  bundle = await readFile(bundlePath, 'utf8');
} catch {
  console.error('embed: dist/embed.min.js.txt is missing — run `npm run build:embed`');
  process.exit(1);
}

const bytes = Buffer.byteLength(bundle, 'utf8');

require_(bytes > 0, 'the bundle is empty');
require_(bytes <= MAX_BYTES, `the bundle is ${bytes} bytes, over the ${MAX_BYTES} byte budget`);

// The service origin has to come from `document.currentScript.src`. A literal
// URL here would mean the bundle only works from one deployment — and would put
// a deployment's hostname in the repo, which this repo keeps out of its code.
for (const scheme of ['http://', 'https://']) {
  require_(!bundle.includes(scheme), `the bundle contains an absolute ${scheme} URL`);
}

// The two paths it is allowed to know, asserted positively so that renaming one
// by accident is caught here rather than in somebody's browser.
//
// The delimiters are part of each needle on purpose. The first version of this
// looked for `/report`, which `/reports-oops` also contains — it survived the
// sabotage that renamed the route, which is the definition of a check that is
// decoration. A path is only asserted with the quote or backtick that ends it.
for (const route of ['/report`', '"/cdn-cgi/access/get-identity"']) {
  require_(bundle.includes(route), `the bundle no longer references ${route}`);
}

// Zero dependencies, proved from the build graph rather than by grepping
// minified output for names minification has already removed. An import from
// `src/lib/` fails here as well as at typecheck.
const meta = JSON.parse(await readFile(metaPath, 'utf8')) as {
  inputs: Record<string, unknown>;
};
for (const input of Object.keys(meta.inputs)) {
  require_(
    input.startsWith('src/embed/'),
    `the bundle pulled in ${input}, which is not part of the embed`,
  );
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`embed: ${problem}`);
  process.exit(1);
}

console.log(`embed: ${bytes} bytes, ${MAX_BYTES - bytes} to spare, no dependencies`);
