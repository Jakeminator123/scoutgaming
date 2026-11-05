import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The Admin/lobby client is part of Studio's npm package: its build tools are devDependencies in
// apps/studio/package.json, installed by Studio's own npm ci. This step installs nothing; it builds.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../client');
const BUILD_TOOLS = ['esbuild', 'postcss', '@tailwindcss/postcss', 'typescript/package.json'];

// The client used to have its own package and node_modules. A leftover tree (an older checkout, or
// Vercel's build cache, which restores it) would shadow apps/studio/node_modules for every client
// import, so it is removed. A client package.json would own its tree; that is never touched.
export async function removeRetiredClientTree(client = root) {
  const tree = resolve(client, 'node_modules');
  if (!existsSync(tree) || existsSync(resolve(client, 'package.json'))) return false;
  await rm(tree, { recursive: true, force: true, maxRetries: 3 });
  console.log(`Removed the retired client dependency tree ${tree}; the client builds from Studio's npm package.`);
  return true;
}

/** Build tools the client build imports that do not resolve from Studio's package. */
export function missingDesignPreviewTools() {
  return BUILD_TOOLS.filter(specifier => {
    try { import.meta.resolve(specifier); return false; } catch { return true; }
  }).map(specifier => specifier.replace(/\/package\.json$/, ''));
}

export async function prepareDesignPreview() {
  await removeRetiredClientTree();
  const missing = missingDesignPreviewTools();
  if (missing.length) {
    throw new Error(`Design preview build tools are missing from apps/studio/node_modules: ${missing.join(', ')}. `
      + 'Run npm ci in apps/studio with devDependencies (NODE_ENV=production during install skips them).');
  }
  const built = spawnSync(process.execPath, [resolve(root, 'build.mjs')], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (built.error || built.status !== 0) throw new Error('Design preview build failed.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await prepareDesignPreview();
