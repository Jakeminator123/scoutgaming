import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { laneWithTableStandard, tableStandardFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { addDealer, createSeedProject, defaultPresentationLane, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { layerAssetPath } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { NORDIC_J3_MANIFEST, STANDARD_J3_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';
import { allowedModel } from '../../components/admin/company-allowed.mjs';
import { sliceOf } from '../../components/admin/company-allowed-flow.mjs';

// Får använda i en riktig webbläsare, i portalens skal med Next-sidornas stilmallar: korten nås med tangentbordet, en bock
// ändrar bordens märke, sidan säger före sparningen hur många öppna spelbord som får ändrade val, ett pausat spelbord stoppar
// med sina egna ord, Spara och publicera skickar listorna och raden om det som inte erbjuds syns, och knappen är avstängd när
// inget skulle ändras. Skärmbilderna (1440 × 900 och 390 × 844) sparas i .cache/far-anvanda/ (inte i Git) för den som ska se
// sidan. Inga produkttjänster kontaktas.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://admin-company-allowed.fixture.invalid';
const studio = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const repository = resolve(studio, '../..');
const shots = join(repository, '.cache', 'far-anvanda');
const require = createRequire(join(studio, 'package.json'));
const postcss = require('postcss'), adminToolCss = require('./tools/admin-tool-css.cjs');

const BORD_A = '22222222-2222-4222-8222-222222222222', NATT = '44444444-4444-4444-8444-444444444444', GRON = '66666666-6666-4666-8666-666666666666';
const ids = Array.from({ length: 6 }, (_, n) => `5555555${n}-5555-4555-8555-555555555555`);
const PORTRAIT = '11111111-1111-4111-8111-111111111111';
const sha = id => id.replaceAll('-', '').padEnd(64, 'a').slice(0, 64);
const asset = (id, role, label, extra = {}) => { const row = { schemaVersion: 1, id, role, label, sha256: sha(id), size: 1000, contentType: 'image/webp', width: 1920, height: 1080, ...extra };
  return { ...row, pathname: layerAssetPath(row) }; };
const BACKGROUNDS = [['Kasinohallen', 30], ['Takvåningen', 210], ['Skogen', 120], ['Vegas', 330], ['Palma-boden', 300], ['Loungen', 40]];

function fixture() {
  let value = createSeedProject();
  for (const [id, label] of [['orbit', 'Orbit'], ['nova', 'Nova'], ['empa', 'Empa'], ['blankurius', 'Blankurius'], ['kevin', 'Kevin']]) value = addDealer(value, id, label);
  value = validateProject({ ...value, lanes: [], layerAssets: [tableAssetFor(STANDARD_J3_MANIFEST, BORD_A, 'Bord A'), tableAssetFor(NORDIC_J3_MANIFEST, NATT, 'Natt'),
    asset(GRON, 'table', 'Gröna bordet', { width: 1774, height: 887 }), asset(PORTRAIT, 'portrait', 'Lobbybild'),
    ...BACKGROUNDS.map(([label], n) => asset(ids[n], 'background', label, label === 'Loungen' ? { width: 1280, height: 720 } : {}))] });
  const manifests = [STANDARD_J3_MANIFEST, NORDIC_J3_MANIFEST];
  const scene = (id, dealerId, tableId) => {
    const lane = defaultPresentationLane(dealerId); lane.id = id; lane.label = id;
    lane.layers.background = { ...lane.layers.background, enabled: true, mode: 'image', default: ids[0], allowed: [ids[0]] };
    value = { ...value, lanes: [...value.lanes, lane] };
    const next = laneWithTableStandard({ project: value, compositionId: id, dealerId, standard: { ...tableStandardFor({ dealerId, project: value, manifests }), tableId }, mode: 'reset', tableId });
    value = { ...value, lanes: value.lanes.map(row => row.id === id ? next.lane : row) };
  };
  scene('orbit-scen', 'orbit', BORD_A); scene('orbit-natt', 'orbit', NATT); scene('empa-scen', 'empa', BORD_A); scene('blankurius-scen', 'blankurius', BORD_A); scene('nova-scen', 'nova', BORD_A);
  value.lanes.find(lane => lane.id === 'nova-scen').composition.desktop.table.y += .01;
  const project = validateProject(value);
  project.dealers.find(row => row.id === 'orbit').lobby = { still: PORTRAIT };
  return project;
}
const project = fixture();
const view = (revision, extra = {}) => ({ allow: { dealer: true, tableAsset: false, background: false, language: false, limit: false, pause: true }, adjustable: { dealer: true, tableAsset: false, background: false },
  limitPresets: ['casual', 'prive'], languages: ['en', 'sv'], options: { limitPresets: ['casual', 'prive', 'high'], languages: ['en', 'sv'] },
  current: { dealers: ['orbit', 'empa', 'blankurius'], backgrounds: ids.slice(0, 4), tables: [BORD_A] }, source: { dealers: 'derived', backgrounds: 'derived', tables: 'derived', limitPresets: 'explicit' }, ...extra, revision });
// Katalogens frysta dealers per publicerad scen (design-preview-catalog.mjs packageLaneDealers): här projektets, inget är opublicerat.
const frozenOf = lanes => Object.fromEntries(lanes.map(id => project.lanes.find(lane => lane.id === id)).filter(Boolean)
  .map(lane => [lane.id, [...new Set([lane.layers.dealer.default, ...lane.layers.dealer.allowed])]]));
// Norr A är öppet och Norr B pausat (båda vid Orbits scen) tills fixturens server öppnar Norr B.
const catalog =(revision = 71, assignment = view(revision), paused = true) => ({ schemaVersion: 1, source: 'registered', administration: { revisions: { project: project.revision, administration: 'a1' },
  operators: [{ id: 'jakobsspel', slug: 'jakobsspel', name: 'Jakobsspel', status: 'active', archivedAt: null, packageRevision: revision, packageLanes: ['orbit-scen', 'empa-scen', 'blankurius-scen'],
    packageLaneDealers: frozenOf(['orbit-scen', 'empa-scen', 'blankurius-scen']), assignment }],
  dealers: project.dealers.filter(row => row.id !== 'astrid').map(row => ({ id: row.id, name: row.label, archived: false })),
  compositions: project.lanes.map(lane => ({ id: lane.id, name: lane.label, dealerIds: [...lane.layers.dealer.allowed], defaultDealerId: lane.layers.dealer.default })),
  rooms: [{ id: 'norr-a', name: 'Norr A', operatorId: 'jakobsspel', compositionId: 'orbit-scen', dealerId: 'orbit', game: 'blackjack', state: 'live', published: true },
    { id: 'norr-b', name: 'Norr B', operatorId: 'jakobsspel', compositionId: 'orbit-scen', dealerId: 'orbit', game: 'blackjack', state: paused ? 'pending' : 'live', published: true }] } });
const start = catalog();
const company = start.administration.operators[0];
const model = allowedModel({ administration: start.administration, project, company });
const slice = sliceOf(start.administration, 'jakobsspel');

let bundle, stylesheet;
const fixtureBundle = () => bundle ??= build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {PortalShell} from './components/portal/portal-shell';
import {Crumbs, Page} from './components/portal/ui';
import {CompanyAllowedForm} from './components/admin/company-allowed-form';
const model=${JSON.stringify(model)}, slice=${JSON.stringify(slice)};
createRoot(document.getElementById('root')).render(<PortalShell surface="admin" name="Scoutgaming" sub="Admin" navLabel="Admin"
  nav={[{id:'start',href:'/admin',label:'Översikt'},{id:'dealers',href:'/admin/dealers',label:'Dealers'},{id:'material',href:'/admin/material',label:'Material'},{id:'companies',href:'/admin/companies',label:'Bolag',current:true},{id:'accounts',href:'/admin/accounts',label:'Konton'},{id:'system',href:'/admin/system',label:'System'}]}>
  <Page eyebrow={<Crumbs items={[{label:'Bolag',href:'/admin/companies'},{label:'Jakobsspel',href:'/admin/companies/jakobsspel'},{label:'Får använda'}]} />} title="Får använda"
    intro="Bocka i det Jakobsspel får använda. Spelborden sätts ihop av de här delarna, och spelaren väljer bakgrund och bord bland dem.">
    <CompanyAllowedForm operatorId="jakobsspel" model={model} slice={slice} />
  </Page></PortalShell>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/admin-app"', 'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"0"' },
  alias: { react: resolve(studio, 'node_modules/react'), 'react-dom': resolve(studio, 'node_modules/react-dom') },
  plugins: [{ name: 'fixture-boundaries', setup(builder) {
    builder.onResolve({ filter: /^\/composition-runtime\// }, args => ({ path: args.path, external: true }));
    builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'fixture-css' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({ contents: 'export default {}' }));
  } }] }).then(result => result.outputFiles.find(file => file.path.endsWith('.js')).text);

// Samma stilmallar som sidan får i Next: rotlayouten, portalen, listkorten och bolagets sidor.
const fixtureStyles = () => stylesheet ??= (async () => {
  const next = (await build({ stdin: { contents: "@import './app/globals.css';@import './app/scout-theme.css';@import './components/portal/portal.css';@import './components/admin/admin-pages.css';@import './components/admin/admin-companies.css';", loader: 'css', resolveDir: studio },
    bundle: true, write: false, logLevel: 'silent', outfile: 'fixture.css' })).outputFiles[0].text;
  const from = join(studio, 'components/admin/tool-css/globals.css');
  const tool = (await postcss([adminToolCss()]).process(await readFile(from, 'utf8'), { from })).css;
  const fonts = ':root{--sg-next-body:fixture-sans;--sg-next-display:fixture-sans;--sg-next-mono:fixture-mono}';
  return [next, tool, fonts].join('\n');
})();
// Bilderna: en ton per material (en rad i biblioteket, inte en riktig fil) och webbens dealerbild som Orbits lobbybild.
// Två bilder per läge: det man ser när sidan öppnas, och hela sidan med fönstret lika högt som sidan (så att den klibbiga
// foten och sidomenyn står där de står i webbläsaren, inte mitt i en ihopsydd bild).
async function shoot(page, name) {
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`) });
  const viewport = page.viewportSize(), height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: viewport.width, height });
  await page.screenshot({ path: join(shots, `${name}-helsida.png`) });
  await page.setViewportSize(viewport);
}
const hue = id => BACKGROUNDS[ids.indexOf(id)]?.[1] ?? (id === NATT ? 250 : id === GRON ? 140 : 95);
const picture = id => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="hsl(${hue(id)} 45% 34%)"/><stop offset="1" stop-color="hsl(${hue(id)} 40% 12%)"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/>
  ${[BORD_A, NATT, GRON].includes(id) ? '<ellipse cx="160" cy="150" rx="150" ry="60" fill="hsl(' + hue(id) + ' 35% 22%)" stroke="#6b4a2a" stroke-width="10"/>' : ''}</svg>`;

async function withPage(viewport, run) {
  const [script, styles, portrait] = await Promise.all([fixtureBundle(), fixtureStyles(), readFile(join(repository, 'apps/web/public/images/hero-dealer.webp'))]);
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport }), failures = [], sent = [], previews = [];
    let current = start, paused = true;
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (method === 'POST' && url.pathname === '/admin-app/api/admin/operator-package') {
        const body = JSON.parse(request.postData() ?? '{}');
        // Förhandsvisningen: Natt vid Orbits scen ger Norr A och Norr B nya val; Norr B stoppar så länge det är pausat.
        if (body.action === 'preview-company-assignment') {
          previews.push(body);
          const natt = body.assignment.tables.includes(NATT);
          return route.fulfill({ json: { ok: true, operatorId: 'jakobsspel', packageRevision: body.expectedPackageRevision,
            rooms: natt ? [{ id: 'norr-a', name: 'Norr A' }, ...(paused ? [] : [{ id: 'norr-b', name: 'Norr B' }])] : [], paused: natt && paused ? [{ id: 'norr-b', name: 'Norr B' }] : [] } });
        }
        sent.push(body);
        // Första försöket nekas för Norr B; sedan öppnas Norr B (en ny publicering) och nästa försök går igenom.
        if (paused) {
          paused = false; current = catalog(body.expectedPackageRevision + 1, current.administration.operators[0].assignment, false);
          return route.fulfill({ status: 409, json: { error: 'studio_company_room_paused', code: 'studio_company_room_paused', roomId: 'norr-b' } });
        }
        const revision = body.expectedPackageRevision + 1, assignment = body.assignment;
        current = catalog(revision, view(revision, { limitPresets: assignment.limitPresets, languages: assignment.languages, allow: assignment.allow,
          lists: { dealers: assignment.dealers, backgrounds: assignment.backgrounds, tables: assignment.tables },
          current: { dealers: assignment.dealers, backgrounds: assignment.backgrounds, tables: assignment.tables }, source: { dealers: 'explicit', backgrounds: 'explicit', tables: 'explicit', limitPresets: 'explicit' } }), false);
        Object.assign(current.administration.operators[0], { packageLanes: body.lanes, packageLaneDealers: frozenOf(body.lanes) });
        return route.fulfill({ json: { ok: true, operatorId: 'jakobsspel', lanes: body.lanes, packageRevision: revision, package_revision: revision,
          assignment: { allow: assignment.allow, limitPresets: assignment.limitPresets, languages: assignment.languages, lists: { dealers: assignment.dealers, backgrounds: assignment.backgrounds, tables: assignment.tables } },
          notOffered: [{ role: 'table', id: NATT, laneId: 'nova-scen', dealerId: 'nova', reason: 'placement' }] } });
      }
      if (method !== 'GET') { failures.push(Error(`unexpected ${method} ${url.pathname}`)); return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } }); }
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: styles });
      if (url.pathname === '/admin/_data/catalog') return route.fulfill({ json: current });
      const image = url.pathname.match(/^\/admin-app\/api\/layer-assets\/([^/]+)\/preview$/)?.[1];
      if (image === PORTRAIT) return route.fulfill({ contentType: 'image/webp', body: portrait });
      if (image) return route.fulfill({ contentType: 'image/svg+xml', body: picture(decodeURIComponent(image)) });
      return route.fulfill({ status: 503, json: { error: 'isolated_fixture' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + '/admin/companies/jakobsspel/urval');
    await page.getByRole('heading', { level: 1, name: 'Får använda' }).waitFor();
    // Korten laddar sina bilder när de syns: rulla igenom sidan en gång så att skärmbilden har dem.
    for (const image of await page.locator('img').all()) await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.images].every(image => image.complete));
    await page.evaluate(() => scrollTo(0, 0));
    await run(page, { sent, previews });
    await context.close();
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
}

