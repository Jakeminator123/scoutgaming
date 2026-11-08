import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { addDealer, createSeedProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { layerAssetPath } from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';

// Material i nya Admin i en riktig webbläsare: Skapa med AI och Ersätt är gamla Admins dialoger i verktygsytan, i
// portalens skal med Next-sidornas stilmallar. Inga produkttjänster kontaktas och inget skapas: dialogerna öppnas och
// avbryts. Varje begäran besvaras här.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://admin-material.fixture.invalid';
const studio = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const require = createRequire(join(studio, 'package.json'));
const postcss = require('postcss'), adminToolCss = require('./tools/admin-tool-css.cjs');

const material = (id, label, sha) => { const row = { schemaVersion: 1, id, role: 'background', label, sha256: sha.repeat(64), size: 128, contentType: 'image/png', width: 1920, height: 1080 }; return { ...row, pathname: layerAssetPath(row) }; };
const HALL = '10000000-0000-4000-8000-000000000001', KVALL = '10000000-0000-4000-8000-000000000002';
const project = addDealer(createSeedProject(), 'jakob', 'Jakob');
project.revision ??= 'revision-fixture';
project.lanes = [{ ...defaultPresentationLane('jakob'), id: 'scene-a', label: 'Scen A' }];
project.layerAssets = [material(HALL, 'Hall', 'a'), material(KVALL, 'Kväll', 'b')];
const catalog = { schemaVersion: 1, source: 'registered', administration: { revisions: { project: project.revision }, dealers: [{ id: 'jakob', name: 'Jakob', archived: false }], operators: [], rooms: [] } };
const impact = { id: HALL, archived: false, token: 'c'.repeat(64), label: 'Hall', role: 'background', compositions: [{ id: 'scene-a', label: 'Scen A' }], rooms: [], operators: [], replacement: { id: KVALL, label: 'Kväll' } };

// next/navigation och next/dynamic finns bara i Next; här räknar router.refresh och dynamic laddar som React.lazy.
const NEXT = {
  'next/navigation': 'export const useRouter=()=>({refresh(){window.__refreshes=(window.__refreshes||0)+1;}});',
  'next/dynamic': "import React from 'react';export default function dynamic(load){const Lazy=React.lazy(()=>load().then(component=>({default:component})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Lazy,props));}",
};
let bundle, stylesheet;
const fixtureBundle = () => bundle ??= build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {PortalShell} from './components/portal/portal-shell';
import {MaterialUpload} from './components/admin/material-tools';
import {MaterialReplace} from './components/admin/material-replace-tool';
const role=location.search.includes('filter=bord')?'table':'background';
createRoot(document.getElementById('root')).render(<PortalShell surface="admin" name="Scoutgaming" sub="Admin" navLabel="Admin" nav={[{id:'material',href:'/admin/material',label:'Material',current:true}]}>
  <MaterialUpload role={role}/><div className="room-card-foot"><MaterialReplace id="${HALL}" name="Hall" role="background"/></div></PortalShell>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/admin-app"', 'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"0"' },
  alias: { react: resolve(studio, 'node_modules/react'), 'react-dom': resolve(studio, 'node_modules/react-dom') },
  plugins: [{ name: 'fixture-boundaries', setup(builder) {
    builder.onResolve({ filter: /^next\/(navigation|dynamic)$/ }, args => ({ path: args.path, namespace: 'fixture-next' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-next' }, args => ({ contents: NEXT[args.path], resolveDir: studio, loader: 'js' }));
    builder.onResolve({ filter: /^\/composition-runtime\// }, args => ({ path: args.path, external: true }));
    builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'fixture-css' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({ contents: 'export default {}' }));
  } }] }).then(result => result.outputFiles.find(file => file.path.endsWith('.js')).text);

// Samma stilmallar som sidan får i Next: rotlayouten, portalen, Admins sidor och verktygsytan.
const fixtureStyles = () => stylesheet ??= (async () => {
  const next = (await build({ stdin: { contents: "@import './app/globals.css';@import './app/scout-theme.css';@import './components/portal/portal.css';@import './components/admin/admin-pages.css';", loader: 'css', resolveDir: studio },
    bundle: true, write: false, logLevel: 'silent', outfile: 'fixture.css' })).outputFiles[0].text;
  const from = join(studio, 'components/admin/tool-css/globals.css');
  const tool = (await postcss([adminToolCss()]).process(await readFile(from, 'utf8'), { from })).css;
  const fonts = ':root{--sg-next-body:fixture-sans;--sg-next-display:fixture-sans;--sg-next-mono:fixture-mono}';
  const own = await Promise.all(['components/admin/tool-surface.css', 'components/admin/material-replace-tool.css'].map(file => readFile(join(studio, file), 'utf8')));
  return [next, tool, ...own, fonts].join('\n');
})();

async function withPage(path, run) {
  const [script, styles] = await Promise.all([fixtureBundle(), fixtureStyles()]);
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), failures = [], sent = [];
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (method !== 'GET') {
        sent.push({ path: url.pathname, body: request.postDataJSON?.() ?? null });
        return route.fulfill(url.pathname === '/admin-app/api/admin/material-replace-check' ? { json: { impact } } : { status: 503, json: { error: 'isolated_fixture' } });
      }
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: styles });
      if (url.pathname === '/admin/_data/catalog') return route.fulfill({ json: catalog });
      if (url.pathname === '/admin-app/api/project') return route.fulfill({ json: { project } });
      if (url.pathname === '/admin-app/api/videos') return route.fulfill({ json: { videos: [], uploadMode: 'isolated' } });
      if (url.pathname === '/admin-app/api/layer-assets/generate') return route.fulfill({ json: { enabled: true, configured: true, dailyLimit: 40, remaining: 12 } });
      return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + path);
    await run(page, { sent });
    await context.close();
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
}

