import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { addDealer, createSeedProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { studioHistoryBootstrap } from '../../lib/studio-history.mjs';

// Dealerns sidor i nya Admin i en riktig webbläsare: verktygen monteras i portalens skal med Next-sidornas
// stilmallar. Inga produkttjänster kontaktas; varje begäran besvaras här. docs/plans/ADMIN-NY.md.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://admin-dealer-pages.fixture.invalid';
const studio = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const require = createRequire(join(studio, 'package.json'));
const postcss = require('postcss'), adminToolCss = require('./tools/admin-tool-css.cjs');

function fixtureProject() {
  const project = addDealer(createSeedProject(), 'jakob', 'Jakob');
  project.revision ??= 'revision-fixture';
  project.lanes = [{ ...defaultPresentationLane('jakob'), id: 'scene-a', label: 'Scene A' }];
  return project;
}
const project = fixtureProject();
const room = { id: 'north-a', name: 'Norr A', operatorId: 'north', game: 'blackjack', compositionId: 'scene-a', laneId: 'scene-a', state: 'live', published: true, playable: true, dealerIds: ['jakob'], dealers: [{ id: 'jakob', name: 'Jakob' }] };
const catalog = { schemaVersion: 1, source: 'registered', administration: { revisions: { project: project.revision }, dealers: [{ id: 'jakob', name: 'Jakob', archived: false }],
  operators: [{ id: 'north', name: 'Norr', slug: 'north', status: 'active', archivedAt: null, packageRevision: 3 }], rooms: [room] } };

let bundle, stylesheet;
const fixtureBundle = () => bundle ??= build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {PortalShell} from './components/portal/portal-shell';
import {DealerClipTool} from './components/admin/dealer-clip-tool';
import {DealerVoiceTool} from './components/admin/dealer-voice-tool';
const Tool=location.pathname.endsWith('/rost')?DealerVoiceTool:DealerClipTool;
createRoot(document.getElementById('root')).render(<PortalShell surface="admin" name="Scoutgaming" sub="Admin" navLabel="Admin" nav={[{id:'dealers',href:'/admin/ny/dealers',label:'Dealers',current:true},{id:'scenes',href:'/admin/ny/scenes',label:'Scener'}]}><Tool dealerId="jakob" name="Jakob"/></PortalShell>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/studio"', 'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"0"' },
  alias: { react: resolve(studio, 'node_modules/react'), 'react-dom': resolve(studio, 'node_modules/react-dom') },
  plugins: [{ name: 'fixture-boundaries', setup(builder) {
    builder.onResolve({ filter: /^\/composition-runtime\// }, args => ({ path: args.path, external: true }));
    builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'fixture-css' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({ contents: 'export default {}' }));
  } }] }).then(result => result.outputFiles.find(file => file.path.endsWith('.js')).text);

// Samma stilmallar som sidorna får i Next: rotlayouten, portalen och verktygsytan.
const fixtureStyles = () => stylesheet ??= (async () => {
  const next = (await build({ stdin: { contents: "@import './app/globals.css';@import './app/scout-theme.css';@import './components/portal/portal.css';@import './components/admin/admin-overview.css';", loader: 'css', resolveDir: studio },
    bundle: true, write: false, logLevel: 'silent', outfile: 'fixture.css' })).outputFiles[0].text;
  const from = join(studio, 'client/admin/app/globals.css');
  const tool = (await postcss([adminToolCss()]).process(await readFile(from, 'utf8'), { from })).css;
  const flow = await readFile(join(studio, 'node_modules/@xyflow/react/dist/style.css'), 'utf8');
  // next/font sätter de här variablerna på <html> på riktiga sidor.
  const fonts = ':root{--sg-next-body:fixture-sans;--sg-next-display:fixture-sans;--sg-next-mono:fixture-mono}';
  return [next, flow, tool, await readFile(join(studio, 'components/admin/tool-surface.css'), 'utf8'), fonts].join('\n');
})();

async function withPage(path, run, { writes = {}, viewport = { width: 1440, height: 900 } } = {}) {
  const [script, styles] = await Promise.all([fixtureBundle(), fixtureStyles()]);
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport }), failures = [], sent = [], documents = [];
    await context.addInitScript(studioHistoryBootstrap);
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (method !== 'GET') { sent.push({ path: url.pathname, body: request.postDataJSON?.() ?? null }); return route.fulfill(writes[url.pathname]?.() ?? { status: 503, json: { error: 'isolated_fixture' } }); }
      if (request.isNavigationRequest()) { documents.push(url.pathname + url.search); return route.fulfill({ contentType: 'text/html',
        body: url.pathname.startsWith('/admin/ny/dealers/jakob') ? '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' : '<!doctype html><title>Annan sida</title><h1>Annan sida</h1>' }); }
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: styles });
      if (url.pathname === '/admin/_data/catalog') return route.fulfill({ json: catalog });
      if (url.pathname === '/studio/api/project') return route.fulfill({ json: { project } });
      if (url.pathname === '/studio/api/videos') return route.fulfill({ json: { videos: [], uploadMode: 'isolated' } });
      return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + path);
    await run(page, { sent, documents });
    await context.close();
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
}

