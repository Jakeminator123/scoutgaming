import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkToolStylesheetRoutes } from '../../../../tools/check-admin-build.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// Gamla Admins verktyg i Next (docs/plans/ADMIN-NY.md): verktygsytans stilmall gäller bara inne i ytan,
// verktygen ser ut som i gamla Admin, och all annan CSS i Next-bygget är densamma som utan PostCSS-filen.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const studio = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../package.json', import.meta.url));
const postcss = require('postcss'), tailwind = require('@tailwindcss/postcss');
const adminToolCss = require('./tools/admin-tool-css.cjs');
const { getPostCssPlugins } = require('next/dist/build/webpack/config/blocks/css/plugins.js');
const browsers = require('next/dist/shared/lib/modern-browserslist-target');
const stylesheet = join(studio, 'components/admin/tool-css/globals.css');

const css = name => readFile(join(studio, name), 'utf8');
const toolCss = async () => (await postcss([adminToolCss()]).process(await readFile(stylesheet, 'utf8'), { from: stylesheet })).css;
const oldAdminCss = async () => (await postcss([tailwind({ base: join(studio, 'components') })]).process(await readFile(stylesheet, 'utf8'), { from: stylesheet })).css
  + await css('client/runtime/preview.css');
// Next-sidornas CSS utan verktygen: rotlayoutens två stilmallar och portalen, med @import upplösta.
const nextCss = async () => (await build({ stdin: { contents: "@import './app/globals.css';@import './app/scout-theme.css';@import './components/portal/portal.css';", loader: 'css', resolveDir: studio },
  bundle: true, write: false, logLevel: 'silent', outfile: 'fixture.css' })).outputFiles[0].text;

