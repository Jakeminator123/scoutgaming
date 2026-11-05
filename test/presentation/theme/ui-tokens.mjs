import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { applyThemeMode, readThemeMode, themeModeBootstrap } from '../../../packages/ui/theme-mode.mjs';

// Measure real kit components after the production CSS cascade; token names and
// colour syntax are implementation details. Lobby and web surfaces are resolved from
// tokens.css and measured in both modes below. Keyboard focus is covered by the
// existing css-focus-ring and admin-chart-focus browser suites.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const admin = fileURLToPath(new URL('../../../apps/studio/client/admin/', import.meta.url));
const require = createRequire(new URL('../../../apps/studio/client/package.json', import.meta.url));

// Runs in the page: the contrast of every visible text node (and input value) against the surface it
// is drawn on, compositing translucent fills over their rendered ancestors.
function measureRenderedText(root) {
  // Canvas converts every supported CSS colour syntax to sRGB, including
  // alpha. Composite translucent surfaces over their rendered ancestors.
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = color => {
    context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (fg, bg) => {
    const alpha = fg[3] + bg[3] * (1 - fg[3]);
    return alpha ? [...fg.slice(0, 3).map((value, index) => (value * fg[3] + bg[index] * bg[3] * (1 - fg[3])) / alpha), alpha] : [0, 0, 0, 0];
  };
  const luminance = rgb => rgb.map(value => {
    const c = value / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  const measure = (element, text) => {
    let foreground = rgba(getComputedStyle(element).color), background = [0, 0, 0, 0];
    for (let node = element; node; node = node.parentElement) {
      const css = getComputedStyle(node), fill = rgba(css.backgroundColor);
      foreground = over(foreground, fill); background = over(background, fill);
      foreground[3] *= Number(css.opacity); background[3] *= Number(css.opacity);
    }
    foreground = over(foreground, [255, 255, 255, 1]).slice(0, 3);
    background = over(background, [255, 255, 255, 1]).slice(0, 3);
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return { text, ratio: (light + .05) / (dark + .05) };
  };
  const samples = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.textContent.trim() && node.parentElement.checkVisibility()) samples.push(measure(node.parentElement, node.textContent.trim()));
  }
  for (const input of root.querySelectorAll('input')) samples.push(measure(input, input.value));
  return samples;
}

test('rendered Admin text keeps WCAG AA contrast (4.5:1) on its actual surfaces in both themes', { skip: !browserModule }, async () => {
  const { build } = require('esbuild'), postcss = require('postcss'), tailwind = require('@tailwindcss/postcss');
  const globals = resolve(admin, 'app/globals.css');
  const css = (await postcss([tailwind({ base: admin })]).process(await readFile(globals, 'utf8'), { from: globals })).css;
  const { outputFiles } = await build({ stdin: { resolveDir: admin, loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client';
    import {Card,CardDescription,Button,Kbd,Badge} from './components/ui/kit';
    import {Field,Input} from './components/ui/form';
    import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from './components/ui/table';
    createRoot(document.getElementById('root')).render(<Card title="Material" aside="Senast sparat">
      <CardDescription>Välj material för ditt bord.</CardDescription>
      <Field label="Namn" hint="Visas i Admin" error="Ange ett unikt namn"><Input defaultValue="Bord ett"/></Field>
      <Kbd>Enter</Kbd>
      {['primary','secondary','ghost','danger','link'].map(variant=><Button key={variant} variant={variant}>{variant}</Button>)}
      {['live','warn','info','danger'].map(tone=><Badge key={tone} tone={tone}>{tone}</Badge>)}
      <Table label="Material"><TableHeader><TableRow><TableHead>Namn</TableHead></TableRow></TableHeader>
        <TableBody><TableRow data-state="selected"><TableCell>Valt material</TableCell></TableRow></TableBody></Table>
    </Card>);
  ` }, bundle: true, write: false, jsx: 'automatic', format: 'iife', platform: 'browser',
    alias: { react: resolve(admin, '../node_modules/react'), 'react-dom': resolve(admin, '../node_modules/react-dom') },
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent' });
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/theme.css') return route.fulfill({ contentType: 'text/css', body: css });
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><html class="' + url.searchParams.get('mode') + '"><head><link rel="stylesheet" href="/theme.css"></head><body class="preview-admin"><div id="root"></div><script src="/fixture.js"></script></body></html>' });
    });
    for (const mode of ['dark', 'light']) {
      await page.goto('https://text-contrast.fixture.invalid/?mode=' + mode);
      await page.getByRole('textbox', { name: 'Namn' }).waitFor();
      const samples = await page.locator('#root').evaluate(measureRenderedText);
      assert.ok(samples.length > 0, mode + ': rendered text was measured');
      for (const { text, ratio } of samples) assert.ok(ratio >= 4.5, `${mode}: ${text} is ${ratio.toFixed(2)}:1`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Lobby and the web read the same --sg-* tokens through their own names (shadcn's and --scout-*). Resolve
// each surface's names in both modes as the browser does on <html>, then check the pairs those names are
// drawn in: text 4.5:1 and marks (focus ring, lime edges) 3:1.
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const surfaces = { lobby: 'apps/studio/client/lobby/app/globals.css', web: 'apps/web/app/globals.css' };
function rootValues(css, selector) {
  const values = new Map();
  require('postcss').parse(css).walkRules(rule => {
    if (rule.parent?.type !== 'root' || !rule.selectors.includes(selector)) return;
    rule.each(node => { if (node.type === 'decl' && node.prop.startsWith('--')) values.set(node.prop, node.value); });
  });
  return values;
}
// `section` adds the values a top-level rule (a startsida mode such as [data-mode="live"]) sets on a
// descendant of <html>, on top of both modes' root values.
async function surfaceModes(file, section = null) {
  const tokens = await readFile(resolve(repoRoot, 'packages/ui/tokens.css'), 'utf8'), css = await readFile(resolve(repoRoot, file), 'utf8');
  const own = section ? rootValues(css, section) : new Map();
  const root = new Map([...rootValues(tokens, ':root'), ...rootValues(css, ':root')]);
  const dark = new Map([...root, ...own]);
  const light = new Map([...root, ...rootValues(tokens, ':root.light'), ...rootValues(css, ':root.light'), ...own]);
  const resolver = values => function value(name, seen = new Set()) {
    assert.ok(!seen.has(name), `${name} refers to itself`);
    const raw = values.get(name);
    assert.ok(raw !== undefined, `${file}: ${name} has no value`);
    return raw.replace(/var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)/g, (_, inner) => value(inner, new Set([...seen, name]))).trim();
  };
  return { dark: resolver(dark), light: resolver(light) };
}
const hexLuminance = hex => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(match, `${hex} is a solid #rrggbb colour`);
  return [0, 2, 4].map(index => parseInt(match[1].slice(index, index + 2), 16) / 255)
    .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, index) => sum + c * [.2126, .7152, .0722][index], 0);
};
const contrast = (a, b) => { const [light, dark] = [hexLuminance(a), hexLuminance(b)].sort((x, y) => y - x); return (light + .05) / (dark + .05); };
const textPairs = [['--foreground', '--background'], ['--foreground', '--card'], ['--card-foreground', '--card'], ['--popover-foreground', '--popover'],
  ['--secondary-foreground', '--secondary'], ['--muted-foreground', '--background'], ['--muted-foreground', '--card'], ['--muted-foreground', '--secondary'],
  ['--primary-foreground', '--primary'], ['--accent-foreground', '--accent'], ['--destructive', '--background'], ['--destructive', '--card'],
  ['--destructive-foreground', '--destructive'],
  // text-off is the page's text; text-lime and .eyebrow are lime text; text-ink sits on lime fills; media text on the ink toning.
  ['--scout-off', '--background'], ['--scout-off', '--card'], ['--scout-lime', '--background'], ['--scout-lime', '--card'],
  ['--scout-ink', '--sg-lime'], ['--sg-media-text', '--scout-ink']];
const markPairs = [['--ring', '--background'], ['--ring', '--card'], ['--scout-lime', '--background'], ['--scout-lime', '--card']];

test('lobby and web text keeps 4.5:1 and marks keep 3:1 on their token surfaces in both themes', async () => {
  for (const [surface, file] of Object.entries(surfaces)) {
    const modes = await surfaceModes(file);
    for (const [mode, value] of Object.entries(modes)) {
      for (const [text, ground] of textPairs) {
        const ratio = contrast(value(text), value(ground));
        assert.ok(ratio >= 4.5, `${surface} ${mode}: ${text} on ${ground} is ${ratio.toFixed(2)}:1`);
      }
      for (const [mark, ground] of markPairs) {
        const ratio = contrast(value(mark), value(ground));
        assert.ok(ratio >= 3, `${surface} ${mode}: ${mark} against ${ground} is ${ratio.toFixed(2)}:1`);
      }
    }
    // The page follows the saved mode: dark and light differ, and both come from tokens.css.
    assert.notEqual(modes.dark('--background'), modes.light('--background'), `${surface}: light mode changes the page`);
  }
});

// The web's startsida swaps its accent per section mode: --scout-accent is the fill and the text on the
// dark hero cards, --scout-accent-text the text and edges on the light page. The page is a gradient over
// --background, --card and --secondary, and text-ink sits on the fill and its hover (lime2).
test('the web startsida modes keep their accent text and fills readable in both themes', async () => {
  for (const section of ['casino', 'live', 'fantasy']) {
    const modes = await surfaceModes(surfaces.web, `[data-mode="${section}"]`);
    const pairs = { dark: [['--scout-accent', '--background'], ['--scout-accent', '--card'], ['--scout-accent', '--secondary']],
      light: [['--scout-accent-text', '--background'], ['--scout-accent-text', '--card'], ['--scout-accent-text', '--secondary']] };
    for (const [mode, value] of Object.entries(modes)) {
      for (const [text, ground] of [...pairs[mode], ['--scout-ink', '--scout-accent'], ['--scout-ink', '--scout-lime2']]) {
        const ratio = contrast(value(text), value(ground));
        assert.ok(ratio >= 4.5, `web ${section} ${mode}: ${text} on ${ground} is ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

test('rendered lobby text and marks keep their contrast in both themes, and photo labels stay light', { skip: !browserModule }, async () => {
  const postcss = require('postcss'), tailwind = require('@tailwindcss/postcss');
  const lobby = resolve(repoRoot, 'apps/studio/client/lobby'), globals = resolve(lobby, 'app/globals.css');
  // The same Tailwind input client/build.mjs compiles for the lobby.
  const source = (await readFile(globals, 'utf8')).replace("@import 'tailwindcss';", "@import 'tailwindcss' source(none);\n@source '../components';\n@source '../app';");
  const css = (await postcss([tailwind({ base: lobby })]).process(source, { from: globals })).css;
  // Lobby classes as the sections use them: page text, eyebrow, muted text, a lime button, a selected
  // card edge, a card, a dealer card's photo label with its ink toning, and a room card whose full-bleed
  // artwork carries the toning.
  const body = `<main class="min-h-screen bg-background"><div id="root" class="p-6">
    <p class="eyebrow">Steg 1</p><h2 class="display text-off">Vilket bolag spelar du hos?</h2>
    <p class="text-sm text-muted-foreground">Välj bolag först.</p>
    <a class="rounded-full bg-lime px-5 py-2.5 text-sm font-semibold text-ink">Fortsätt</a>
    <div class="rounded-lg border border-border bg-card p-4"><p class="text-foreground">Bord 1</p><p class="text-sm text-muted-foreground">Blackjack</p></div>
    <div id="selected" class="rounded-lg border border-lime p-4"></div>
    <div id="photo" class="relative overflow-hidden rounded-lg border border-border"><div class="relative overflow-hidden bg-ink" style="height:120px"></div>
      <span id="photo-label" class="absolute left-3 top-3 rounded-sm bg-ink/80 px-2 py-1 font-mono text-[10px] uppercase text-off">Dealer 01</span>
      <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/90 to-transparent px-4 pb-4 pt-12"><h3 id="photo-name" class="display text-2xl text-off">Elin</h3></div></div>
    <button id="room" class="relative h-40 w-full overflow-hidden rounded-lg border border-border bg-card"><div class="absolute inset-0 overflow-hidden bg-secondary"><div class="absolute inset-0 bg-gradient-to-t from-ink/90 via-transparent to-ink/15"></div></div>
      <div class="absolute inset-x-5 bottom-10"><h3 id="room-name" class="display text-2xl text-off">Salongen</h3></div></button>
  </div></main>`;
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/theme.css') return route.fulfill({ contentType: 'text/css', body: css });
      if (url.pathname === '/theme-mode.js') return route.fulfill({ contentType: 'text/javascript', body: themeModeBootstrap });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><script src="/theme-mode.js"></script><link rel="stylesheet" href="/theme.css"></head><body class="preview-lobby">' + body + '</body></html>' });
    });
    for (const mode of ['dark', 'light']) {
      // The saved choice, not the document's own class, decides the mode (packages/ui/theme-mode.mjs).
      await page.addInitScript(saved => { try { localStorage.setItem('sg-theme', saved); } catch {} }, mode);
      await page.goto('https://lobby-contrast.fixture.invalid/');
      assert.equal(await page.evaluate(() => document.documentElement.className), mode);
      const samples = await page.locator('#root').evaluate(measureRenderedText);
      assert.ok(samples.length >= 6, mode + ': rendered lobby text was measured');
      // Names on a gradient over a photo depend on the photo; only their colour is checked below.
      for (const { text, ratio } of samples.filter(sample => !['Elin', 'Salongen'].includes(sample.text))) assert.ok(ratio >= 4.5, `${mode}: ${text} is ${ratio.toFixed(2)}:1`);
      const edge = await page.evaluate(() => [getComputedStyle(document.getElementById('selected')).borderTopColor, getComputedStyle(document.body).backgroundColor]);
      const hex = color => '#' + color.match(/\d+/g).slice(0, 3).map(value => Number(value).toString(16).padStart(2, '0')).join('');
      assert.ok(contrast(hex(edge[0]), hex(edge[1])) >= 3, `${mode}: the selected edge ${edge[0]} on ${edge[1]}`);
      const photo = await page.evaluate(() => ['photo-label', 'photo-name', 'room-name'].map(id => getComputedStyle(document.getElementById(id)).color));
      assert.deepEqual(photo, Array(3).fill('rgb(242, 241, 237)'), `${mode}: text on a photo stays light`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

function fakeDocument(initial = []) {
  const classes = new Set(initial);
  return { documentElement: { classList: {
    add: (...names) => names.forEach(name => classes.add(name)),
    remove: (...names) => names.forEach(name => classes.delete(name)),
    contains: name => classes.has(name),
  } }, classes };
}

test('the start script sets exactly one mode class: light only when that choice is saved', () => {
  const cases = [['light', ['light']], ['dark', ['dark']], [null, ['dark']], ['system', ['dark']], [Error('blocked'), ['dark']]];
  for (const [saved, expected] of cases) {
    const document = fakeDocument(['dark', 'sg-font']);
    const localStorage = { getItem: key => { if (saved instanceof Error) throw saved; return key === 'sg-theme' ? saved : null; } };
    runInNewContext(themeModeBootstrap, { document, localStorage });
    assert.deepEqual([...document.classes].filter(name => name !== 'sg-font').sort(), expected, String(saved));
    assert.ok(document.classes.has('sg-font'), 'other classes on <html> stay');
  }
});

function fakeStorage(entries, { blockWrites = false } = {}) {
  const map = new Map(Object.entries(entries));
  const write = fn => (...args) => { if (blockWrites) throw Error('blocked'); fn(...args); };
  return { map, getItem: key => map.has(key) ? map.get(key) : null,
    setItem: write((key, value) => map.set(key, String(value))), removeItem: write(key => map.delete(key)) };
}

test('the start script moves the old portal choice to sg-theme once and removes the old key', () => {
  const cases = [
    // [stored before, mode, stored after]
    [{ 'sg-partner-theme': 'light' }, 'light', { 'sg-theme': 'light' }],
    [{ 'sg-partner-theme': 'dark' }, 'dark', {}],
    [{ 'sg-theme': 'dark', 'sg-partner-theme': 'light' }, 'dark', { 'sg-theme': 'dark' }],
    [{ 'sg-theme': 'light', 'sg-partner-theme': 'dark' }, 'light', { 'sg-theme': 'light' }],
    [{ 'sg-theme': 'light' }, 'light', { 'sg-theme': 'light' }],
  ];
  for (const [before, mode, after] of cases) {
    const document = fakeDocument(['dark']), localStorage = fakeStorage(before);
    runInNewContext(themeModeBootstrap, { document, localStorage });
    assert.deepEqual([...document.classes], [mode], JSON.stringify(before));
    assert.deepEqual(Object.fromEntries(localStorage.map), after, JSON.stringify(before));
  }
  const document = fakeDocument(['dark']);
  runInNewContext(themeModeBootstrap, { document, localStorage: fakeStorage({ 'sg-partner-theme': 'light' }, { blockWrites: true }) });
  assert.deepEqual([...document.classes], ['light'], 'a blocked write still shows the moved choice');
});

test('a change applies at once, is saved under sg-theme and survives blocked storage', () => {
  const document = fakeDocument(['dark']), saved = [];
  assert.equal(applyThemeMode('light', { document, storage: { setItem: (key, value) => saved.push([key, value]) } }), 'light');
  assert.equal(readThemeMode(document), 'light');
  assert.deepEqual(saved, [['sg-theme', 'light']]);
  assert.equal(applyThemeMode('sepia', { document, storage: { setItem() { throw Error('blocked'); } } }), 'dark');
  assert.equal(readThemeMode(document), 'dark');
  assert.deepEqual([...document.classes], ['dark']);
});
