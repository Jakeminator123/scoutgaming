import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { addDealer, createSeedProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { studioHistoryBootstrap } from '../../lib/studio-history.mjs';

// Bordets plats i en riktig webbläsare: gamla Admins placeringsverktyg i nya Admins skal, med samma uppsättning
// som dealer-pages-browser.test.mjs. Inga produkttjänster kontaktas och inget sparas; varje begäran besvaras här.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://admin-scene-place.fixture.invalid';
const studio = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const require = createRequire(join(studio, 'package.json'));
const postcss = require('postcss'), adminToolCss = require('./tools/admin-tool-css.cjs');

const project = addDealer(createSeedProject(), 'jakob', 'Jakob');
project.revision ??= 'revision-fixture';
project.lanes = [{ ...defaultPresentationLane('jakob'), id: 'scene-a', label: 'Scene A' }];
const catalog = { schemaVersion: 1, source: 'registered', administration: { revisions: { project: project.revision }, dealers: [{ id: 'jakob', name: 'Jakob', archived: false }], operators: [], rooms: [] } };

const fixtureBundle = () => build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {PortalShell} from './components/portal/portal-shell';
import {ScenePlaceTool} from './components/admin/scene-place-tool';
createRoot(document.getElementById('root')).render(<PortalShell surface="admin" name="Scoutgaming" sub="Admin" navLabel="Admin" nav={[{id:'scenes',href:'/admin/scenes',label:'Scener',current:true}]}><ScenePlaceTool sceneId="scene-a" name="Scene A" standard/></PortalShell>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/admin-app"', 'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"0"' },
  alias: { react: resolve(studio, 'node_modules/react'), 'react-dom': resolve(studio, 'node_modules/react-dom') },
  plugins: [{ name: 'fixture-boundaries', setup(builder) {
    builder.onResolve({ filter: /^\/composition-runtime\// }, args => ({ path: args.path, external: true }));
    builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'fixture-css' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({ contents: 'export default {}' }));
  } }] }).then(result => result.outputFiles.find(file => file.path.endsWith('.js')).text);

const fixtureStyles = async () => {
  const next = (await build({ stdin: { contents: "@import './app/globals.css';@import './app/scout-theme.css';@import './components/portal/portal.css';", loader: 'css', resolveDir: studio },
    bundle: true, write: false, logLevel: 'silent', outfile: 'fixture.css' })).outputFiles[0].text;
  const from = join(studio, 'components/admin/tool-css/globals.css');
  const tool = (await postcss([adminToolCss()]).process(await readFile(from, 'utf8'), { from })).css;
  return [next, tool, await readFile(join(studio, 'components/admin/tool-surface.css'), 'utf8')].join('\n');
};

test('Bordets plats visar gamla Admins placeringsverktyg i skalet, utan fel och utan att något sparas', { skip }, async () => {
  const [script, styles] = await Promise.all([fixtureBundle(), fixtureStyles()]);
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), failures = [], sent = [];
    await context.addInitScript(studioHistoryBootstrap);
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (method !== 'GET') { sent.push(url.pathname); return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } }); }
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: styles });
      if (url.pathname === '/admin/_data/catalog') return route.fulfill({ json: catalog });
      if (url.pathname === '/admin-app/api/project') return route.fulfill({ json: { project } });
      if (url.pathname === '/admin-app/api/videos') return route.fulfill({ json: { videos: [], uploadMode: 'isolated' } });
      return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + '/admin/scenes/scene-a/plats');
    await page.getByRole('heading', { level: 1, name: 'Bordets plats' }).waitFor();
    await page.getByText('Scenen följer standarden', { exact: false }).waitFor();
    const edit = page.locator('.admin-tool').getByRole('button', { name: /Redigera gemensam/ });
    await edit.waitFor();
    assert.equal(await page.getByRole('button', { name: 'Spara', exact: true }).isDisabled(), true);
    await edit.click();
    await page.locator('.admin-tool').getByRole('button', { name: 'Avsluta redigering' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Scene A' }).getAttribute('href'), '/admin/scenes/scene-a');
    await context.close();
    assert.deepEqual(sent, [], 'inget skickas utan Spara');
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
});