const background = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor);

test('Skapa med AI opens the old dialog styled in the tool surface, with its cost line, and closes without a request', { skip }, () => withPage('/admin/material', async (page, { sent }) => {
  const open = page.getByRole('button', { name: 'Skapa med AI' });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent?.includes('Skapa med AI') && !button.disabled));
  assert.equal(await open.evaluate(node => Boolean(node.closest('.admin-tool'))), true);
  assert.notEqual(await background(open), 'rgba(0, 0, 0, 0)', 'Tailwind reaches the button inside the portal shell');
  await page.getByText('Dra hit en bild eller video').waitFor();
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Skapa bakgrund med AI' });
  await dialog.waitFor();
  await dialog.getByText('12 av 40 bilder kvar i dag på den här servern.').waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Skapa förslag' }).count(), 1);
  assert.notEqual(await background(dialog), 'rgba(0, 0, 0, 0)', 'the dialog has its own surface');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(sent, [], 'opening and closing sends nothing');
}));

test('Ersätt shows the choice, then the server-checked plan, and Avbryt replaces nothing', { skip }, () => withPage('/admin/material', async (page, { sent }) => {
  await page.getByRole('button', { name: 'Ersätt' }).click();
  const choice = page.getByRole('dialog', { name: 'Ersätt Hall' });
  await choice.getByText('Scener som använder filen får den nya i stället.', { exact: false }).waitFor();
  await choice.getByLabel('Ersättare').selectOption({ index: 1 });
  await choice.getByRole('button', { name: 'Visa vad som ändras' }).click();
  const plan = page.getByRole('dialog', { name: 'Ersätt Hall?' });
  await plan.getByText('Ersätts i 1 miljö: Scen A').waitFor();
  assert.deepEqual(sent, [{ path: '/admin-app/api/admin/material-replace-check', body: { id: HALL, expectedRevision: project.revision, replacementId: KVALL } }], 'only the check is sent');
  await plan.getByRole('button', { name: 'Avbryt' }).click();
  await plan.waitFor({ state: 'hidden' });
  assert.equal(sent.length, 1, 'Avbryt sends nothing');
  assert.equal(await page.locator('.material-replace h3').isVisible(), false, 'the library heading stays off the card');
}));

test('a table chooses Roulette before upload', { skip }, () => withPage('/admin/material?filter=bord', async page => {
  await page.getByText('Bordsgrafiken registreras för Blackjack', { exact: false }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Skapa med AI' }).count(), 0, 'tables have no AI here');
  await page.getByRole('button', { name: 'Roulette' }).click();
  await page.getByText('Bordsgrafiken registreras för Roulette', { exact: false }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Roulette' }).getAttribute('aria-pressed'), 'true');
}));
