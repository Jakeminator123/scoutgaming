import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { adminCurrent } from '../../components/admin/admin-menu.mjs';
import { accountTabs, playerList, PLAYER_LIST_LIMIT, searchHref, searchTerm, staffList } from '../../components/admin/admin-accounts.mjs';
import { clipGaps, overviewCounts, plural, waitingRows, wholeNumber } from '../../components/admin/admin-overview.mjs';
import { gameStatus, INTERNAL_LOBBY_HREF, proofRooms, proofShoes, proofStatus, shoeProof, shoeStatus, systemTools } from '../../components/admin/admin-system.mjs';
import { dealerCoverage } from '../../components/admin/lib/dealers/dealer-coverage.mjs';
import { addDealer, createEmptyProject } from '../../../../packages/presentation/contracts/studio-model.mjs';

const operator = (id, extra = {}) => ({ id, slug: id, name: `Bolag ${id}`, status: 'active', packageRevision: 1, archivedAt: null, ...extra });
const room = (id, extra = {}) => ({ id, name: `Bord ${id}`, operatorId: 'a', game: 'blackjack', state: 'live', published: true, ...extra });
const part = (bound, total) => ({ bound, total });

test('Översikt räknar aktiva bolag, spelbord som inte är arkiverade och dealers', () => {
  assert.deepEqual(overviewCounts({
    operators: [operator('a'), operator('b', { status: 'suspended' }), operator('c', { archivedAt: 1 })],
    rooms: [room('1'), room('2', { state: 'pending' }), room('3', { state: 'archived' })],
    dealers: [{ id: 'd', archived: false }, { id: 'e', archived: true }],
  }), { companies: 1, rooms: 2, liveRooms: 1, dealers: 1 });
});

test('väntelistan tar upp varje sak en gång, viktigast först, med länk dit det åtgärdas', () => {
  const rows = waitingRows({ operators: [operator('a'), operator('b', { packageRevision: null })], rooms: [
    room('settings', { settingsMissing: true }), room('material', { materialWarning: 'catalog_game_material_mismatch' }),
    room('draft', { published: false, state: 'pending' }), room('paused', { state: 'pending' }), room('old', { state: 'archived', published: false, settingsMissing: true }),
    room('quiet', { state: 'pending', settingsMissing: true }),
  ] }, [{ id: 'd e', name: 'Vera', deal: part(1, 2), speech: part(3, 10), idle: part(1, 1) }]);
  assert.deepEqual(rows.map(row => row.key), ['settings:settings', 'material:material', 'unpublished:draft', 'clips:d e', 'paused:paused', 'paused:quiet', 'company:b']);
  assert.equal(new Set(rows.map(row => row.key)).size, rows.length);
  const href = Object.fromEntries(rows.map(row => [row.key, row.href]));
  assert.equal(href['settings:settings'], '/admin/companies/a');
  assert.equal(href['unpublished:draft'], '/admin/companies/a');
  assert.equal(href['clips:d e'], '/admin/dealers/d%20e');
  assert.equal(Object.values(href).filter(value => !value.startsWith('/admin')).length, 0, 'ingen rad på väntelistan leder till gamla Admin');
  assert.equal(href['company:b'], '/admin/companies/b');
  assert.equal(rows.find(row => row.key === 'clips:d e').text, 'Giv 1/2 · tal 3/10 · vila 1/1');
});

test('väntelistan är tom när inget väntar, och null för klippen ger inga påhittade rader', () => {
  assert.deepEqual(waitingRows({ operators: [operator('a')], rooms: [room('1')] }, []), []);
  assert.deepEqual(waitingRows({ operators: [operator('a')], rooms: [room('1')] }, null), []);
  assert.equal(waitingRows({ operators: [], rooms: [room('1', { published: false })] }, []).at(0).text, 'Okänt bolag · Spelare ser inte spelbordet');
});

test('klippens luckor kommer ur dealerCoverage och en dealer utan klipp räknas som lucka', () => {
  const gaps = clipGaps([{ id: 'full', label: 'Full' }, { id: 'tom', label: 'Tom' }], id => ({ complete: id === 'full', deal: part(0, 2), speech: part(0, 10), idle: part(0, 1) }));
  assert.deepEqual(gaps.map(row => row.name), ['Tom']);
  const project = addDealer(createEmptyProject(), 'elin', 'Elin'), inventory = { videos: [] };
  const [real] = clipGaps(project.dealers, id => dealerCoverage(project, inventory, id));
  assert.equal(real.name, 'Elin');
  assert.equal(real.deal.bound, 0);
  assert.ok(real.deal.total > 0);
});

