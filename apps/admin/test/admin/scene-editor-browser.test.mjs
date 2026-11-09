import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { addDealer, createSeedProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';

// Scenens sida i en riktig webbläsare när någon annan hunnit spara: 409 behåller utkastet, Läs senaste jämför,
// ett krockande namn kräver ett val, scenkontrollens gamla resultat försvinner och nästa sparning bygger på den
// senaste versionen. Inga produkttjänster kontaktas; varje begäran besvaras här.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://admin-scene-editor.fixture.invalid';
const studio = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const base = addDealer(createSeedProject(), 'jakob', 'Jakob');
base.revision = 'r1';
base.lanes = [{ ...defaultPresentationLane('jakob'), id: 'scene-a', label: 'Scene A' }];
// Under tiden: någon annan döper om scenen och lägger till en annan scen.
const remote = { ...structuredClone(base), revision: 'r2',
  lanes: [{ ...base.lanes[0], label: 'Annat namn' }, { ...defaultPresentationLane('jakob'), id: 'scene-b', label: 'Scene B' }] };
const catalog = project => ({ schemaVersion: 1, source: 'registered', administration: { revisions: { project: project.revision },
  dealers: [{ id: 'jakob', name: 'Jakob', archived: false }], operators: [{ id: 'op', name: 'Bolaget' }],
  rooms: [{ id: 'room', name: 'Blackjack 1', operatorId: 'op', compositionId: 'scene-a', state: 'live' }] } });

const fixtureBundle = () => build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {SceneEditor} from './components/admin/scene-editor';
createRoot(document.getElementById('root')).render(<SceneEditor sceneId="scene-a" name="Scene A" badge={{label:'Följer standarden',tone:'ok'}} gaps={null} tables={[]}/>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/admin-app"', 'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"0"' },
  alias: { react: resolve(studio, 'node_modules/react'), 'react-dom': resolve(studio, 'node_modules/react-dom') },
  plugins: [{ name: 'fixture-boundaries', setup(builder) {
    builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'fixture-navigation' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-navigation' }, () => ({ contents: 'export const useRouter = () => ({ refresh() {}, push() {}, replace() {} });', loader: 'js' }));
    builder.onResolve({ filter: /^\/composition-runtime\// }, args => ({ path: args.path, external: true }));
    builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'fixture-css' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({ contents: 'export default {}' }));
  } }] }).then(result => result.outputFiles.find(file => file.path.endsWith('.js')).text);

test('scenens sida efter en annans sparning: utkastet behålls, valet krävs, kontrollen börjar om och sparningen bygger på senaste', { skip }, async () => {
  const script = await fixtureBundle();
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }), failures = [], puts = [];
    let current = base;
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (url.pathname === '/admin-app/api/project' && method === 'PUT') {
        const body = JSON.parse(request.postData() ?? '{}'); puts.push(body);
        if (body.expectedRevision !== current.revision) { current = remote; return route.fulfill({ status: 409, json: { error: 'studio_revision_conflict' } }); }
        current = { ...body.project, revision: `r${Number(current.revision.slice(1)) + 1}` };
        return route.fulfill({ json: { project: current } });
      }
      if (url.pathname === '/admin-app/api/scene-log/scene-a') return route.fulfill({ json: { entries: [] } });
      if (method !== 'GET') { failures.push(Error(`unexpected ${method} ${url.pathname}`)); return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } }); }
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="sv"><head><meta charset="utf-8"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.pathname === '/admin/_data/catalog') return route.fulfill({ json: catalog(current) });
      if (url.pathname === '/admin-app/api/project') return route.fulfill({ json: { project: current } });
      if (url.pathname === '/admin-app/api/videos') return route.fulfill({ json: { videos: [], uploadMode: 'isolated' } });
      return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + '/admin/scenes/scene-a');
    await page.locator('#scene-name').waitFor();
    const bar = page.locator('.scene-editor-savebar');
    assert.equal(await bar.count(), 0, 'utan ändringar finns ingen sparrad');

    // Någon annan sparar efter att sidan lästes; min kontroll gäller den version jag ser.
    current = remote;
    await page.getByRole('button', { name: 'Kontrollera', exact: true }).click();
    const checklist = page.getByRole('list', { name: 'Checklista' }).or(page.getByText('Inga fynd.'));
    await checklist.first().waitFor();

    await page.locator('#scene-name').fill('Mitt namn');
    await bar.getByRole('button', { name: 'Spara utkast' }).click();
    await bar.getByRole('button', { name: 'Läs senaste och behåll utkast' }).click();
    await page.getByText('Välj hur ändringarna ska kombineras').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Använd valen i utkastet' }).isDisabled(), true, 'ett krockande namn kräver ett val');
    await page.getByLabel('Behåll mitt utkast: Mitt namn').check();
    await page.getByRole('button', { name: 'Använd valen i utkastet' }).click();

    await page.getByText('Scenen kontrolleras när du sparar', { exact: false }).waitFor();
    assert.equal(await checklist.count(), 0, 'kontrollens gamla resultat gäller inte den nya versionen');
    assert.equal(await page.locator('#scene-name').inputValue(), 'Mitt namn');

    await bar.getByRole('button', { name: 'Spara utkast' }).click();
    await page.getByText('Utkastet är sparat', { exact: false }).waitFor();
    assert.equal(puts.length, 2);
    assert.equal(puts[1].expectedRevision, 'r2', 'sparningen bygger på den senaste versionen');
    assert.deepEqual(puts[1].project.lanes.map(lane => [lane.id, lane.label]), [['scene-a', 'Mitt namn'], ['scene-b', 'Scene B']], 'den andras nya scen finns kvar');
    await context.close();
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
});