test('Får använda at 1440 × 900: a check by keyboard changes the tables\' mark, the page says what happens to the tables, a paused table stops, Spara och publicera sends the lists', { skip }, () => withPage({ width: 1440, height: 900 }, async (page, { sent, previews }) => {
  const save = page.getByRole('button', { name: 'Spara och publicera' });
  // Första gången: listorna följer scenerna, och knappen gör dem till bolagets egna utan att publicera någon scenändring.
  await page.getByText('Gör listorna till bolagets egna. Inga scenändringar publiceras.').waitFor();
  assert.equal(await save.isDisabled(), false);
  await shoot(page, 'far-anvanda-1440x900');
  const dealers = page.getByRole('list', { name: 'Dealers' }), tables = page.getByRole('list', { name: 'Bord' });
  assert.equal(await dealers.getByRole('listitem').count(), 5);
  assert.match(await page.getByText('3 av 5 valda').textContent(), /3 av 5 valda/);
  const orbit = page.getByRole('checkbox', { name: 'Orbit', exact: true });
  assert.deepEqual([await orbit.isChecked(), await orbit.isDisabled()], [true, true], 'the dealer at Norr A and Norr B stays checked');
  await page.getByText('Vid spelborden Norr A och Norr B').waitFor();
  await page.getByText('Liten bild').waitFor();
  const natt = tables.getByRole('listitem').filter({ hasText: 'Natt' });
  assert.equal(await natt.getByText('Passar alla dealers').count(), 1);
  // Tangentbordet: fokus till Novas ruta och mellanslag bockar i den.
  const nova = page.getByRole('checkbox', { name: 'Nova', exact: true });
  await nova.focus();
  await page.keyboard.press('Space');
  assert.equal(await nova.isChecked(), true);
  await natt.getByText('Passar 3 av 4 dealers').waitFor();
  await natt.getByRole('checkbox').check();
  assert.equal(await natt.getByRole('checkbox').isChecked(), true, 'the mark does not stop the check');
  assert.equal(await page.locator('.btn.primary').count(), 1, 'one primary button (R1)');
  await page.getByText('Inte publicerat än: lägger till dealern Nova och bordet Natt.').waitFor();
  // Före sparningen: hur många öppna spelbord som får ändrade val, och det pausade som stoppar.
  await page.getByText('Ändrar valen vid ett öppet spelbord. Det syns för spelarna efter pågående runda. Spelbordet Norr B är pausat och får ändrade val. Öppna det eller ta bort det innan du sparar.').waitFor();
  assert.deepEqual(previews.at(-1).lanes, ['orbit-scen', 'empa-scen', 'blankurius-scen', 'nova-scen'], 'the preview asks about the scenes the save would send');
  assert.equal(sent.length, 0, 'the preview publishes nothing');
  await shoot(page, 'far-anvanda-1440x900-fore-sparning');
  await save.click();
  await page.getByRole('alert').getByText('Spelbordet Norr B är pausat. Öppna det eller ta bort det, och spara sedan igen.').waitFor();
  assert.equal(await page.getByText(/Någon annan har sparat/).count(), 0, 'a paused table is not a conflict');
  assert.equal(await save.isDisabled(), false, 'the checks and the button stay');
  await page.getByRole('alert').scrollIntoViewIfNeeded();
  await shoot(page, 'far-anvanda-1440x900-pausat');
  // Norr B är öppnat igen (en ny publicering): nästa sparning läser in bolaget och går igenom.
  await save.click();
  await page.getByText('Bordet Natt passar inte dealern Nova och erbjuds inte vid Novas spelbord.').waitFor();
  await page.getByText('Sparat och publicerat. Publicering 73.').waitFor();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map(row => [row.action, row.expectedPackageRevision]), [['publish-company-assignment', 71], ['publish-company-assignment', 72]]);
  assert.deepEqual(sent[1].lanes, ['orbit-scen', 'empa-scen', 'blankurius-scen', 'nova-scen']);
  assert.deepEqual([sent[1].assignment.dealers, sent[1].assignment.tables], [['blankurius', 'empa', 'nova', 'orbit'], [BORD_A, NATT]]);
  assert.deepEqual(sent[1].assignment.backgrounds, ids.slice(0, 4).sort((a, b) => BACKGROUNDS[ids.indexOf(a)][0].localeCompare(BACKGROUNDS[ids.indexOf(b)][0], 'sv')));
  // Inget kvar att publicera: knappen är avstängd och ingenting sägs om spelborden.
  assert.equal(await save.isDisabled(), true, 'nothing left to publish');
  assert.equal(await page.getByText(/Ändrar valen vid/).count(), 0);
  await shoot(page, 'far-anvanda-1440x900-sparad');
}));