test('böjningen följer antalet', () => {
  assert.equal(plural(1, 'sak', 'saker'), '1 sak');
  assert.equal(plural(0, 'sak', 'saker'), '0 saker');
  assert.equal(plural(2, 'sak', 'saker'), '2 saker');
});

test('ett värde som inte går att läsa blir aldrig en nolla', () => {
  assert.equal(wholeNumber(12), 12);
  assert.equal(wholeNumber('12'), 12);
  assert.equal(wholeNumber(0), 0);
  for (const value of [null, undefined, '', 'x', -1, 1.5, true, {}]) assert.equal(wholeNumber(value), null);
});

test('spelarlistan söker på namn och ID, plockar bara det sidan visar och säger till vid taket', () => {
  const payload = { players: [
    { id: 'p-1', name: 'Åsa Berg', balance: 1000, currency: 'SEK', status: 'active', created_at: '2026-11-01T10:00:00Z', passwordChangeAllowed: true, operatorId: 'a' },
    { id: 'p-2', name: 'Bo', balance: 'x', currency: 'EUR', status: 'blocked', created_at: null },
    { id: 'p-3', name: 'Cia', balance: 5, currency: 'USD', status: 'closed' }, null,
    { id: 'p-4', name: 'Dan', balance: 5, currency: 'USD', status: 'constructor' },
  ] };
  const all = playerList(payload);
  assert.equal(all.rows.length, 4);
  assert.equal(all.rows[3].status, 'Okänt');
  assert.deepEqual(Object.keys(all.rows[0]).sort(), ['balance', 'created', 'id', 'name', 'passwordAllowed', 'state', 'status', 'tone']);
  assert.deepEqual([all.rows[0].state, all.rows[0].passwordAllowed, all.rows[1].passwordAllowed, all.manage], ['active', true, false, false]);
  assert.equal(playerList({ ...payload, administration: true }).manage, true);
  assert.match(all.rows[0].balance, /1\s?000/);
  assert.equal(all.rows[0].status, 'Aktivt');
  assert.equal(all.rows[1].balance, '—');
  assert.equal(all.rows[1].status, 'Spärrat');
  assert.equal(all.rows[1].created, '—');
  assert.equal(all.limited, false);
  assert.deepEqual(playerList(payload, 'åsa').rows.map(row => row.id), ['p-1']);
  assert.deepEqual(playerList(payload, 'P-3').rows.map(row => row.name), ['Cia']);
  assert.deepEqual(playerList(payload, 'finns inte').rows, []);
  assert.equal(playerList({ players: Array.from({ length: PLAYER_LIST_LIMIT }, (_, index) => ({ id: String(index), name: 'x' })) }).limited, true);
  for (const broken of [null, {}, { players: 'x' }]) assert.equal(playerList(broken), null);
});

test('sökordet kapas och blir en vanlig adress', () => {
  assert.equal(searchTerm(['  a ', 'b']), 'a');
  assert.equal(searchTerm(undefined), '');
  assert.equal(searchTerm('x'.repeat(200)).length, 80);
  assert.equal(searchHref('/admin/accounts', ' Åsa B '), '/admin/accounts?q=%C3%85sa%20B');
  assert.equal(searchHref('/admin/accounts', '   '), '/admin/accounts');
  assert.equal(searchHref('/admin/accounts', null), '/admin/accounts');
});

test('personallistan visar namn och läge, aldrig e-post eller annat ur svaret', () => {
  const rows = staffList({ users: [{ username: 'jakob', email: 'hemlig@example.test', role: 'admin', created_at: 'x', active: 1 }, { username: 'ny', active: 0 }, { email: 'utan-namn@example.test' }] });
  assert.deepEqual(rows, [{ username: 'jakob', active: true, self: false }, { username: 'ny', active: false, self: false }]);
  assert.deepEqual(staffList({ users: [{ username: 'Jakob', active: 1 }, { username: 'ny', active: 0 }] }, ' jakob ').map(row => row.self), [true, false], 'det egna kontot pekas ut oavsett skiftläge');
  assert.equal(staffList({}), null);
});

test('Konton markerar rätt flik', () => {
  assert.deepEqual(accountTabs('staff').map(tab => [tab.href, tab.current]), [['/admin/accounts', false], ['/admin/accounts/personal', true]]);
});

