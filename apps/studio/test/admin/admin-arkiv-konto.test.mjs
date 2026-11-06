import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { accountCommand, CLOSE_CONSEQUENCE, CLOSE_REFUSED, closeAllowed, closeBody } from '../../components/admin/account-actions.mjs';
import * as companies from '../../components/admin/admin-companies.mjs';
import * as removalFlow from '../../components/admin/company-settings-flow.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// Nya Admin: stäng ett spelarkonto för gott, och arkiverade bolag i bolagslistan.
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const FORBIDDEN = /milj[öo]|\blane\b|\brum\b|operatör|tilldeln|paket|version|utkast/i;
const tick = () => new Promise(resolve => setImmediate(resolve));
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

/** Låtsasserver i stället för den globala fetch som komponenten använder. Svaret ges först när provet säger till. */
async function withServer(run) {
  const calls = [], original = globalThis.fetch;
  globalThis.fetch = (url, init) => new Promise(resolve => calls.push({ url: String(url), init, body: JSON.parse(init.body), resolve }));
  try { await run(calls); } finally { globalThis.fetch = original; }
}

/** PlayerActions med egna krokar: varje ritning läser samma platser, så dialogen kan tryckas på som i webbläsaren. */
function playerHarness(props) {
  const slots = [], refreshed = [];
  let cursor = 0;
  const react = { ...React, useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
    return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }]; },
  useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; } };
  const load = jsxRequire(import.meta.url, { react, 'next/navigation': { useRouter: () => ({ refresh: () => refreshed.push(true) }) } });
  const { PlayerActions } = load('../../components/admin/account-tools.tsx');
  const { ConfirmDialog, Btn } = load('../../components/portal/ui.tsx');
  const render = () => { cursor = 0; return PlayerActions(props); };
  const find = (node, test) => !node || typeof node !== 'object' ? [] : [...(test(node) ? [node] : []), ...React.Children.toArray(node.props?.children).flatMap(child => find(child, test))];
  const dialog = () => find(render(), node => node.type === ConfirmDialog && /för gott/.test(node.props.title))[0];
  const buttons = () => find(render(), node => node.type === Btn).map(node => node.props.children);
  const open = () => find(render(), node => node.type === Btn && node.props.children === 'Stäng för gott')[0].props.onClick();
  const reason = value => find(dialog(), node => typeof node.props?.onChange === 'function' && node.props.id === `close-reason-${props.playerId}`)[0].props.onChange(value);
  const error = () => find(dialog(), node => node.props?.role === 'alert').map(node => node.props.children).join(' ');
  return { render, dialog, buttons, open, reason, error, refreshed };
}

test('stäng för gott: bara ett aktivt eller spärrat konto, och begäran är gamla Admins status closed med orsak', () => {
  assert.deepEqual(['active', 'blocked', 'closed', '', 'constructor'].map(closeAllowed), [true, true, false, false, false]);
  assert.deepEqual(closeBody('p-1', '  Spelaren bad om det  '), { playerId: 'p-1', status: 'closed', reason: 'Spelaren bad om det' });
  assert.match(CLOSE_CONSEQUENCE, /går inte att ångra/); assert.match(CLOSE_CONSEQUENCE, /Saldot och spelhistoriken finns kvar/);
  assert.doesNotMatch(CLOSE_CONSEQUENCE, FORBIDDEN);
});

test('stäng för gott: serverns nej sägs i klartext, och ett svar som inte kom fram sägs som obekräftat', async () => {
  const answer = value => async () => value;
  await assert.rejects(accountCommand('players/status', closeBody('p', 'x'), answer(reply(400, {})), CLOSE_REFUSED), /pågående runda/);
  await assert.rejects(accountCommand('players/status', closeBody('p', 'x'), answer(reply(409, {})), CLOSE_REFUSED), /Kontot har ändrats/);
  await assert.rejects(accountCommand('players/status', closeBody('p', 'x'), answer(reply(403, {})), CLOSE_REFUSED), /behörighet/);
  for (const uncertain of [reply(503, {}), reply(200, { ok: false })]) await assert.rejects(accountCommand('players/status', closeBody('p', 'x'), answer(uncertain), CLOSE_REFUSED), /kunde inte bekräftas/);
  await assert.rejects(accountCommand('players/status', closeBody('p', 'x'), async () => { throw Error('nät'); }, CLOSE_REFUSED), /kunde inte bekräftas/);
});

