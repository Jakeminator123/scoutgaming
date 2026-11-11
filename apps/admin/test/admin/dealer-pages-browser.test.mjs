import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { addDealer, createSeedProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { SPEECH_SLOT_IDS, bindSpeechSlotStandard, speechSlotEventId } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { DEALER_VOICE_POOL } from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
import { studioHistoryBootstrap } from '../../lib/studio-history.mjs';

// Dealerns sidor i Admin i en riktig webbläsare: Klipp och Röst och persona monteras i portalens skal med Next-sidornas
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
import {DealerClipOverview} from './components/admin/dealer-clip-overview';
import {DealerVoiceTool} from './components/admin/dealer-voice-tool';
const Tool=location.pathname.endsWith('/rost')?DealerVoiceTool:DealerClipOverview;
createRoot(document.getElementById('root')).render(<PortalShell surface="admin" name="Scoutgaming" sub="Admin" navLabel="Admin" nav={[{id:'dealers',href:'/admin/dealers',label:'Dealers',current:true},{id:'scenes',href:'/admin/scenes',label:'Scener'}]}><Tool dealerId="jakob" name="Jakob"/></PortalShell>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/admin-app"', 'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"0"' },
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
  const from = join(studio, 'components/admin/tool-css/globals.css');
  const tool = (await postcss([adminToolCss()]).process(await readFile(from, 'utf8'), { from })).css;
  const flow = await readFile(join(studio, 'node_modules/@xyflow/react/dist/style.css'), 'utf8');
  // next/font sätter de här variablerna på <html> på riktiga sidor.
  const fonts = ':root{--sg-next-body:fixture-sans;--sg-next-display:fixture-sans;--sg-next-mono:fixture-mono}';
  return [next, flow, tool, await readFile(join(studio, 'components/admin/tool-surface.css'), 'utf8'), fonts].join('\n');
})();

async function withPage(path, run, { writes = {}, reads = {}, saved = project, videos = [], viewport = { width: 1440, height: 900 } } = {}) {
  const [script, styles] = await Promise.all([fixtureBundle(), fixtureStyles()]);
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport }), failures = [], sent = [], documents = [];
    await context.addInitScript(studioHistoryBootstrap);
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (method !== 'GET') { const body = request.postDataJSON?.() ?? null; sent.push({ path: url.pathname, body }); return route.fulfill(writes[url.pathname]?.(body) ?? { status: 503, json: { error: 'isolated_fixture' } }); }
      if (request.isNavigationRequest()) { documents.push(url.pathname + url.search); return route.fulfill({ contentType: 'text/html',
        body: url.pathname.startsWith('/admin/dealers/jakob') ? '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' : '<!doctype html><title>Annan sida</title><h1>Annan sida</h1>' }); }
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: styles });
      if (url.pathname === '/admin/_data/catalog') return route.fulfill({ json: catalog });
      if (url.pathname === '/admin-app/api/project') return route.fulfill({ json: { project: saved } });
      if (url.pathname === '/admin-app/api/videos') return route.fulfill({ json: { videos, uploadMode: 'isolated' } });
      if (reads[url.pathname]) return route.fulfill(reads[url.pathname]());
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

const background = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor);

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) test(`Klipp at ${viewport.width} px shows the clips in the shell, with Spara och publicera always in the header`, { skip }, () => withPage('/admin/dealers/jakob', async page => {
  await page.getByRole('list', { name: 'Rundans gång' }).waitFor();
  await page.getByRole('heading', { level: 1, name: /Jakob/ }).waitFor();
  const release = page.getByRole('button', { name: 'Spara och publicera' });
  await release.waitFor();
  // Spelbordets jämförelse svarar inte här, så knappen öppnar rutan som säger varför: den är aktiv och primär.
  await page.waitForFunction(() => !document.querySelector('[data-action="dealer-release"]')?.disabled);
  // The portal's buttons fade between states; the lime arrives once the comparison has answered.
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-action="dealer-release"]')).backgroundColor === 'rgb(214, 255, 58)');
  assert.equal(await background(release), 'rgb(214, 255, 58)', 'the primary button is lime in the portal shell');
  assert.equal(await page.getByRole('link', { name: 'Klipp', exact: true }).getAttribute('aria-current'), 'page');
  assert.equal(await page.getByRole('link', { name: 'Röst och persona' }).getAttribute('href'), '/admin/dealers/jakob/rost');
  assert.equal(await page.locator('a[href*="flik="], a[href*="/karta"]').count(), 0, 'nothing leads to the retired clip map');
  if (viewport.width > 900) assert.equal(await page.locator('.side').evaluate(node => getComputedStyle(node).position), 'sticky', 'the shell keeps its own layout');
  const width = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: innerWidth }));
  assert.ok(width.page <= width.window, `the page does not scroll sideways (${width.page} > ${width.window})`);
}, { viewport }));