test('spelstatus läser spelare, spelbord och dagens händelser utan att gissa', () => {
  assert.deepEqual(gameStatus({ players: 7, rooms: [{}, { state: 'live' }, { state: 'archived' }], tx: [{ type: 'start', n: 2 }, { type: 'deposit', n: 9 }, { type: 'x', n: 0 }, null] }),
    { players: 7, rooms: 2, events: [{ label: 'Insättning', count: 9 }, { label: 'Insats · Blackjack', count: 2 }] });
  assert.deepEqual(gameStatus({ players: 'trasig', rooms: [] }), { players: null, rooms: 0, events: [] });
  assert.equal(gameStatus({}), null);
  assert.equal(gameStatus(null), null);
});

test('kortlekarna visas som läst och en delvis läsning sägs', () => {
  const status = shoeStatus({ tableCount: 600, sampledTables: 500, partial: true, shoes: 3, activeRounds: 1, cutReached: 0, rules: { decks: 6, total: 312 }, observedAt: '2026-11-06T10:00:00.000Z' });
  assert.deepEqual(status.items.at(-2), ['Kortlekar per sko', 6]);
  assert.equal(status.partial, 'Visar 500 av 600 bord.');
  assert.match(status.observed, /UTC$/);
  assert.equal(shoeStatus({ tableCount: 0, shoes: 0 }).partial, '');
  assert.equal(shoeStatus({ tableCount: 0, shoes: 0 }).observed, '');
  assert.equal(shoeStatus({}), null);
  assert.equal(shoeStatus(null), null);
});

test('spelintegriteten gäller publicerade blackjackbord och läser bara ett svar för rätt spelbord', () => {
  const rooms = proofRooms({ operators: [operator('a')], rooms: [room('b j'), room('r', { game: 'roulette' }), room('u', { published: false }), room('x', { state: 'archived' })] });
  assert.deepEqual(rooms, [{ id: 'b j', name: 'Bord b j', company: 'Bolag a', href: '/admin/system?spelbord=b%20j#spelintegritet' }]);
  const chain = { ok: true, complete: true, count: 10, total: 10 };
  assert.deepEqual(proofStatus({ roomId: 'r', shoes: [{ closedAt: 1 }, { closedAt: null }, {}], chain }, 'r'), { tone: 'ok', label: 'Verifierad', checked: 10, total: 10, shoes: 3, closed: 1, open: 2 });
  const window = 'Audit exceeds the bounded verification window';
  assert.equal(proofStatus({ roomId: 'r', shoes: [], chain: { ...chain, ok: false, complete: false, reason: window } }, 'r').label, 'Ofullständig');
  // A break inside the checked window stays a failure also when the log is longer than the window (readout: reason = the break).
  assert.deepEqual(Object.values(proofStatus({ roomId: 'r', shoes: [], chain: { ...chain, ok: false, complete: false, reason: 'hash mismatch at 7' } }, 'r')).slice(0, 2), ['danger', 'Kunde inte verifieras']);
  assert.equal(proofStatus({ roomId: 'r', shoes: [], chain: { ...chain, ok: false, complete: false } }, 'r').label, 'Kunde inte verifieras');
  assert.equal(proofStatus({ roomId: 'r', shoes: [], chain: { ...chain, ok: false } }, 'r').label, 'Kunde inte verifieras');
  assert.equal(proofStatus({ roomId: 'annat', shoes: [], chain }, 'r'), null);
  assert.equal(proofStatus({ roomId: 'r', shoes: [], chain: { ok: true, complete: true } }, 'r'), null);
  assert.equal(proofStatus(null, 'r'), null);
});

