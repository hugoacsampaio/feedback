/**
 * Builds the embed into a text module the Worker serves.
 *
 * The output is `.txt` because a `.txt` glob is in wrangler's default module
 * rules as a Text module — checked against the installed copy, not assumed —
 * so `src/routes/embed.ts` can import the bundle as a string with no `rules`
 * entry in `wrangler.jsonc`. The extension is load-bearing; renaming it to
 * `.js` would make the Worker try to import it as code.
 *
 * `metafile` is written next to the bundle for `check-embed.ts`, which asserts
 * every input came from `src/embed/`. That is a real dependency check rather
 * than grepping the minified output for a filename that minification removed.
 */

import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const outfile = path.join(root, 'dist', 'embed.min.js.txt');

await mkdir(path.join(root, 'dist'), { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'src', 'embed', 'embed.ts')],
  outfile,
  bundle: true,
  minify: true,
  // An IIFE, not an ES module: the tag in the brief has no `type="module"`, and
  // `document.currentScript` — which is how the embed finds its own origin — is
  // null in a module script.
  format: 'iife',
  target: 'es2022',
  legalComments: 'none',
  metafile: true,
  charset: 'utf8',
});

await writeFile(path.join(root, 'dist', 'embed.meta.json'), JSON.stringify(result.metafile));

const bytes = result.metafile.outputs[path.relative(root, outfile)]?.bytes ?? 0;
console.log(`embed: ${bytes} bytes -> dist/embed.min.js.txt`);
