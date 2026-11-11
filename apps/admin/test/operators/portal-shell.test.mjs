import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import before from '../fixtures/portal-shell-markup.json' with { type: 'json' };

// The fixture is the markup both portal files rendered before the shell moved to components/portal
// (commit 79aebeea9), with the same stubs. The words are the copy's own keys, so a changed word never
// reads as a changed shell. useId values follow the position in the tree and are opaque.
const copy = new Proxy({}, { get: (_, key) => String(key) });
const menu = [{ id: 'overview', label: 'overview', icon: 'layout-dashboard' }, { id: 'rooms', label: 'rooms', icon: 'spade' }, { id: 'team', label: 'team', icon: 'users-round' }];
const words = { partnerNavigation: () => menu, usePartnerPreferences: () => ({ language: 'sv', theme: 'dark', copy, setLanguage() {}, setTheme() {} }) };
const session = { PartnerSessionActions: () => React.createElement('div', { 'data-session': 'stub' }) };
const stub = name => () => React.createElement('section', { 'data-view': name });
const markup = element => renderToStaticMarkup(element).replace(/_R_[0-9a-zA-Z]+_/g, 'ID').replace(/<svg\b[^>]*\bclass="([^"]*)"[^>]*>.*?<\/svg>/g, '<svg class="$1"/>');

// The brand mark is the motion layer's card flip since steg 2 (packages/ui/motion.css): the letter is the front of a
// card whose back is an ace, all of it aria-hidden. The fixture predates it, so the comparison folds it back.
const flip = letter => `<div class="brand sg-flip-host"><span class="sg-flip sg-flip--filled" aria-hidden="true"><span class="sg-flip__card"><span class="mark sg-flip__face">${letter}</span>`
  + '<span class="sg-flip__back sg-card-back"><span class="sg-card-back__rank">A</span><span class="sg-card-back__suit">♠</span></span></span></span>';
const [flipHead, flipTail] = flip('\0').split('\0');
const unflipped = html => html.split(flipHead).map((part, index) => index === 0 ? part
  : '<div class="brand"><span class="mark" aria-hidden="true">' + part.replace(flipTail, '</span>')).join('');

// Since the shell mounts the ⌘K palette (command-palette.tsx) and the toasts (portal-toaster.tsx), the palette button has
// the palette's classes and words and every shell ends with sonner's region. The fixture predates both; the comparison folds
// them back to the company view's old button and region, and checks that they are there.
const TOASTS = '<section aria-label="Notifications alt+T" tabindex="-1" aria-live="polite" aria-relevant="additions text" aria-atomic="false"></section>';
const untoasted = html => { assert.ok(html.endsWith(TOASTS + '</div>'), 'the shell mounts the toasts'); return html.slice(0, -(TOASTS + '</div>').length) + '</div>'; };
const PALETTE_BUTTON = '<button type="button" class="find cmd-trigger" aria-keyshortcuts="Control+K Meta+K" aria-haspopup="dialog"><svg class="lucide lucide-search"/><span class="cmd-trigger-word">find</span><kbd>Ctrl K</kbd></button>';
const OLD_FIND_BUTTON = '<button type="button" class="find" aria-keyshortcuts="Control+K Meta+K"><svg class="lucide lucide-search"/><span>find</span><kbd>⌘K</kbd></button>';
const oldFind = html => { assert.ok(html.includes(PALETTE_BUTTON), 'the shell offers the ⌘K palette'); return html.replace(PALETTE_BUTTON, OLD_FIND_BUTTON); };

const directoryUrl = new URL('../../components/partner/partner-workspace.tsx', import.meta.url);
const operatorUrl = new URL('../../components/partner/partner-operator-workspace.jsx', import.meta.url);
const shellUrl = new URL('../../components/portal/portal-shell.tsx', import.meta.url);

test('the company list renders the same shell as before the move', () => {
  const { PartnerWorkspace } = jsxRequire(directoryUrl, { './partner-copy.mjs': words, './partner-session-actions': session })('./partner-workspace.tsx');
  assert.equal(untoasted(unflipped(markup(React.createElement(PartnerWorkspace, { user: 'jakob', accessClass: 'internal-admin', operators: [{ slug: 'prov-bet', name: 'Prov Bet' }] })))), before.directory.replace(TOASTS, ''));
});

