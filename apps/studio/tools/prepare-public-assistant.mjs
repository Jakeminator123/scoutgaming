import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The Scoutguide bundle is served from public/assistant/ (the one .gitignore
// line for it); assistant-widget.js imports it relative to its own URL.
export const assistantBundleDirectory = 'assistant';
export const assistantBundleEntry = 'public-assistant.js';
const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));
const entryPoint = fileURLToPath(new URL('../browser/public-assistant.mjs', import.meta.url));

export async function preparePublicAssistant({ output = publicDirectory } = {}) {
  // Start from an empty folder so content-hashed chunks do not pile up. The two
  // root-level paths are the bundle's old location in older checkouts.
  for (const stale of [assistantBundleDirectory, assistantBundleEntry, 'did-chunks'])
    await rm(resolve(output, stale), { recursive: true, force: true });
  const outdir = resolve(output, assistantBundleDirectory);
  await build({entryPoints:[entryPoint], outdir, entryNames:'public-assistant', chunkNames:'did-chunks/[name]-[hash]', splitting:true,
   bundle:true, format:'esm', platform:'browser', target:'es2022', minify:true, legalComments:'eof'});
  return { outdir, entry: resolve(outdir, assistantBundleEntry) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await preparePublicAssistant();