test('the tool stylesheet reaches nothing outside the tool surface except its own class names', async () => {
  const root = postcss.parse(await toolCss());
  let rules = 0;
  root.walkRules(rule => {
    if (/keyframes$/i.test(rule.parent?.name ?? '')) return;
    for (const selector of rule.selectors.map(item => item.trim())) {
      rules++;
      const variables = /^:root(?:\.[\w-]+)?$/.test(selector) && rule.nodes.every(node => node.type !== 'decl' || node.prop.startsWith('--') || node.prop === 'color-scheme');
      assert.ok(variables || /^(?:\.|:where\(\.)/.test(selector) || selector.startsWith(':where(.admin-tool)'), `${selector} reaches the whole document`);
    }
  });
  // Tailwinds förflygning och verktygens klasser ger ungefär 800 väljare sedan död CSS raderats ur admin.css.
  assert.ok(rules > 500, 'the stylesheet was compiled');
  root.walkDecls(decl => assert.doesNotMatch(decl.value, /^Preview(?:Inter|Display|Mono)$/, `${decl.prop} would replace the page's real fonts`));
});

test('Next compiles every other stylesheet exactly as it does without a PostCSS file', async t => {
  const empty = await mkdtemp(join(tmpdir(), 'tool-surface-defaults-'));
  t.after(() => rm(empty, { recursive: true, force: true }));
  const [defaults, configured] = await Promise.all([getPostCssPlugins(empty, browsers), getPostCssPlugins(studio.replace(/[\\/]$/, ''), browsers)]);
  for (const name of ['components/portal/portal.css', 'app/globals.css', 'app/scout-theme.css', 'client/lobby/app/globals.css']) {
    const source = await css(name), from = join(studio, name);
    assert.equal((await postcss(configured).process(source, { from })).css, (await postcss(defaults).process(source, { from })).css, name);
  }
});

test('the build check names a page outside Admin that loads the tool stylesheet', async t => {
  const dist = await mkdtemp(join(tmpdir(), 'tool-surface-routes-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  const write = async (name, text) => { await mkdir(dirname(join(dist, name)), { recursive: true }); await writeFile(join(dist, name), text); };
  const manifest = (route, files) => `globalThis.__RSC_MANIFEST=(globalThis.__RSC_MANIFEST||{});globalThis.__RSC_MANIFEST[${JSON.stringify(route)}]=${JSON.stringify({ entryCSSFiles: { layout: files.map(path => ({ path: `static/css/${path}` })) } })};`;
  await write('static/css/tool.css', ':where(.admin-tool) button{padding:0}');
  await write('static/css/base.css', 'button:where(:not(.admin-tool *)){color:red}');
  await write('server/app/admin/dealers/page_client-reference-manifest.js', manifest('/admin/dealers/[id]/page', ['base.css', 'tool.css']));
  await write('server/app/partner/page_client-reference-manifest.js', manifest('/partner/login/page', ['base.css']));
  assert.equal(checkToolStylesheetRoutes(dist).length, 1);
  await write('server/app/partner/page_client-reference-manifest.js', manifest('/partner/login/page', ['base.css', 'tool.css']));
  assert.throws(() => checkToolStylesheetRoutes(dist), /\/partner\/login\/page/);
});

const load = jsxRequire(new URL('../../components/portal/portal-shell.tsx', import.meta.url));
const { PortalShell, PortalUser } = load('./portal-shell.tsx'), { Page, Btn, Card, Badge, Note } = load('./ui.tsx');
const kit = jsxRequire(new URL('../../components/admin/kit/kit.tsx', import.meta.url))('./kit.tsx');
const h = React.createElement;

// Det verktygen består av: kitets knappar och kort och de vanliga elementen med Tailwinds klasser.
const toolMarkup = renderToStaticMarkup(h('div', { className: 'grid gap-2 p-4' },
  h('h2', { className: 'mt-3 text-lg font-semibold' }, 'Rubrik'), h('h3', null, 'Utan klass'), h('p', { className: 'mt-2 text-sg-muted' }, 'Text'),
  h(kit.Button, { variant: 'primary' }, 'Primär'), h(kit.Button, null, 'Vanlig'), h(kit.Button, { variant: 'ghost', disabled: true }, 'Avstängd'),
  h('button', { type: 'button', className: 'bg-sg-lime px-3 py-1' }, 'Egen'), h('button', { type: 'button', disabled: true }, 'Bar'),
  h('a', { href: '#', className: 'text-sg-accent-text underline' }, 'Länk'), h('code', null, 'kod'), h('kbd', null, 'Ctrl'),
  h('input', { className: 'h-10 w-40 rounded-lg border border-sg-border bg-sg-surface px-3' }), h('input', { 'aria-label': 'Bar' }),
  h('input', { type: 'checkbox', className: 'size-4' }), h('select', null, h('option', null, 'Val')), h('textarea', { rows: 2 }),
  h('label', { className: 'studio-field' }, 'Fält', h('input', null)), h('details', null, h('summary', null, 'Mer'), 'Innehåll'),
  h('table', { className: 'w-full' }, h('tbody', null, h('tr', null, h('td', { className: 'p-2' }, 'Cell')))),
  h('svg', { className: 'size-4', viewBox: '0 0 10 10' }, h('circle', { cx: 5, cy: 5, r: 4 }))));
const shellMarkup = renderToStaticMarkup(h(PortalShell, { surface: 'admin', name: 'Scoutgaming', sub: 'Admin', eyebrow: 'Admin', navLabel: 'Meny', theme: 'dark', language: 'sv',
  nav: [{ id: 'dealers', href: '/admin/dealers', label: 'Dealers', count: 3, current: true }, { id: 'bolag', href: '/admin/bolag', label: 'Bolag' }],
  foot: h(PortalUser, { user: 'anna', role: 'Personal' }) },
  h(Page, { title: 'Dealers', intro: 'Alla dealers.', actions: h(Btn, { tone: 'primary' }, 'Ny dealer') },
    h(Card, { title: 'Kort', aside: 'Sidotext' }, h('p', null, 'Text'), h(Badge, { tone: 'ok', dot: true }, 'Redo'), h('a', { href: '#' }, 'Länk'), h('code', null, 'kod')),
    h(Note, { tone: 'warn' }, 'Notis'), h('div', { className: 'grid c2' }, h('button', { type: 'button' }, 'Ett'), h('input', { className: 'input' })),
    h('div', { 'data-slot': 'tool' }))));

const PROPERTIES = ['display', 'gap', 'marginTop', 'marginBottom', 'paddingTop', 'paddingLeft', 'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderTopLeftRadius', 'backgroundColor',
  'color', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textDecorationLine', 'width', 'minWidth', 'height', 'flexShrink', 'cursor', 'opacity', 'outlineStyle', 'transitionProperty', 'filter', 'accentColor', 'boxSizing', 'textAlign'];

async function withChrome(run) {
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try { await run(await browser.newPage({ viewport: { width: 1400, height: 900 } })); } finally { await browser.close(); }
}
const documentWith = (styles, body, mode) => `<!doctype html><html class="${mode}" lang="sv"><head><style>${styles.join('\n')}</style></head><body>${body}</body></html>`;
const computed = (page, selector) => page.locator(selector).evaluateAll((elements, properties) => elements.map(element => {
  const style = getComputedStyle(element);
  return [element.tagName, ...properties.map(name => style[name])].join('|');
}), PROPERTIES);

for (const mode of ['dark', 'light']) test(`a tool in the portal shell looks as it does in old Admin (${mode})`, { skip: !browserModule }, async () => {
  const [old, next, tool, surface] = await Promise.all([oldAdminCss(), nextCss(), toolCss(), css('components/admin/tool-surface.css')]);
  await withChrome(async page => {
    const fixed = '#tool{width:900px}';
    await page.setContent(documentWith([old, fixed], `<div class="preview-admin"><div id="tool">${toolMarkup}</div></div>`, mode));
    const before = await computed(page, '#tool, #tool *');
    await page.setContent(documentWith([next, tool, surface, fixed], shellMarkup.replace('<div data-slot="tool"></div>', `<div class="admin-tool preview-admin font-sans antialiased"><div id="tool">${toolMarkup}</div></div>`), mode));
    assert.deepEqual(await computed(page, '#tool, #tool *'), before);
  });
});

for (const mode of ['dark', 'light']) test(`the tool stylesheet and its exclusions leave the shell untouched (${mode})`, { skip: !browserModule }, async () => {
  const [next, tool] = await Promise.all([nextCss(), toolCss()]);
  await withChrome(async page => {
    const surface = '<div class="admin-tool preview-admin font-sans antialiased"><p>Verktyg</p></div>';
    const outside = '.partner-portal, .partner-portal *:not(.admin-tool, .admin-tool *)';
    const shell = shellMarkup.replace('<div data-slot="tool"></div>', surface);
    await page.setContent(documentWith([next.replaceAll(':where(:not(.admin-tool *))', '')], shell, mode));
    const before = await computed(page, outside);
    assert.ok(before.length > 20, 'the shell rendered');
    await page.setContent(documentWith([next, tool], shell, mode));
    assert.deepEqual(await computed(page, outside), before);
  });
});
