import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { packageRoot, surfaceBundleOptions } from './surface-bundle.mjs';
import { themeModeBootstrap } from '../../../packages/ui/theme-mode.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, '../design-preview-build');
// The client is part of Studio's npm package; TypeScript comes from apps/admin/node_modules.
const tsc = resolve(packageRoot('typescript'), 'bin/tsc');
// Admin är Next-sidor (app/admin) och typkontrolleras av Next; klientbygget har bara lobbyn kvar.
const check = spawnSync(process.execPath, [tsc, '--noEmit', '-p', 'lobby'],
  { cwd: root, stdio: 'inherit', windowsHide: true });
if (check.error || check.status !== 0) throw new Error('Typecheck failed for lobby.');
await mkdir(output, { recursive: true });
const commonCss = await readFile(resolve(root, 'runtime/preview.css'), 'utf8');
for (const surface of ['lobby', 'public-lobby']) {
  const publicLobby = surface === 'public-lobby';
  const source = resolve(root, 'lobby'), outdir = resolve(output, surface);
  const assetBase = publicLobby ? '/lobby' : '/admin';
  const assetSurface = 'lobby';
  await mkdir(outdir, { recursive: true });
  await build({ ...surfaceBundleOptions(surface), outfile: resolve(outdir, 'app.js') });
  // Samma Tailwind 4-väg för båda lobbybyggena, begränsad här till lobbyns mappar.
  const css = (await readFile(resolve(source, 'app/globals.css'), 'utf8')).replace("@import 'tailwindcss';", "@import 'tailwindcss' source(none);\n@source '../components';\n@source '../app';\n@source '../entry.tsx';");
  const result = await postcss([tailwind({ base: source })]).process(css, { from: resolve(source, 'app/globals.css') });
  await writeFile(resolve(outdir, 'theme.css'), result.css + '\n' + (publicLobby
    ? commonCss.replaceAll('/admin/_assets/fonts/', '/lobby/_assets/fonts/') : commonCss));
  // Lobbymedia comes from Neon/Blob; the build ships no media files of its own.
  const title = publicLobby ? 'Spellobby · Scoutgaming' : 'Spellobby · Arbetsversion · Scoutgaming';
  await writeFile(resolve(outdir, 'index.html'), `<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title><link rel="stylesheet" href="${assetBase}/_assets/${assetSurface}/theme.css"></head><body class="preview-${assetSurface} font-sans antialiased"><div id="root"></div><script src="${assetBase}/_assets/${assetSurface}/app.js" defer></script><script src="/admin-app/assistant-widget.js" defer></script></body></html>`);
}
// Ur client/admin byggs bara assistentens chattimport (/admin/_assets/admin/chat-import.js). Gamla Admins bunt
// (app.js, theme.css, index.html) byggs inte längre; en kvarliggande från ett äldre bygge tas bort.
await rm(resolve(output, 'admin'), { recursive: true, force: true });
await build({entryPoints:[resolve(root,'admin/lib/dealers/dealer-chat-import.mjs')],outfile:resolve(output,'admin/chat-import.js'),bundle:true,minify:true,format:'esm',platform:'browser',target:'es2022',
  define:{'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE':'"1"','process.env.NEXT_PUBLIC_LAB_BASE_PATH':'"/admin-app"'}});
// Lägesvalet (packages/ui/theme-mode.mjs) körs före stilmallen i båda lobbybyggena: samma sparade sg-theme
// som i Admin. CSP:n tillåter inga inline-skript, så startskriptet är en egen fil som varje
// dokument laddar direkt efter teckenkodningen.
for (const [surface, src] of [['lobby', '/admin/_assets/lobby/theme-mode.js'], ['public-lobby', '/lobby/_assets/lobby/theme-mode.js']]) {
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
console.log('Workspaces built: /admin/lobby and /lobby (registered catalogues) and the assistant chat import.');
