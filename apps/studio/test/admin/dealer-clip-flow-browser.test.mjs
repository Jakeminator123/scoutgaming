import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// Dealerns klipp som spelets gång i en riktig webbläsare: ett tryck öppnar klippet till höger, och Spela alla går
// igenom klippen med texten över bilden. Inga produkttjänster kontaktas; varje begäran besvaras här.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://admin-clip-flow.fixture.invalid';
const studio = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const clip = name => ({ id: name, name: `${name}.mp4`, url: `/media/${name}.mp4`, image: false });
const step = (id, title, clips, extra = {}) => ({ id, title, text: `Om ${title}.`, color: '#ffb547', loop: false, side: false, clips, bound: clips.filter(row => row.clip).length, missing: clips.filter(row => !row.clip && row.required).length, ...extra });
const flow = [
  step('wait', 'Vila', [{ key: 'vila', label: 'Grundloop', when: 'Spelas hela tiden medan dealern väntar.', clip: clip('vila'), required: true }]),
  step('players', 'Dela till spelare', [{ key: 'plats-1', label: 'Plats 1', when: 'När ett kort delas till spelarplats 1.', clip: clip('plats-1'), required: true },
    { key: 'plats-2', label: 'Plats 2', when: 'När ett kort delas till spelarplats 2.', clip: null, required: true }], { loop: true }),
  step('stage', 'In och ut', [{ key: 'scene/enter', label: 'Dealer kommer in', when: 'Dealern kommer in och sätter sig.', clip: null, required: false }], { side: true }),
];

let bundle;
const fixtureBundle = () => bundle ??= build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {ClipFlowView} from './components/admin/dealer-clip-flow';
createRoot(document.getElementById('root')).render(<div className="partner-portal"><ClipFlowView flow={${JSON.stringify(flow)}} mapHref="/admin/ny/dealers/nora/karta"/></div>);`,
  resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outfile: resolve(studio, 'fixture.js'), platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' }, alias: { react: resolve(studio, 'node_modules/react'), 'react-dom': resolve(studio, 'node_modules/react-dom') },
  plugins: [{ name: 'fixture-css', setup(builder) {
    builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'fixture-css' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({ contents: 'export default {}' }));
  } }] }).then(result => result.outputFiles.find(file => file.path.endsWith('.js')).text);

async function withPage(run) {
  const script = await fixtureBundle();
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), failures = [], media = [];
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin || request.method() !== 'GET') { failures.push(Error(`unexpected ${request.method()} ${url.href}`)); return route.abort(); }
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="sv"><head><meta charset="utf-8"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      // Filmen själv finns inte här: provet gäller vilket klipp som begärs, vad som står över bilden och att en fil som inte går att läsa sägs.
      if (url.pathname.startsWith('/media/')) { media.push(url.pathname); return route.fulfill({ status: 404, body: '' }); }
      failures.push(Error('unexpected read ' + url.pathname)); return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + '/admin/ny/dealers/nora');
    await run(page, { media });
    await context.close();
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
}

test('a click on a clip opens it to the right with one sentence about when it is used, and the way to change it', { skip }, () => withPage(async (page, { media }) => {
  await page.getByRole('list', { name: 'Rundans gång' }).waitFor();
  assert.equal(await page.locator('video').count(), 0, 'no film is requested before a clip is chosen');
  await page.getByRole('button', { name: 'Plats 1', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Klipp: Plats 1' });
  await panel.getByText('När ett kort delas till spelarplats 1.').waitFor();
  await panel.getByRole('img', { name: 'Klippet kunde inte spelas' }).waitFor();
  assert.equal(await panel.getByRole('link', { name: 'Byt eller ändra' }).getAttribute('href'), '/admin/ny/dealers/nora/karta');
  assert.equal(await page.getByRole('button', { name: 'Plats 1', exact: true }).getAttribute('aria-pressed'), 'true');
  await panel.getByRole('button', { name: 'Nästa klipp' }).click();
  const missing = page.getByRole('complementary', { name: 'Klipp: Plats 2' });
  await missing.getByRole('img', { name: 'Klipp saknas' }).waitFor();
  assert.equal(await missing.getByRole('link', { name: 'Lägg till klipp' }).getAttribute('href'), '/admin/ny/dealers/nora/karta?flik=klipp&panel=intake');
  await missing.getByRole('button', { name: 'Stäng' }).click();
  assert.equal(await page.getByRole('complementary').count(), 0);
  assert.ok(media.includes('/media/plats-1.mp4'));
}));

test('Spela alla walks the clips in order, says a required clip is missing and moves on, and leaves optional gaps out', { skip }, () => withPage(async page => {
  await page.getByRole('button', { name: 'Spela alla klipp' }).click();
  const reel = page.getByRole('dialog', { name: 'Alla klipp' });
  // Pausat står svepet still, så att stegen kan prövas ett i taget.
  await reel.getByRole('button', { name: 'Paus', exact: true }).click();
  await reel.getByText('1 / 3', { exact: true }).waitFor();
  await reel.getByText('Grundloop', { exact: true }).waitFor();
  await reel.getByText('Spelas hela tiden medan dealern väntar.').waitFor();
  await page.keyboard.press('ArrowRight');
  await reel.getByText('2 / 3', { exact: true }).waitFor();
  await reel.getByText('Plats 1', { exact: true }).waitFor();
  await page.keyboard.press('ArrowRight');
  await reel.getByText('3 / 3', { exact: true }).waitFor();
  await reel.getByText('Klipp saknas. När ett kort delas till spelarplats 2.').waitFor();
  assert.equal(await reel.getByText('Dealer kommer in').count(), 0, 'an optional clip that is missing is not shown');
  // Sista klippet saknas: Spela låter det stå en kort stund, sedan är svepet slut och Spela börjar om från början.
  await reel.getByRole('button', { name: 'Spela', exact: true }).click();
  await reel.getByRole('button', { name: 'Paus', exact: true }).waitFor();
  await reel.getByRole('button', { name: 'Spela', exact: true }).waitFor();
  await reel.getByRole('button', { name: 'Spela', exact: true }).click();
  await reel.getByText('1 / 3', { exact: true }).waitFor();
  await reel.getByRole('button', { name: 'Paus', exact: true }).click();
  await reel.getByRole('button', { name: 'Dela till spelare: Plats 1' }).click();
  await reel.getByText('2 / 3', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await reel.waitFor({ state: 'detached' });
}));
