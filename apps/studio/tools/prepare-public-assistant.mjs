import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const publicDir = new URL('../public/', import.meta.url);
// Everything esbuild writes lands in public/assistant/ (one .gitignore line).
// Older checkouts built public-assistant.js and did-chunks/ straight into public/;
// remove them so they do not show up as untracked files.
for (const stale of ['public-assistant.js', 'did-chunks/']) await rm(new URL(stale, publicDir), { recursive: true, force: true });
await build({entryPoints:[fileURLToPath(new URL('../browser/public-assistant.mjs',import.meta.url))],
 outdir:fileURLToPath(new URL('assistant', publicDir)),entryNames:'public-assistant',chunkNames:'did-chunks/[name]-[hash]',splitting:true,
 bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