test('skobevisen visas i nya Admin: skorna vid spelbordet, och en skos åtagande, bevis och rundor', () => {
  const commitment = 'ab'.repeat(32), chain = { ok: true, complete: true, count: 2, total: 2 };
  const payload = { roomId: 'r', chain, shoes: [{ shoeId: 'sko-2', commitment, closedAt: null }, { shoeId: 'sko-1', commitment, closedAt: 5 }, { shoeId: '../fel', commitment }] };
  assert.deepEqual(proofShoes(payload, 'r'), [{ id: 'sko-2', open: true, href: '/admin/system?spelbord=r&sko=sko-2#spelintegritet' }, { id: 'sko-1', open: false, href: '/admin/system?spelbord=r&sko=sko-1#spelintegritet' }]);
  assert.deepEqual(proofShoes(payload, 'annat'), []);
  const open = shoeProof({ ...payload, selected: { shoeId: 'sko-2', commitment, closedAt: null } }, 'r', 'sko-2');
  assert.deepEqual([open.open, open.status, open.download, open.rounds], [true, null, null, 'Kortordningen och beviset lämnas inte ut medan skon är öppen.']);
  const closed = shoeProof({ ...payload, selected: { shoeId: 'sko-1', commitment, closedAt: 5, rawProof: '{"a":1}', verification: { status: 'verified' },
    traceability: { status: 'verified', references: [{ roundId: 'a' }, { roundId: 'b' }] } } }, 'r', 'sko-1');
  assert.deepEqual([closed.status, closed.rounds, closed.download], [{ tone: 'ok', label: 'Verifierat' }, '2 rundor är verifierade mot auditkedjan.', 'data:application/json;charset=utf-8,%7B%22a%22%3A1%7D']);
  const unverified = shoeProof({ ...payload, selected: { shoeId: 'sko-1', commitment, closedAt: 5, traceability: { status: 'unavailable', reason: 'audit_incomplete' } } }, 'r', 'sko-1');
  assert.deepEqual([unverified.status.label, unverified.download, unverified.rounds], ['Inte verifierat', null, 'Rundorna kan inte visas eftersom auditkedjan är ofullständig.']);
  assert.equal(shoeProof({ ...payload, selected: { shoeId: 'sko-1', commitment: 'kort', closedAt: 5 } }, 'r', 'sko-1'), null, 'ett åtagande som inte är en hash visas inte');
  assert.equal(shoeProof({ ...payload, selected: { shoeId: 'sko-1', commitment, closedAt: 5 } }, 'r', 'sko-2'), null, 'svaret gäller en annan sko');
  assert.equal(shoeProof(payload, 'r', 'sko-1'), null);
});

test('Systems verktyg ligger alla i Admin: AI-agenter, Integration och vägen till demolänken', () => {
  assert.equal(INTERNAL_LOBBY_HREF, '/admin/lobby');
  assert.deepEqual(systemTools.map(tool => tool.href), ['/admin/system/agenter', '/admin/system/integration', '/admin/companies'], 'Beroenden finns inte, och demolänken skapas på bolagets sida');
  assert.match(readFileSync(new URL('../../app/admin/system/integration/page.tsx', import.meta.url), 'utf8'), /export default async function/, 'Integration har en egen sida');
  assert.equal(adminCurrent('/admin/system/agenter'), 'system');
  assert.match(readFileSync(new URL('../../app/admin/system/agenter/page.tsx', import.meta.url), 'utf8'), /await adminSession\(\);/, 'sidan prövar sessionen på servern');
});

// Portalens komponenter använder context, som inte finns i Reacts serverbygge: utan direktivet faller alla
// server-sidor som renderar dem. Bara första satsen räknas.
test('portalens komponenter är en klientmodul, så att Admins server-sidor kan rendera dem', () => {
  assert.match(readFileSync(new URL('../../components/portal/ui.tsx', import.meta.url), 'utf8'), /^'use client';\r?\n/);
});

const FORBIDDEN = /\b(?:miljö\w*|lane\w*|rum(?:met)?|operatör\w*|tilldelning\w*|paket\w*|version\w*|utkast\w*)\b/iu;
test('sidornas text håller sig till de fasta orden', () => {
  const pages = ['app/admin/page.tsx', 'app/admin/accounts/page.tsx', 'app/admin/accounts/personal/page.tsx', 'app/admin/system/page.tsx',
    'components/admin/admin-overview.mjs', 'components/admin/admin-overview-board.mjs', 'components/admin/admin-accounts.mjs', 'components/admin/admin-system.mjs',
    'components/admin/dealer-page.mjs', 'components/admin/dealer-clip-overview.tsx', 'components/admin/dealer-slot-panel.tsx', 'components/admin/dealer-slot.mjs',
    'components/admin/dealer-voice-tool.tsx', 'components/admin/dealer-voice.mjs', 'components/admin/dealer-tal-view.mjs', 'components/admin/dealer-tal.tsx',
    'app/admin/dealers/not-found.tsx', 'app/admin/dealers/error.tsx'];
  for (const page of pages) {
    const source = readFileSync(new URL(`../../${page}`, import.meta.url), 'utf8');
    const strings = [...source.replace(/^\s*(?:\/\/|\/\*).*$/gmu, '').matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</gu)].map(match => match[1] ?? match[2] ?? match[3]);
    for (const text of strings) assert.doesNotMatch(text, FORBIDDEN, `${page}: ${text}`);
  }
});