test('a slot opens to the right with its takes, Ladda upp klipp and no link away from the page', { skip }, () => withPage('/admin/dealers/jakob', async (page, { documents }) => {
  await page.getByRole('list', { name: 'Rundans gång' }).waitFor();
  await page.getByRole('button', { name: 'Plats 1', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Klipp: Plats 1' });
  await panel.getByText('Inga klipp i facket än.').waitFor();
  const upload = panel.getByRole('button', { name: 'Ladda upp klipp' });
  assert.equal(await upload.isEnabled(), true);
  assert.equal(await panel.getByRole('link').count(), 0, 'the slot is changed here, not in another view');
  // Uppladdningen läser fackens katalog först; här svarar den inte, och felet sägs i rutan.
  await panel.locator('input[type=file]').setInputFiles({ name: 'jakob-box1.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fixture') });
  await panel.getByRole('alert').waitFor();
  assert.deepEqual(documents, ['/admin/dealers/jakob'], 'no new document was loaded');
}));

test('Röst och persona has one voice form, saves through the voices route and shows the paused tools without function', { skip }, () => {
  const saved = structuredClone(project);
  return withPage('/admin/dealers/jakob/rost', async (page, { sent }) => {
    await page.getByRole('heading', { name: 'Persona' }).waitFor();
    assert.equal(await page.locator('form[aria-label="Rösten"]').count(), 1, 'one form for the voice');
    assert.equal(await page.getByText('Detaljer · röstinställningar').count(), 0, 'no second voice form');
    await page.getByRole('button', { name: 'Spara och publicera' }).click();
    await page.getByText('Allt är sparat.', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('link', { name: 'Röst och persona' }).getAttribute('aria-current'), 'page');
    const dialogs = [];
    page.on('dialog', dialog => { dialogs.push(dialog.type()); return dialog.dismiss(); });
    await page.getByRole('button', { name: 'Ändra personlighet' }).click();
    await page.locator('textarea').first().fill('Lugn och tydlig.');
    await page.getByRole('link', { name: 'Klipp', exact: true }).click();
    assert.deepEqual(dialogs, ['confirm'], 'an open persona stops a link to another page');
    assert.equal(new URL(page.url()).pathname, '/admin/dealers/jakob/rost');
    await page.getByRole('button', { name: 'Avbryt' }).click();
    // 10 Nov 2026: the three rows that only said Pausat (Taldrift, Svarsbibliotek, Dialogtest) are gone; Tal and Prova talet are the tools.
    assert.equal(await page.getByText('Pausat', { exact: true }).count(), 0);
    assert.equal(await page.locator('[data-field="provider"]').inputValue(), 'elevenlabs', 'ElevenLabs is the preset');
    await page.locator('[data-field="voice-id"]').fill('kort');
    await page.getByText('Röst-id för ElevenLabs är 20 bokstäver och siffror.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Spara rösten' }).isDisabled(), true);
    await page.locator('[data-field="voice-id"]').fill('AbCdEfGhIjKlMnOpQrSt');
    await page.getByRole('button', { name: 'Spara rösten' }).click();
    await page.getByText('Rösten är sparad.').waitFor();
    assert.equal(sent.at(-1).path, '/admin-app/api/dealers/voice');
    assert.equal(sent.at(-1).body.dealerId, 'jakob');
    assert.equal(sent.at(-1).body.expectedRevision, project.revision);
    assert.deepEqual(sent.at(-1).body.voice, { provider: 'elevenlabs', voiceId: 'AbCdEfGhIjKlMnOpQrSt', modelId: 'eleven_multilingual_v2', language: 'sv' });
  }, { writes: { '/admin-app/api/dealers/voice': () => ({ json: { project: saved } }) } });
});

// The card Tal: a dealer with a saved voice, moving speech and ten takes made with another voice.
function talFixture() {
  let saved = fixtureProject();
  const lines = SPEECH_SLOT_IDS.slice(0, 10), id = index => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  lines.forEach((situation, index) => { saved = bindSpeechSlotStandard(saved, { dealerId: 'jakob', eventId: speechSlotEventId(situation), situation, videoId: id(index) }); });
  const dealer = saved.dealers.find(row => row.id === 'jakob');
  dealer.speechProfile = { schemaVersion: 2, state: 'preparation', voice: { provider: 'elevenlabs', voiceId: DEALER_VOICE_POOL[0].voiceId, modelId: 'eleven_multilingual_v2' }, reference: null };
  dealer.movingSpeech = { schemaVersion: 1, record: { provider: 'vercel-blob', pathname: `croupier/media/dealers/jakob/runtime/moving-bank/11111111-1111-4111-8111-111111111111/${'a'.repeat(64)}.json`,
    sha256: 'a'.repeat(64), size: 2048, contentType: 'application/json' }, bankHash: 'b'.repeat(64), sourceSetSha256: 'c'.repeat(64), enabled: true, jobId: null, builtAtMs: Date.UTC(2026, 10, 9, 12) };
  const videos = lines.map((situation, index) => ({ id: id(index), available: true, sha256: 'd'.repeat(63) + index, classification: { dealerId: 'jakob', kind: 'speech', eventId: speechSlotEventId(situation), situation,
    notes: 'Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker) · röst elevenlabs ZyXwVuTsRqPoNmLkJiHg eleven_v3: "Välkommen."', recordedSpeech: { schemaVersion: 2, review: { status: 'approved' } } } }));
  return { saved, videos };
}