test('knappen finns för aktiva och spärrade konton, aldrig för stängda', () => {
  const tools = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/account-tools.tsx');
  for (const status of ['active', 'blocked']) assert.match(renderToStaticMarkup(React.createElement(tools.PlayerActions, { playerId: 'p', name: 'Åsa', status, passwordAllowed: false })), />Stäng för gott</, status);
  assert.equal(renderToStaticMarkup(React.createElement(tools.PlayerActions, { playerId: 'p', name: 'Bo', status: 'closed', passwordAllowed: false })), '');
});

test('inget skickas utan orsak och bekräftelse; ett ja skickar exakt en begäran även vid dubbeltryck', async () => {
  await withServer(async calls => {
    const h = playerHarness({ playerId: 'p-1', name: 'Åsa', status: 'active', passwordAllowed: true });
    assert.deepEqual(h.buttons(), ['Spärra', 'Byt lösenord', 'Stäng för gott']);
    assert.equal(h.dialog().props.open, false);
    h.open();
    assert.equal(h.dialog().props.open, true); assert.equal(h.dialog().props.description, CLOSE_CONSEQUENCE);
    assert.equal(calls.length, 0, 'att öppna dialogen skickar ingenting');
    await h.dialog().props.onConfirm(); await tick();
    assert.equal(calls.length, 0, 'utan orsak skickas ingenting'); assert.match(h.error(), /Skriv en orsak/);
    h.reason('Spelaren bad om det');
    const confirm = h.dialog().props.onConfirm;
    confirm(); confirm();
    assert.equal(calls.length, 1, 'ett dubbeltryck skickar en gång');
    assert.match(calls[0].url, /\/api\/admin\/players\/status$/);
    assert.equal(calls[0].init.method, 'POST');
    assert.deepEqual(calls[0].body, { playerId: 'p-1', status: 'closed', reason: 'Spelaren bad om det' });
    assert.equal(h.dialog().props.confirmDisabled, true); assert.equal(h.dialog().props.confirmLabel, 'Stänger…');
    h.dialog().props.onCancel();
    assert.equal(h.dialog().props.open, true, 'dialogen stängs inte mitt i en skrivning');
    calls[0].resolve(reply(200, { ok: true, id: 'p-1', status: 'closed', changed: true })); await tick();
    assert.equal(h.dialog().props.open, false); assert.equal(h.refreshed.length, 1, 'sidan läses om efter ett bekräftat ja');
  });
});

test('ett nej från servern står kvar i dialogen, och ett svar som inte kom fram sägs tydligt', async () => {
  await withServer(async calls => {
    const h = playerHarness({ playerId: 'p-2', name: 'Bo', status: 'blocked', passwordAllowed: false });
    assert.deepEqual(h.buttons(), ['Öppna', 'Stäng för gott']);
    h.open(); h.reason('Bedrägeri');
    h.dialog().props.onConfirm();
    calls[0].resolve(reply(400, { error: 'studio_account_request_rejected' })); await tick();
    assert.equal(h.dialog().props.open, true); assert.match(h.error(), /pågående runda/); assert.equal(h.refreshed.length, 0);
    h.dialog().props.onConfirm();
    assert.equal(calls.length, 2, 'ett nytt försök kräver ett nytt tryck');
    calls[1].resolve(Promise.reject(Error('nät'))); await tick();
    assert.match(h.error(), /Svaret kunde inte bekräftas/); assert.equal(h.dialog().props.open, true);
    h.dialog().props.onCancel();
    assert.equal(h.dialog().props.open, false, 'efter svaret kan dialogen stängas');
  });
});

