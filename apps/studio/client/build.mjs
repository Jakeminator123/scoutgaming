import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { surfaceBundleOptions } from './surface-bundle.mjs';
import { themeModeBootstrap } from '../../../packages/ui/theme-mode.mjs';
import { copyLobbyPublicAssets } from './lobby-public-assets.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, '../design-preview-build');
// The client is part of Studio's npm package; TypeScript comes from apps/studio/node_modules.
const tsc = resolve(dirname(createRequire(resolve(root, '../package.json')).resolve('typescript/package.json')), 'bin/tsc');
for (const surface of ['admin', 'lobby']) {
  const check = spawnSync(process.execPath, [tsc, '--noEmit', '-p', surface],
    { cwd: root, stdio: 'inherit', windowsHide: true });
  if (check.error || check.status !== 0) throw new Error(`Typecheck failed for ${surface}.`);
}
await mkdir(output, { recursive: true });
const commonCss = await readFile(resolve(root, 'runtime/preview.css'), 'utf8');
for (const surface of ['admin', 'lobby', 'public-lobby']) {
  const publicLobby = surface === 'public-lobby';
  const source = resolve(root, publicLobby ? 'lobby' : surface), outdir = resolve(output, surface);
  const assetBase = publicLobby ? '/lobby' : '/admin';
  const assetSurface = publicLobby ? 'lobby' : surface;
  await mkdir(outdir, { recursive: true });
  await build({ ...surfaceBundleOptions(surface), outfile: resolve(outdir, 'app.js') });
  // Samma Tailwind 4-väg för båda ytorna. Admins globals.css anger sina egna källor; lobbyns
  // begränsas här till sina mappar.
  let css = await readFile(resolve(source, 'app/globals.css'), 'utf8');
  if (surface !== 'admin') css = css.replace("@import 'tailwindcss';", "@import 'tailwindcss' source(none);\n@source '../components';\n@source '../app';\n@source '../entry.tsx';");
  const result = await postcss([tailwind({ base: source })]).process(css, { from: resolve(source, 'app/globals.css') });
  await writeFile(resolve(outdir, 'theme.css'), result.css + '\n' + (publicLobby
    ? commonCss.replaceAll('/admin/_assets/fonts/', '/lobby/_assets/fonts/') : commonCss));
  // Registered lobby media comes from Neon/Blob. Mirror only the remaining
  // repository-backed portraits, removing stale media from earlier builds.
  if (surface !== 'admin') await copyLobbyPublicAssets(resolve(source, 'public'), outdir);
  else if (existsSync(resolve(source, 'public'))) await cp(resolve(source, 'public'), outdir, { recursive: true });
  const title = surface === 'admin' ? 'Scoutgaming Admin' : 'Spellobby · Arbetsversion · Scoutgaming';
  const extra = surface === 'admin' ? '<link rel="stylesheet" href="/admin/_assets/admin/app.css">' : '';
  await writeFile(resolve(outdir, 'index.html'), `<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title>${extra}<link rel="stylesheet" href="${assetBase}/_assets/${assetSurface}/theme.css"></head><body class="preview-${assetSurface} font-sans antialiased"><div id="root"></div><script src="${assetBase}/_assets/${assetSurface}/app.js" defer></script><script src="/studio/assistant-widget.js" defer></script></body></html>`);
}
await build({entryPoints:[resolve(root,'admin/lib/dealers/dealer-chat-import.mjs')],outfile:resolve(output,'admin/chat-import.js'),bundle:true,minify:true,format:'esm',platform:'browser',target:'es2022',
  define:{'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE':'"1"','process.env.NEXT_PUBLIC_LAB_BASE_PATH':'"/studio"'}});
// Lägesvalet (packages/ui/theme-mode.mjs) körs före stilmallen i Admin och i båda lobbybyggena: samma sparade
// sg-theme överallt. CSP:n tillåter inga inline-skript, så startskriptet är en egen fil som varje
// dokument laddar direkt efter teckenkodningen.
for (const [surface, src] of [['admin', '/admin/_assets/admin/theme-mode.js'], ['lobby', '/admin/_assets/lobby/theme-mode.js'], ['public-lobby', '/lobby/_assets/lobby/theme-mode.js']]) {
  await writeFile(resolve(output, surface, 'theme-mode.js'), themeModeBootstrap + '\n');
  const document = resolve(output, surface, 'index.html'), modeScript = `<script src="${src}"></script>`;
  const html = (await readFile(document, 'utf8')).replace('<meta charset="utf-8">', '$&' + modeScript);
  if (!html.includes(modeScript)) throw new Error(`The ${surface} document has no <meta charset="utf-8"> to place the mode script after.`);
  await writeFile(document, html);
}
await mkdir(resolve(output, 'fonts'), { recursive: true });
for (const [name, original] of Object.entries({ inter: 'inter-latin-wght-normal', space: 'space-grotesk-latin-wght-normal', mono: 'jetbrains-mono-latin-wght-normal' })) {
  await cp(resolve(root, '../app/fonts', original + '.woff2'), resolve(output, 'fonts', name + '.woff2'));
}
console.log('Workspaces built: /admin (Studio drafts and explicit dealer import), /admin/lobby and /lobby (registered catalogues).');
