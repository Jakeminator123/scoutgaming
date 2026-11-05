import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The Admin/lobby client is part of Studio's npm package: its build tools are devDependencies in
// apps/studio/package.json, installed by Studio's own npm ci. This step installs nothing; it builds.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../client');
const studioModules = resolve(root, '../node_modules');
const BUILD_TOOLS = ['esbuild', 'postcss', '@tailwindcss/postcss', 'typescript/package.json'];
// Packages the bundle and its CSS load by name; checked by installed manifest, since some export no JS entry.
const BUNDLE_PACKAGES = ['react', 'react-dom', 'tailwindcss', 'tw-animate-css'];
// Vercel's build cache and CI restore or keep an old tree; there a real tree is removed. On a developer
// machine a real tree can be the target of other worktrees' junctions, so it is only reported there.
const BUILD_HOST = process.env.VERCEL === '1' || process.env.CI === 'true';

// The client used to have its own package and node_modules. A leftover tree would shadow
// apps/studio/node_modules for every client import. A link (also a dangling one) is always removed,
// never its target; a real tree only on a build host. A client package.json would own its tree.
export async function removeRetiredClientTree(client = root, { removeRealTree = BUILD_HOST } = {}) {
  const tree = resolve(client, 'node_modules');
  let entry;
  try { entry = lstatSync(tree); } catch { return false; }
  if (existsSync(resolve(client, 'package.json'))) return false;
  if (!entry.isSymbolicLink() && !removeRealTree) {
    console.warn(`A retired client dependency tree remains at ${tree}. The client now builds from Studio's npm package; `
      + 'delete that folder once no other worktree links to it.');
    return false;
  }
  await rm(tree, { recursive: true, force: true, maxRetries: 3 });
  console.log(`Removed the retired client dependency tree ${tree}; the client builds from Studio's npm package.`);
  return true;
}

/** Build tools and bundle packages the client build needs that are not installed in Studio's package. */
export function missingDesignPreviewTools() {
  const tools = BUILD_TOOLS.filter(specifier => {
    try { import.meta.resolve(specifier); return false; } catch { return true; }
  }).map(specifier => specifier.replace(/\/package\.json$/, ''));
  return [...tools, ...BUNDLE_PACKAGES.filter(name => !existsSync(resolve(studioModules, name, 'package.json')))];
}

export async function prepareDesignPreview() {
  const missing = missingDesignPreviewTools();
  if (missing.length) {
    throw new Error(`Design preview build tools are missing from apps/studio/node_modules: ${missing.join(', ')}. `
      + 'Run npm ci in apps/studio with devDependencies (NODE_ENV=production during install skips them).');
  }
  await removeRetiredClientTree();
  const built = spawnSync(process.execPath, [resolve(root, 'build.mjs')], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (built.error || built.status !== 0) throw new Error('Design preview build failed.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await prepareDesignPreview();