test('the company view renders the same shell as before the move', () => {
  const { PartnerOperatorWorkspace } = jsxRequire(operatorUrl, { './partner-copy.mjs': words, './partner-session-actions': session,
    './views/overview.jsx': { PartnerOverview: stub('overview') }, './views/team.jsx': { TeamView: stub('team') } })('./partner-operator-workspace.jsx');
  const operator = { id: 'prov', slug: 'prov-bet', name: 'Prov Bet', packageRevision: '7' };
  const initialSnapshot = { schemaVersion: 2, preview: false, accessClass: 'internal-admin', operator, operators: [operator, { id: 'annat', slug: 'annat-bet', name: 'Annat Bet' }], role: { id: 'partner-admin', label: 'rollen' },
    permissions: ['overview.read', 'team.read'], packageRevision: '7', generatedAt: '2026-10-28T12:00:00Z', tables: [], team: [], invitations: 2, draft: null, publications: [],
    assignment: { games: [], dealers: [{ id: 'paow', label: 'PAOW' }], lanes: [], backgrounds: [], tables: [] } };
  assert.equal(oldFind(unflipped(markup(React.createElement(PartnerOperatorWorkspace, { surface: 'partner', user: 'jakob', apiBase: '/fixture/snapshot', initialSnapshot })))), before.operator);
});

test('a client page gives the shell its own plain links, subtext and page eyebrow', async () => {
  const load = jsxRequire(shellUrl);
  const { PortalShell, PortalUser } = load('./portal-shell.tsx'), { Page } = load('./ui.tsx');
  const Icon = props => React.createElement('svg', props);
  const html = untoasted(markup(React.createElement(PortalShell, {
    surface: 'admin', name: 'scoutgaming', sub: 'Egen undertext', eyebrow: 'Överst', navLabel: 'Meny', theme: 'light', language: 'sv',
    nav: [{ id: 'dealers', href: '/admin/dealers', label: 'Dealers', icon: Icon, count: 3, current: true }, { id: 'bolag', href: '/admin/bolag', label: 'Bolag', count: 0 }],
    foot: React.createElement(PortalUser, { user: 'anna', role: 'Personal' }), overlays: React.createElement('aside', { 'data-overlay': 'stub' }),
  }, React.createElement(Page, { title: 'Dealers' }))));
  assert.equal(html, '<div class="partner-portal" data-surface="admin" data-theme="light" lang="sv"><div class="shell"><aside class="side">'
    + flip('S') + '<div><div class="name">scoutgaming</div><div class="sub">Egen undertext</div></div></div>'
    + '<nav aria-label="Meny"><a href="/admin/dealers" class="nav" aria-current="page"><svg class="nav-icon"/><span class="label">Dealers</span><span class="count">3</span></a>'
    + '<a href="/admin/bolag" class="nav"><span class="label">Bolag</span></a></nav>'
    + '<div class="foot"><div class="who"><span class="avatar" aria-hidden="true">AN</span><div><div><b>anna</b></div><div class="small">Personal</div></div></div></div></aside>'
    + '<main class="main"><div class="page"><div class="page-head"><div class="page-title"><div class="eyebrow">Överst</div><h1>Dealers</h1></div></div></div></main></div>'
    + '<aside data-overlay="stub"></aside></div>');
  assert.doesNotMatch(await readFile(shellUrl, 'utf8'), /next\/link/);
});

test('the shell and its stylesheet are written once', async () => {
  for (const url of [directoryUrl, operatorUrl]) {
    const source = await readFile(url, 'utf8');
    assert.match(source, /<PortalShell\b/);
    assert.doesNotMatch(source, /className="(?:partner-portal|shell|side|main|brand|foot|who)"|\.css'/);
  }
});

test('links in a row with the same heading form a labelled group, and a link without heading stays directly in the menu', () => {
  const { PortalShell } = jsxRequire(shellUrl)('./portal-shell.tsx');
  const html = markup(React.createElement(PortalShell, { surface: 'admin', name: 'scoutgaming', sub: 'Admin', navLabel: 'Meny',
    nav: [{ id: 'overview', href: '/a', label: 'Översikt' }, { id: 'dealers', href: '/a/dealers', label: 'Dealers', group: 'Studio', current: true }, { id: 'scenes', href: '/a/scenes', label: 'Scener', group: 'Studio' },
      { id: 'companies', href: '/a/companies', label: 'Bolag', group: 'Admin' }] }));
  assert.match(html, new RegExp('<nav aria-label="Meny"><a href="/a" class="nav"><span class="label">Översikt</span></a>'
    + '<div class="nav-group" role="group" aria-labelledby="nav-group-1"><p class="nav-heading" id="nav-group-1">Studio</p>'
    + '<a href="/a/dealers" class="nav" aria-current="page"><span class="label">Dealers</span></a><a href="/a/scenes" class="nav"><span class="label">Scener</span></a></div>'
    + '<div class="nav-group" role="group" aria-labelledby="nav-group-2"><p class="nav-heading" id="nav-group-2">Admin</p><a href="/a/companies" class="nav"><span class="label">Bolag</span></a></div></nav>'));
});
