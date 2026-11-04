import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(resolve(root, 'package.json'));
const { transformSync, build } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Load the real TS/TSX modules, preserving React's server-rendering semantics.
const modules = new Map();
function load(path) {
  const filename = [path, path + '.ts', path + '.tsx'].find(existsSync);
  if (!filename) throw Error('Missing fixture module: ' + path);
  if (modules.has(filename)) return modules.get(filename).exports;
  const module = { exports: {} };
  modules.set(filename, module);
  const source = transformSync(readFileSync(filename, 'utf8'), {
    sourcefile: filename, loader: filename.endsWith('.tsx') ? 'tsx' : 'ts', format: 'cjs', jsx: 'automatic', target: 'es2022',
  }).code;
  const localRequire = spec => spec.startsWith('@/') ? load(resolve(root, spec.slice(2)))
    : spec.startsWith('.') ? load(resolve(dirname(filename), spec)) : require(spec);
  vm.runInThisContext('(function(require,module,exports){' + source + '\n})', { filename })(localRequire, module, module.exports);
  return module.exports;
}

const { observeDecorativeMotion } = load(resolve(root, 'lib/decorative-motion.ts'));

function harness({ matches = true, touches = 0, hidden = false, observer = true } = {}) {
  const globals = Object.fromEntries(['window', 'document', 'navigator', 'IntersectionObserver'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const win = new EventTarget(), doc = new EventTarget(), media = new EventTarget();
  media.matches = matches; doc.hidden = hidden;
  win.matchMedia = () => media;
  let observed, callback, disconnected = false;
  class Observer {
    constructor(fn) { callback = fn; }
    observe(element) { observed = element; }
    disconnect() { disconnected = true; }
  }
  if (observer) win.IntersectionObserver = Observer;
  const nav = { maxTouchPoints: touches };
  for (const [key, value] of Object.entries({ window: win, document: doc, navigator: nav, IntersectionObserver: Observer })) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  const changes = [], element = {}, stop = observeDecorativeMotion(element, value => changes.push(value));
  return {
    changes, element, media, nav, doc, win, get observed() { return observed; }, get disconnected() { return disconnected; },
    visible(value) { callback?.([{ target: element, isIntersecting: value }]); },
    visibilityBatch(values) { callback?.(values.map(isIntersecting => ({ target: element, isIntersecting }))); },
    event(target, name) { target.dispatchEvent(new Event(name)); },
    stop,
    restore() { stop(); for (const [key, descriptor] of Object.entries(globals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    } },
  };
}

test('server-rendered landing exposes lobby actions without decorative playback', () => {
  const { default: Home } = load(resolve(root, 'app/page.tsx'));
  const html = renderToStaticMarkup(React.createElement(Home));
  assert.match(html, /<h1\b[^>]*>[\s\S]*?\S[\s\S]*?<\/h1>/);
  const entries = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
    .filter(([,attrs,body]) => /Välj bolag|Blackjack/.test(body) || /aria-label="Välj bolag/.test(attrs));
  assert.ok(entries.length > 0, 'a lobby action remains available before hydration');
  for (const [,attrs] of entries) assert.match(attrs, /href="\/lobby"/);
  assert.doesNotMatch(html, /href="\/play"/);
  assert.doesNotMatch(html, /<video\b|<canvas\b/);
  assert.match(html, /Hitta ditt spelbord/);
  assert.match(html, /Live blackjack/);
  // Only what exists: no roulette claim without a published roulette spelbord, and no "Ny" badge.
  assert.doesNotMatch(html, /roulette/i);
  assert.doesNotMatch(html, />Ny</);
  // Exactly one filled primary action on the page (R1): the hero's Välj bolag to the lobby; the nav's is an outline.
  const filled = [...html.matchAll(/<a\b([^>]*\bbg-lime\b[^>]*)>([\s\S]*?)<\/a>/g)];
  assert.equal(filled.length, 1);
  for (const [, attrs, body] of filled) { assert.match(attrs, /href="\/lobby"/); assert.match(body, /Välj bolag/); }
  const film = /<a\b([^>]*)>Se videon([\s\S]*?)<\/a>/.exec(html);
  assert.ok(film, 'the film stays a secondary link');
  assert.doesNotMatch(film[1], /\bbg-lime\b/);
  assert.match(film[1], /rel="noopener noreferrer"/);
  assert.match(film[2], /sr-only[^>]*> \(öppnas i en ny flik\)/);
  const scout = /<a\b([^>]*href="https:\/\/scoutgaminggroup\.com\/"[^>]*)>([\s\S]*?)<\/a>/.exec(html);
  assert.ok(scout, 'the Scout Gaming link remains');
  assert.doesNotMatch(scout[1], /\bbg-lime\b/);
  assert.match(scout[1], /rel="noopener noreferrer"/);
  assert.match(scout[2], /annan webbplats/);
  assert.doesNotMatch(html, /Sätt på ljudet|Spela videon igen/);
});

test('late hydration requires actual visibility before creating decorative playback', () => {
  const h = harness();
  try {
    assert.equal(h.observed, h.element);
    assert.deepEqual(h.changes, [false], 'SSR/initial mount has no decoder');
    h.event(h.win, 'pageshow'); h.event(h.win, 'resize'); h.visible(false);
    assert.deepEqual(h.changes, [false], 'restored scroll outside the decoration stays idle');
    h.visible(true);
    assert.deepEqual(h.changes, [false, true]);
    h.visible(false);
    assert.deepEqual(h.changes, [false, true, false], 'scrolling away tears down playback');
    h.visibilityBatch([true, false]);
    assert.deepEqual(h.changes, [false, true, false], 'a late entry cannot overwrite a newer exit');
    h.visibilityBatch([false, true]);
    assert.deepEqual(h.changes, [false, true, false, true], 'a newer entry can enable visible decoration');
  } finally { h.restore(); }
});

test('mobile, touch hybrids, reduced motion and missing visibility support never activate decoration', () => {
  for (const settings of [{ matches: false }, { touches: 5 }, { hidden: true }, { observer: false }]) {
    const h = harness(settings);
    try { h.visible(true); h.event(h.win, 'pageshow'); assert.deepEqual(h.changes, [false]); }
    finally { h.restore(); }
  }
});

test('desktop resize, motion preference and tab visibility release existing playback', () => {
  const h = harness();
  try {
    h.visible(true);
    h.media.matches = false; h.event(h.media, 'change');
    h.media.matches = true; h.event(h.media, 'change');
    h.doc.hidden = true; h.event(h.doc, 'visibilitychange');
    h.doc.hidden = false; h.event(h.doc, 'visibilitychange');
    assert.deepEqual(h.changes, [false, true, false, true, false, true]);
  } finally { h.restore(); }
});

test('history pagehide stops playback and pageshow rechecks current media before resuming', () => {
  const h = harness();
  try {
    h.visible(true); h.event(h.win, 'pagehide');
    h.media.matches = false; h.event(h.win, 'pageshow');
    assert.deepEqual(h.changes, [false, true, false]);
    h.media.matches = true; h.event(h.media, 'change');
    assert.deepEqual(h.changes, [false, true, false, true]);
    h.stop(); assert.equal(h.disconnected, true);
    h.media.matches = false; h.event(h.media, 'change'); h.event(h.win, 'pagehide'); h.visible(false);
    assert.deepEqual(h.changes, [false, true, false, true], 'unmount removes listeners');
  } finally { h.restore(); }
});


test('hydrated landing keeps casino navigation, fantasy playback and still mobile/reduced-motion modes', { skip: !process.env.CROUPIER_BROWSER_FIXTURE_MODULE }, async () => {
  const { outputFiles } = await build({ stdin: { resolveDir: root, loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client';import {useEffect} from 'react';import Home from './app/page';
    function Fixture(){useEffect(()=>{document.documentElement.dataset.fixtureReady='true'},[]);return <Home/>}
    createRoot(document.getElementById('root')).render(<Fixture/>);
  ` }, bundle: true, write: false, jsx: 'automatic', format: 'iife', platform: 'browser',
    alias: { '@': root }, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' }, logLevel: 'silent' });
  const { chromium } = await import(pathToFileURL(process.env.CROUPIER_BROWSER_FIXTURE_MODULE).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    for (const profile of [
      { viewport: { width: 1440, height: 1080 }, reducedMotion: 'no-preference', desktop: true },
      { viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference', hasTouch: true, desktop: false },
      { viewport: { width: 1440, height: 1080 }, reducedMotion: 'reduce', desktop: false },
    ]) {
      const { desktop, ...options } = profile;
      const page = await browser.newPage(options), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      // Exercise playback ownership and controls without fetching or decoding a marketing film.
      await page.addInitScript(() => {
        HTMLMediaElement.prototype.play = function () { this.dataset.playing = 'true'; return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function () { this.dataset.playing = 'false'; };
      });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
        if (url.pathname === '/lobby') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><h1>Välj spelbolag</h1>' });
        if (url.pathname !== '/') return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/fixture.js"></script>' });
      });
      if (desktop) await page.clock.install();
      await page.goto('https://landing.fixture.invalid/');
      await page.locator('html[data-fixture-ready="true"]').waitFor();
      await page.locator(`[data-landing-motion="${desktop ? 'desktop' : 'static'}"]`).waitFor();
      const casino = page.getByRole('link', { name: 'Välj bolag, spelrum och dealer', exact: true });
      assert.equal(await casino.getAttribute('href'), '/lobby');
      assert.match(await casino.innerText(), /Hitta ditt spelbord/);
      assert.equal(await page.getByRole('button', { name: 'Sätt på ljudet i videon' }).count(), 0);
      if (desktop) {
        await page.clock.fastForward(12001);
        const fantasy = page.getByRole('link', { name: 'Besök Scout Gaming Group', exact: true });
        await fantasy.waitFor();
        assert.equal(await fantasy.getAttribute('href'), 'https://scoutgaminggroup.com/');
        const film = page.locator('video[src="/videos/fantasy-card.mp4"]');
        assert.equal(await film.getAttribute('src'), '/videos/fantasy-card.mp4');
        assert.equal(await film.getAttribute('data-playing'), 'true');
        await page.getByRole('button', { name: 'Sätt på ljudet i videon' }).click();
        assert.equal(await film.evaluate(video => video.muted), false);
        await film.dispatchEvent('ended');
        await page.getByRole('button', { name: 'Spela videon igen' }).click();
        assert.equal(await film.getAttribute('data-playing'), 'true');
        await film.dispatchEvent('ended');
        await page.mouse.move(0, 0);
        await page.locator('h1').click(); // Release keyboard focus so the card may turn automatically.
        await page.clock.runFor(4100);
        await casino.waitFor();
        assert.equal(await film.getAttribute('data-playing'), 'false');
        assert.equal(await page.getByRole('button', { name: 'Stäng av ljudet i videon' }).count(), 0);
      } else {
        assert.equal(await page.locator('video, canvas').count(), 0);
      }
      await casino.click();
      await page.waitForURL('**/lobby');
      await page.getByRole('heading', { name: 'Välj spelbolag' }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Välj spelbolag' }).count(), 1);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