const clipMapReady = page => page.locator('.studio-save-actions').getByText('Projektutkast sparat', { exact: true }).waitFor();
const background = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor);

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) test(`Klipp at ${viewport.width} px shows the whole clip map in the shell, with Spara och publicera as a styled primary`, { skip }, () => withPage('/admin/ny/dealers/jakob', async page => {
  await clipMapReady(page);
  await page.getByRole('heading', { level: 1, name: /Jakob/ }).waitFor();
  const release = page.getByRole('button', { name: 'Spara och publicera' });
  await release.waitFor();
  assert.equal(await background(release), 'rgb(214, 255, 58)', 'Tailwind reaches the button inside the portal shell');
  assert.equal(await release.evaluate(node => getComputedStyle(node).paddingLeft), '16px', 'the portal reset no longer removes its padding');
  assert.equal(await page.getByRole('link', { name: 'Klipp', exact: true }).getAttribute('aria-current'), 'page');
  assert.ok((await page.locator('.studio-clip-workspace').boundingBox()).height > 300, 'the clip map has its height');
  assert.equal(await page.getByRole('link', { name: 'Röst och persona' }).getAttribute('href'), '/admin/ny/dealers/jakob/rost');
  if (viewport.width > 900) assert.equal(await page.locator('.side').evaluate(node => getComputedStyle(node).position), 'sticky', 'the shell keeps its own layout');
  for (const node of await page.locator('.studio-clip-workspace *').filter({ hasText: /\S/ }).all()) {
    const font = await node.evaluate(element => getComputedStyle(element).fontFamily);
    assert.match(font, /fixture-|monospace/, 'no text falls back to the browser default font');
  }
  const width = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: innerWidth }));
  assert.ok(width.page <= width.window, `the page does not scroll sideways (${width.page} > ${width.window})`);
}, { viewport }));

test('Lägg till klipp and Importera mapp stay on the page; only the query changes', { skip }, () => withPage('/admin/ny/dealers/jakob', async (page, { documents }) => {
  await clipMapReady(page);
  await page.getByRole('link', { name: 'Lägg till klipp' }).click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('panel') === 'intake');
  assert.equal(new URL(page.url()).pathname, '/admin/ny/dealers/jakob');
  await page.locator('aside#studio-clip-inspector').getByText('Importera mapp').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('tool') === 'import');
  assert.equal(new URL(page.url()).pathname, '/admin/ny/dealers/jakob');
  assert.deepEqual(documents, ['/admin/ny/dealers/jakob'], 'no new document was loaded');
}));

test('unsaved work on Klipp stops a link to another page until the person agrees, and asks only once', { skip }, () => withPage('/admin/ny/dealers/jakob?panel=intake', async (page, { documents }) => {
  await clipMapReady(page);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'klipp.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fixture') });
  await page.getByText('Osparat', { exact: false }).first().waitFor();
  const dialogs = [];
  let accept = false;
  page.on('dialog', dialog => { dialogs.push(dialog.type()); return accept ? dialog.accept() : dialog.dismiss(); });
  await page.getByLabel('Admin').getByRole('link', { name: 'Scener', exact: true }).click();
  assert.deepEqual(dialogs, ['confirm']);
  assert.equal(new URL(page.url()).pathname, '/admin/ny/dealers/jakob', 'a refusal stays on the page');
  accept = true;
  await page.getByLabel('Admin').getByRole('link', { name: 'Scener', exact: true }).click();
  await page.getByRole('heading', { name: 'Annan sida' }).waitFor();
  assert.deepEqual(dialogs, ['confirm', 'confirm'], 'the browser does not ask a second time');
  assert.equal(documents.at(-1), '/admin/ny/scenes');
}));

test('Röst och persona saves a voice through the same route and shows the paused tools without function', { skip }, () => {
  const saved = structuredClone(project);
  return withPage('/admin/ny/dealers/jakob/rost', async (page, { sent }) => {
    await page.getByRole('heading', { name: 'Persona' }).waitFor();
    await page.getByRole('button', { name: 'Spara och publicera' }).click();
    await page.getByText('Röst och persona är redan sparade.').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('link', { name: 'Röst och persona' }).getAttribute('aria-current'), 'page');
    const dialogs = [];
    page.on('dialog', dialog => { dialogs.push(dialog.type()); return dialog.dismiss(); });
    await page.getByRole('button', { name: 'Ändra personlighet' }).click();
    await page.locator('textarea').first().fill('Lugn och tydlig.');
    await page.getByRole('link', { name: 'Klipp', exact: true }).click();
    assert.deepEqual(dialogs, ['confirm'], 'an open persona stops a link to another page');
    assert.equal(new URL(page.url()).pathname, '/admin/ny/dealers/jakob/rost');
    await page.getByRole('button', { name: 'Avbryt' }).click();
    for (const name of ['Taldrift', 'Svarsbibliotek', 'Dialogtest']) {
      const row = page.locator('.row').filter({ hasText: name });
      assert.equal(await row.getByRole('link').count() + await row.getByRole('button').count(), 0, `${name} has no function`);
      assert.equal(await row.locator('a').count(), 0);
      assert.equal(await row.getByText('Pausat', { exact: true }).count(), 1);
      const color = await row.getByText('Pausat', { exact: true }).evaluate(node => getComputedStyle(node).color);
      const [red, green, blue] = color.match(/\d+/g).map(Number);
      assert.ok(red > green && red > blue, `${name}: Pausat is red (${color})`);
    }
    await page.locator('[data-field="voice-preset"]').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Spara rösten' }).click();
    await page.getByText('Rösten är sparad.').waitFor();
    assert.equal(sent.at(-1).path, '/studio/api/dealers/voice');
    assert.equal(sent.at(-1).body.dealerId, 'jakob');
    assert.equal(sent.at(-1).body.expectedRevision, project.revision);
    assert.equal(sent.at(-1).body.voice.provider, 'elevenlabs');
  }, { writes: { '/studio/api/dealers/voice': () => ({ json: { project: saved } }) } });
});