test('Får använda at 390 × 844 keeps every list on the page without sideways scrolling', { skip }, () => withPage({ width: 390, height: 844 }, async page => {
  const width = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: innerWidth }));
  assert.ok(width.page <= width.window, `the page does not scroll sideways (${width.page} > ${width.window})`);
  for (const name of ['Dealers', 'Bakgrunder', 'Bord']) assert.ok(await page.getByRole('list', { name }).isVisible(), name);
  const box = await page.getByRole('checkbox', { name: 'Nova', exact: true }).boundingBox();
  assert.ok(box && box.width >= 20, 'the checkbox is a touch target of its own');
  const columns = await page.getByRole('list', { name: 'Dealers' }).evaluate(list => getComputedStyle(list).gridTemplateColumns.split(' ').length);
  assert.ok(columns >= 3, `several dealers per row on a phone (${columns})`);
  await shoot(page, 'far-anvanda-390x844');
  // Texten före sparningen ryms i den klibbiga foten på en telefon.
  await page.getByRole('list', { name: 'Bord' }).getByRole('listitem').filter({ hasText: 'Natt' }).getByRole('checkbox').check();
  await page.getByText(/Ändrar valen vid ett öppet spelbord/).waitFor();
  const after = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: innerWidth }));
  assert.ok(after.page <= after.window, `the footer text does not make the page scroll sideways (${after.page} > ${after.window})`);
  await shoot(page, 'far-anvanda-390x844-fore-sparning');
}));