test('Konton leder inte längre till gamla Admin', async () => {
  const accounts = await import('../../components/admin/admin-accounts.mjs');
  assert.equal('closePlayerHref' in accounts, false);
  const source = require('node:fs').readFileSync(new URL('../../app/admin/ny/accounts/page.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /gamla Admin|oldAdminHref|closePlayerHref/);
});

// Arkiverade bolag: arkiverades före Ta bort (Jakobs beslut Q7) och kan bara tas bort, som i gamla Admin.
const operator = (id, name, extra = {}) => ({ id, slug: id, name, status: 'active', packageRevision: 1, archivedAt: null, ...extra });
const catalog = { operators: [operator('zeta', 'Zeta'), operator('ost', 'Öst', { status: 'suspended', archivedAt: '2026-10-12T08:00:00.000Z' }),
  operator('gamla', 'Gamla', { status: 'suspended', archivedAt: 'inte en tid' })], rooms: [], dealers: [], compositions: [] };

test('arkiverade bolag listas för sig, efter namn och med dagen de arkiverades', () => {
  assert.deepEqual(companies.archivedCompanies(catalog), [{ id: 'gamla', name: 'Gamla', archived: '' }, { id: 'ost', name: 'Öst', archived: '12 okt. 2026' }]);
  assert.deepEqual(companies.companyList(catalog).map(row => row.id), ['zeta']);
  assert.deepEqual(companies.archivedCompanies({ operators: [operator('a', 'A')] }), []);
});

function companiesPage(administration, remove) {
  const overrides = { '@/components/portal/ui': jsxRequire(import.meta.url)('../../components/portal/ui.tsx'), '@/components/admin/admin-companies.mjs': companies,
    '@/components/admin/archived-company-remove': { ArchivedCompanyRemove: ({ company }) => { remove.push(company); return React.createElement('i', { 'data-remove': company.id }); } },
    '@/lib/admin-pages': { readAdminCatalog: async () => ({ administration }) } };
  return jsxRequire(import.meta.url, overrides)('../../app/admin/ny/companies/page.tsx').default;
}

test('bolagslistan har en hopfälld sektion Arkiverade med Ta bort per bolag, och ingen sektion utan arkiverade', async () => {
  const remove = [];
  const html = renderToStaticMarkup(await companiesPage(catalog, remove)());
  assert.match(html, /<details class="tech"><summary>Arkiverade \(2\)<\/summary>/);
  assert.deepEqual(remove, [{ id: 'gamla', name: 'Gamla' }, { id: 'ost', name: 'Öst' }]);
  assert.match(html, /Arkiverat 12 okt\. 2026/);
  assert.doesNotMatch(html, /href="\/admin\/ny\/companies\/(ost|gamla)"/, 'ett arkiverat bolag går inte att öppna');
  assert.doesNotMatch(html, /Återställ/); assert.doesNotMatch(html.replace(/<[^>]+>/g, ' '), FORBIDDEN);
  assert.doesNotMatch(renderToStaticMarkup(await companiesPage({ ...catalog, operators: [operator('zeta', 'Zeta')] }, [])()), /Arkiverade/);
});

test('Ta bort för ett arkiverat bolag: serverns kontroll först, token efter ja, och ett nej upprepas aldrig av sig självt', async () => {
  const posts = [], answers = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async (url, init = {}) => { posts.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null }); return answers.shift()(); };
  let flow;
  const overrides = { './company-settings-flow.mjs': { ...removalFlow, createCompanyRemoval: options => (flow = removalFlow.createCompanyRemoval({ ...options, fetchImpl })) } };
  const { ArchivedCompanyRemove } = jsxRequire(import.meta.url, overrides)('../../components/admin/archived-company-remove.tsx');
  const html = renderToStaticMarkup(React.createElement(ArchivedCompanyRemove, { company: { id: 'ost', name: 'Öst' } }));
  assert.match(html, />Ta bort</); assert.equal(posts.length, 0, 'att rita raden skickar ingenting');
  const token = 'c'.repeat(64);
  const check = { id: 'ost', kind: 'operator', name: 'Öst', allowed: true, requires: [], keeps: ['journal', 'ledger', 'publicationHistory'], token, cleanupPending: false,
    affects: { operators: [{ id: 'ost', name: 'Öst' }], rooms: [], versions: [], compositions: [], publishedVersions: 3, players: 0, apiKeys: [], materials: 0, coverage: 'complete' } };
  answers.push(() => json(check), () => json({ code: 'studio_conflict' }, 409));
  await flow.open();
  assert.deepEqual(posts.map(call => [call.url, call.body]), [['/studio/api/admin/resource-delete-check', { kind: 'operator', id: 'ost' }]]);
  assert.equal(removalFlow.removalView(flow.getState().check, 'ost').ready, true);
  await Promise.all([flow.confirm(), flow.confirm()]);
  assert.equal(posts.length, 2, 'ett dubbeltryck skickar en gång');
  assert.deepEqual(posts[1], { url: '/studio/api/admin/resource-delete', method: 'POST', body: { kind: 'operator', id: 'ost', token } });
  assert.match(flow.getState().error, /Kontrollera igen/); assert.equal(flow.getState().removed, '');
  await flow.confirm();
  assert.equal(posts.length, 2, 'utan en ny kontroll skickas inget nytt försök');
});