test('Tal shows the voice, the bank, moving speech on or off and the takes, and Bygg tal asks what to build before it starts', { skip }, () => {
  const { saved, videos } = talFixture(), jobs = { talbank: '11111111-1111-4111-8111-111111111111', repliker: '22222222-2222-4222-8222-222222222222' };
  const moving = lage => ({ json: { rorligt: { lage, hinder: '', laddas: false } } });
  return withPage('/admin/dealers/jakob/rost', async (page, { sent }) => {
    const card = page.locator('[data-card="tal"]');
    await card.getByRole('heading', { name: 'Tal', exact: true }).waitFor();
    assert.equal(await card.locator('[data-field="tal-voice"]').textContent(), DEALER_VOICE_POOL[0].label);
    assert.match(await card.locator('[data-field="tal-bank"]').textContent(), /^Byggd 9 nov\.? 2026$/);
    await card.locator('[data-field="tal-moving"][data-state="av"]').waitFor();
    assert.equal(await card.locator('[data-field="tal-moving"]').textContent(), 'AvSlå på');
    assert.equal(await card.locator('[data-field="tal-takes"]').textContent(), '10 repliker har en annan röst än dealerns');
    await card.getByRole('button', { name: 'Bygg tal' }).click();
    const dialog = page.getByRole('dialog', { name: 'Vad ska byggas?' });
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('radio', { name: /Rörligt tal och repliker/ }).isChecked(), true, 'the upper choice is preselected');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('value')), 'allt', 'focus starts on the preselected choice');
    await dialog.getByText('Kostar ungefär 10 kr.').waitFor();
    await dialog.getByRole('radio', { name: /Bara repliker/ }).check();
    await dialog.getByText('Kostar ungefär 4 kr.').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(sent, [], 'nothing starts without Bygg');
    await card.getByRole('button', { name: 'Bygg tal' }).click();
    await dialog.getByRole('button', { name: 'Bygg', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(sent.map(row => [row.path, row.body]), [['/admin-app/api/jobs/tal/jakob', { omfang: 'allt' }]]);
    // One line says the step under way: the talbank runs, the lines wait for it.
    await card.getByText('Bygger talbanken …').waitFor();
    await card.getByText('Steg 1 av 2', { exact: true }).waitFor();
    assert.equal(await card.getByRole('button', { name: 'Bygg tal' }).isDisabled(), true, 'one build at a time');
    // Slå på sends only the wish; the row shows the server's answer.
    await card.getByRole('button', { name: 'Slå på' }).click();
    await card.locator('[data-field="tal-moving"][data-state="pa"]').waitFor();
    assert.deepEqual(sent.at(-1), { path: '/admin-app/api/jobs/tal/jakob', body: { rorligt: 'pa' } });
    assert.equal(await card.locator('[data-field="tal-moving"]').textContent(), 'PåStäng av');
  }, { saved, videos,
    writes: { '/admin-app/api/jobs/tal/jakob': body => (body?.rorligt ? moving('pa')
      : { status: 202, json: { jobs: [{ id: jobs.talbank, kind: 'talbank' }, { id: jobs.repliker, kind: 'repliker' }] } }) },
    reads: { '/admin-app/api/jobs/tal/jakob': () => moving('av'), [`/admin-app/api/jobs/${jobs.talbank}`]: () => ({ json: { job: { id: jobs.talbank, kind: 'talbank', status: 'running' } } }),
      [`/admin-app/api/jobs/${jobs.repliker}`]: () => ({ json: { job: { id: jobs.repliker, kind: 'repliker', status: 'queued' } } }) } });
});

// A read of Rörligt tal that fails says so: never Av, and never "Läses …" for ever. Nothing is sent.
test('Tal says when moving speech could not be read', { skip }, () => {
  const { saved, videos } = talFixture();
  return withPage('/admin/dealers/jakob/rost', async (page, { sent }) => {
    const card = page.locator('[data-card="tal"]');
    await card.getByRole('heading', { name: 'Tal', exact: true }).waitFor();
    await card.locator('[data-field="tal-moving"][data-state="okant"]').waitFor();
    assert.equal(await card.locator('[data-field="tal-moving"]').textContent(), 'Läget gick inte att läsa');
    assert.deepEqual(sent, [], 'a failed read sends nothing');
  }, { saved, videos, reads: { '/admin-app/api/jobs/tal/jakob': () => ({ status: 503, json: { error: 'studio_native_unavailable' } }) } });
});
