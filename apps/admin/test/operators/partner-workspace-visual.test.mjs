import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { partnerCopy, partnerNavigation } from '../../components/partner/partner-copy.mjs';
import { createPartnerWorkspaceContext, operatorPackageRevision, validatePartnerSnapshot } from '../../components/partner/partner-workspace-context.mjs';
import { PARTNER_PERMISSIONS, PARTNER_VIEW_PERMISSIONS } from '../../../../packages/studio-access/server/partner-access-policy.mjs';
import { PARTNER_VIEWS, workspaceSurfacePath } from '../../../../packages/navigation/workspace-surfaces.mjs';
import { partnerNavigationItems, partnerRoomTabs } from '../../../../packages/navigation/partner-navigation.mjs';
import { STANDARD_OPERATOR_ROLES } from '../../lib/operator-admin-api.mjs';
import { defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { reportChange, reportDay, reportDays, reportWidth } from '../../components/partner/views/report-figures.mjs';

const sourceUrl = new URL('../../components/partner/partner-operator-workspace.jsx', import.meta.url);
const actions = jsxRequire(sourceUrl)('./partner-session-actions.tsx');
const DAY = 24 * 60 * 60 * 1000, today = Date.UTC(2026, 9, 28, 12);
const roleOf = id => STANDARD_OPERATOR_ROLES.find(role => role.id === id);

function components({ language = 'sv', theme = 'light', hooks } = {}) {
  const overrides = {
    './partner-session-actions': actions,
    './views/team.jsx': { TeamView: () => React.createElement('section', { 'data-team': 'stub' }) },
    './partner-copy.mjs': { partnerNavigation, usePartnerPreferences: () => ({ language, theme, copy: partnerCopy(language), setLanguage() {}, setTheme() {} }) },
    ...(hooks ? { react: hooks } : {}),
  };
  return jsxRequire(sourceUrl, overrides)('./partner-operator-workspace.jsx');
}

function days(values) {
  return Array.from({ length: 30 }, (_, index) => {
    const value = values[index - (30 - values.length)] ?? 0;
    return { day: new Date(today - (29 - index) * DAY).toISOString().slice(0, 10), rounds: value, staked: value * 50, returned: value * 45 };
  });
}
function realSnapshot(overrides = {}) {
  const operator = { id: 'john', slug: 'johnsspelbolag', name: 'Johns Bet', packageRevision: '7' };
  return { schemaVersion: 2, preview: false, accessClass: 'partner', viewer: { user: 'john-admin', accessClass: 'partner' },
    operator, operators: [operator], role: { id: 'partner-admin', label: 'administratör' }, permissions: [...PARTNER_PERMISSIONS], view: 'overview',
    packageRevision: '7', publishedAt: Date.UTC(2026, 9, 20, 9), generatedAt: '2026-10-28T12:00:00Z',
    tables: [
      { id: 'room-john', operatorId: 'john', name: 'Johns bord', game: 'blackjack', state: 'live', status: 'active', presentationId: 'lane-john', dealer: { id: 'paow', label: 'PAOW' }, configVersion: 'config-3', settings: { language: 'en', limitPreset: 'casual' }, playUrl: '/game?game=blackjack&operator=johnsspelbolag&table=room-john' },
      { id: 'room-vip', operatorId: 'john', name: 'VIP-bordet', game: 'blackjack', state: 'pending', status: 'pending', presentationId: 'lane-john', dealer: { id: 'paow', label: 'PAOW' }, configVersion: null, playUrl: null },
    ],
    team: [], invitations: 0, draft: null, publications: [{ revision: 7, publishedAt: Date.UTC(2026, 9, 20, 9) }, { revision: 6, publishedAt: Date.UTC(2026, 9, 1) }],
    assignment: { games: ['blackjack'], dealers: [{ id: 'paow', label: 'PAOW' }], lanes: [{ id: 'lane-john', label: 'Johns lane' }], backgrounds: [{ id: 'bg-lounge', label: 'Lounge' }], tables: [{ id: 'oak', label: 'Oak' }, { id: 'felt', label: 'Green felt' }] },
    reports: { status: 'ready', from: today - 30 * DAY, to: today, windowDays: 30, currency: 'USD', truncated: false,
      rooms: [{ roomId: 'room-john', rounds: 12, staked: 600, returned: 540, net: 60, days: days([0, 3, 2, 1, 2, 3, 1]) }, { roomId: 'room-vip', rounds: 0, staked: 0, returned: 0, net: 0, days: days([]) }] },
    ...overrides };
}
const render = (props, options) => renderToStaticMarkup(React.createElement(components(options).PartnerOperatorWorkspace, { surface: 'partner', user: 'john-admin', apiBase: '/admin-app/api/partner/snapshot', initialSnapshot: realSnapshot(), ...props }));
// The menu is read by its links, not by its words: each entry's href is the view's address.
const menuOf = html => [...(html.match(/<nav\b[^>]*aria-label="Meny"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '').matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(match => match[1]);
const textOf = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const currentLinks = html => [...html.matchAll(/<a\b(?=[^>]*aria-current="page")[^>]*href="([^"]+)"/g)].map(match => match[1]);
const hrefs = (...views) => views.map(view => workspaceSurfacePath('partner', view, 'johnsspelbolag'));

test('the shell names the company, Partnerportalen, the assignment version and the role word; the menu follows the role', () => {
  const editor = render({ initialSnapshot: realSnapshot({ role: { id: 'partner-editor', label: 'redaktör' }, permissions: [...roleOf('partner-editor').permissions] }) });
  // Dealers reads the assignment (presentations.read), so the editor has it; Johns skiss puts it after Spelbord.
  assert.deepEqual(menuOf(editor), hrefs('overview', 'rooms', 'dealers', 'help'));
  assert.match(editor, /Johns Bet/); assert.match(editor, /Partnerportalen/);
  // The shell dates the latest publication; the package number stays in Admin.
  assert.match(editor, /Dealers och scener/); assert.match(editor, /<b>Publicerat 20 okt\. 2026<\/b>/); assert.doesNotMatch(editor, /Publicering 7/);
  assert.match(render({ initialSnapshot: realSnapshot({ publishedAt: undefined }) }), /<b>Publicerat<\/b>/);
  assert.match(editor, /1 dealer · 1 bakgrund · 2 bordsgrafik/); assert.doesNotMatch(editor, /miljö|revision 7/);
  assert.match(editor, /redaktör/);
  assert.deepEqual(currentLinks(editor), hrefs('overview'));
  assert.equal([...editor.matchAll(/aria-current="page"/g)].length, 1, 'one current menu entry');
  assert.deepEqual(currentLinks(render({ initialView: 'rooms' })), hrefs('rooms'));
  assert.match(editor, /aria-keyshortcuts="Control\+K Meta\+K"/, 'the ⌘K palette is offered in the shell');
  const viewer = render({ initialSnapshot: realSnapshot({ role: { id: 'partner-viewer', label: 'läsare' }, permissions: [...roleOf('partner-viewer').permissions] }) });
  // Every view, Spelare included (an honest empty state until players belong to the company).
  assert.deepEqual(menuOf(viewer), hrefs(...PARTNER_VIEWS));
  assert.match(viewer, /läsare/);
  for (const html of [editor, viewer]) {
    assert.doesNotMatch(html, /Planerat|Spelrum|Miljö|Operatörspersonal|Intern administratör|Nivå 2|Spelbolag|Partnerportal[^e]|kevin-bo/);
    assert.doesNotMatch(html, /href="\/(?:admin|lobby|control|play)(?:\?|\/|")/);
    assert.match(html, /Byt konto/); assert.match(html, /Logga ut/);
  }
  assert.deepEqual(partnerNavigation('sv', ['team.roles.assign']).map(item => item.id), []);
  assert.deepEqual(partnerNavigation('en', ['overview.read', 'team.read']).map(item => item.id), ['overview', 'team', 'help']);
});

test('the menu module names every view once, in both languages, and the room tabs are Admin\'s ids without Bolagets val', () => {
  assert.deepEqual(partnerNavigationItems.map(item => item.id), [...PARTNER_VIEWS]);
  for (const item of partnerNavigationItems) {
    assert.ok(PARTNER_VIEW_PERMISSIONS[item.id], item.id);
    for (const language of ['sv', 'en']) assert.ok(item.label[language] && item.description[language], `${item.id} ${language}`);
    assert.equal(partnerCopy('sv')[item.id], item.label.sv); assert.equal(partnerCopy('en')[item.id], item.label.en);
  }
  assert.deepEqual(partnerRoomTabs.map(tab => tab.id), ['utseende', 'dealer', 'spel', 'tillganglighet', 'historik']);
});

test('a denied view renders the 403 card with role and permission inside the shell, never the view or its data', () => {
  const denied = { view: 'team', permission: 'team.read', role: { id: 'partner-editor', label: 'redaktör' } };
  const html = render({ initialView: 'team', denied, initialSnapshot: realSnapshot({ role: denied.role, permissions: [...roleOf('partner-editor').permissions], view: 'team', denied }) });
  assert.match(html, /role="alert"/); assert.match(html, />403</);
  assert.match(html, /Rollen redaktör får inte se teamet\./); assert.match(html, /<code>team\.read<\/code>/, 'the permission code name sits under Tekniska detaljer');
  assert.match(html, /href="\/partner\/johnsspelbolag"[^>]*>Till översikten</);
  assert.doesNotMatch(html, /data-team="stub"/);
  // The shell stays: company, menu for the role and the role word.
  assert.deepEqual(menuOf(html), hrefs('overview', 'rooms', 'dealers', 'help')); assert.match(html, /Johns Bet/); assert.match(html, /redaktör/);
  const allowed = render({ initialView: 'team' });
  assert.match(allowed, /data-team="stub"/); assert.doesNotMatch(allowed, />403</);
  // A denial for another view than the one shown does not hide the shown view.
  assert.doesNotMatch(render({ initialView: 'overview', denied }), />403</);
});

test('a role without a section sees no such section, never invented rooms or assignment', () => {
  // A role that lacks tables.read or presentations.read gets a snapshot without those sections.
  const narrow = render({ initialSnapshot: realSnapshot({ role: { id: 'overview-only', label: 'Nattskift' }, permissions: ['overview.read'], tables: [], assignment: undefined, presentation: undefined, branding: undefined, reports: undefined }) });
  assert.doesNotMatch(narrow, />Var ni är publicerade<\/h2>|>Dealers och scener<\/h2>|spelbord öppna i lobbyn/);
  assert.doesNotMatch(narrow, /0 av 0/); assert.doesNotMatch(narrow, /Oak|Lounge|Johns bord/);
  assert.deepEqual(menuOf(narrow), hrefs('overview', 'help'));
  const allowed = render({ initialView: 'team' });
  assert.match(allowed, /data-team="stub"/); assert.doesNotMatch(allowed, />403</);
});

test('internal staff get Admin and lobby links; company members do not', () => {
  for (const language of ['sv', 'en']) {
    const staff = render({ user: 'jakob', initialSnapshot: realSnapshot({ accessClass: 'internal-admin', viewer: { user: 'jakob', accessClass: 'internal-admin' }, role: { id: 'internal-admin', label: 'Scoutgamings personal' } }) }, { language });
    assert.match(staff, /href="\/admin"/);
    assert.match(staff, /href="\/lobby\?operator=johnsspelbolag&amp;room=room-john"/);
    assert.match(staff, /Scoutgamings personal/);
    assert.doesNotMatch(staff, /href="\/(?:control|play)"/);
    assert.doesNotMatch(render({}, { language }), /href="\/(?:admin|lobby|control|play)(?:\?|\/|")/);
  }
  const dark = render({}, { language: 'en', theme: 'dark' });
  assert.match(dark, /<[^>]+(?=[^>]*data-surface="partner")(?=[^>]*data-theme="dark")(?=[^>]*lang="en")[^>]*>/);
  assert.match(dark, /Switch account/); assert.match(dark, /Log out/);
  const several = render({ initialSnapshot: realSnapshot({ operators: [realSnapshot().operator, { id: 'amber', slug: 'amber-house', name: 'Amber House' }] }) });
  assert.match(several, /id="partner-operator"/); assert.match(several, /Amber House/);
  assert.doesNotMatch(render({}), /id="partner-operator"/);
});

test('the overview shows real figures from the game journal and says Inte anslutet otherwise', () => {
  const html = render({});
  assert.match(html, /<h1>Översikt<\/h1>/);
  assert.match(textOf(html), /1 av 2 spelbord öppna i lobbyn/);
  assert.match(textOf(html), /12 rundor senaste 7 dagarna/);
  assert.match(html, /600 USD/); assert.match(html, /60 USD/);
  assert.match(html, /href="\/game\?game=blackjack&amp;operator=johnsspelbolag&amp;table=room-john"/);
  assert.match(html, /öppet/); assert.match(html, /pausat/); assert.match(html, /inte i lobbyn/);
  assert.match(html, /PAOW · Casual · engelska/); assert.doesNotMatch(html, /config-3|Johns lane|Johns Bet ·/, 'no technical ids, no scene template names, no repeated company name');
  assert.match(html, /Lounge/); assert.match(html, /Oak, Green felt/);
  assert.match(html, /Allt är publicerat/); assert.match(html, /20 okt\. 2026/);
  // No package number for the company: no Publicerad column, no number on a row, in Väntar or on Dealers och scener.
  assert.doesNotMatch(textOf(html), /[Pp]ublicering \d|publication \d|Senaste publicering: \d/); assert.doesNotMatch(html, /<th>Publicerad<\/th>/);
  assert.match(html, /Rundor och netto per dag/);
  assert.doesNotMatch(html, /Spelkoppling återstår|playersToday|roundsToday|Planerat/);
  const unconnected = render({ initialSnapshot: realSnapshot({ reports: { status: 'not-connected', reason: 'table-missing' }, draft: { revision: 3, basePackageRevision: 7 }, invitations: 2 }) });
  // Only what works: without the aggregate the round and money figures are simply not shown.
  assert.doesNotMatch(unconnected, /rundor senaste 7 dagarna|insatser · 7 d|Rundor och netto per dag/);
  assert.doesNotMatch(unconnected, /shared_table_audit|spelets journal|steg F|O03/i, 'no table names or plan words in user text');
  assert.doesNotMatch(textOf(unconnected), /600 USD|12 rundor/);
  assert.match(unconnected, /Senaste publiceringen/); assert.doesNotMatch(unconnected, /Allt är publicerat/, 'a waiting draft means not everything is out');
  assert.match(unconnected, /Ett sparat utkast väntar/); assert.match(unconnected, /2 inbjudningar väntar på svar/);
  assert.match(unconnected, /href="\/partner\/johnsspelbolag\/rooms"/);
  const withoutRight = render({ initialSnapshot: realSnapshot({ reports: undefined, role: { id: 'partner-editor', label: 'redaktör' }, permissions: [...roleOf('partner-editor').permissions] }) });
  assert.doesNotMatch(withoutRight, /rundor senaste 7 dagarna|reports\.read/);
});

test('the overview offers 30 days only when the aggregate has them, and shows change only against a real period before', () => {
  const html = render({});
  // The fixture carries 30 days: the period choice, the trend in the tiles and the day chart with the latest played day.
  assert.match(html, /<div class="seg" role="group" aria-label="Period">/); assert.match(html, />30 dagar</);
  assert.match(html, /class="ov-spark"/); assert.match(html, /aria-label="Rundor och netto per dag senaste 7 dagarna"/);
  assert.match(html, /<h3 aria-live="polite">onsdag 28 oktober<\/h3>/, 'the latest day with rounds is chosen');
  assert.match(html, /class="link ov-room-row"/); assert.match(html, /<td class="name-cell"><div class="ov-room"><div class="scene-thumb"/);
  // The rounds of the fixture all fall in the last 7 days: the 7 days before are zero, so no percentage is invented.
  assert.doesNotMatch(html, /class="ov-delta"/);
  const reports = realSnapshot().reports;
  assert.equal(reportWidth(reports), 30); assert.equal(reportWidth({ status: 'not-connected' }), 0);
  assert.deepEqual(reportChange(reports, 7, 'USD'), { rounds: null, staked: null, net: null });
  assert.equal(reportChange(reports, 30, 'USD'), null, 'two periods of 30 days are not in a 30-day aggregate');
  // 14 rounds now against 7 before: +100 %. Stakes and net follow the money in the chosen currency.
  const grown = { ...reports, rooms: [{ ...reports.rooms[0], days: days([1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2]) }] };
  assert.deepEqual(reportChange(grown, 7, 'USD'), { rounds: 100, staked: 100, net: 100 });
  const withDelta = render({ initialSnapshot: realSnapshot({ reports: grown }) });
  assert.match(withDelta, /class="ov-delta" data-direction="up" title="mot 7 dagar före"/); assert.match(withDelta, /<b>\+100 %<\/b>/);
  // One day: totals and the tables that played it, most rounds first; staked joins rounds and net per day.
  const key = reports.rooms[0].days.at(-1).day;
  assert.deepEqual(reportDay(reports, key, 'USD'), { day: key, rounds: 1, staked: 50, net: 5, rooms: [{ roomId: 'room-john', rounds: 1, staked: 50, net: 5 }] });
  assert.equal(reportDays(reports, 7, 'USD').at(-1).staked, 50);
  // Without the aggregate there is no period choice and no chart.
  const unconnected = render({ initialSnapshot: realSnapshot({ reports: { status: 'not-connected', reason: 'table-missing' } }) });
  assert.doesNotMatch(unconnected, /aria-label="Period"|class="ov-chart"|class="ov-spark"/);
});

test('Spelare, Rapporter, Integration and Hjälp render honest content without invented numbers', () => {
  const players = render({ initialView: 'players' });
  assert.match(players, /<h1>Spelare<\/h1>/); assert.match(players, /Era spelare visas här när de kopplats till er\./); assert.doesNotMatch(players.slice(players.indexOf('<main')).replace(/<svg[\s\S]*?<\/svg>/g, ''), /<td|preview-area|\d+ USD|\d{4,}|steg F|O03|Det här kommer att visas/);
  const reports = render({ initialView: 'reports' });
  assert.match(reports, /<h1>Rapporter<\/h1>/); assert.match(reports, /Rundor och netto per dag/); assert.match(reports, /600 USD/); assert.match(reports, /540 USD/);
  assert.doesNotMatch(reports, /Publiceringar|revision 6|steg F|Avräkning|Per spelare|spelets journal/, 'no placeholders, publications live in the table history');
  assert.match(reports, /aria-pressed="true"[^>]*>7 dagar/);
  // Two currencies in the period: amounts per currency, never one added-up sum.
  const base = realSnapshot().reports, withAmounts = (room, code) => ({ ...room, days: room.days.map(day => ({ ...day, amounts: day.rounds ? { [code]: { staked: day.staked, returned: day.returned } } : {} })) });
  const mixedRooms = [withAmounts(base.rooms[0], 'USD'), withAmounts({ ...base.rooms[1], rounds: 1, staked: 20, returned: 0, net: 20, days: days([0, 0, 0, 0, 0, 0, 1]).map(day => ({ ...day, staked: day.rounds * 20, returned: 0 })) }, 'EUR')];
  const mixed = render({ initialView: 'reports', initialSnapshot: realSnapshot({ reports: { ...base, currency: null, currencies: ['EUR', 'USD'], rooms: mixedRooms } }) });
  // One currency at a time: a switch at the top, the largest currency first, never a mixed line or a sum.
  assert.match(mixed, /aria-pressed="true"[^>]*>USD</); assert.match(mixed, /aria-pressed="false"[^>]*>EUR</);
  assert.match(mixed, /600 USD/); assert.doesNotMatch(mixed, /20 EUR · 600 USD|· \d+ EUR|620/);
  // The read window did not reach the whole period: Rapporter and Översikt both say so, naming the row count only then.
  const cut = { ...base, truncated: true, seqWindow: 100000 };
  for (const view of ['reports', 'overview']) {
    const html = render({ initialView: view, initialSnapshot: realSnapshot({ reports: cut }) });
    assert.match(html, /role="status"[^>]*>Perioden är längre än vad som kunde läsas nu/, view);
    assert.doesNotMatch(render({ initialView: view }), /Perioden är längre/, view + ' without truncation');
  }
  assert.match(render({ initialView: 'reports', initialSnapshot: realSnapshot({ reports: { ...cut, seqWindow: undefined } }) }), /Perioden är längre än vad som kunde läsas nu/);
  const noReports = render({ initialView: 'reports', initialSnapshot: realSnapshot({ reports: { status: 'not-connected', reason: 'read-failed' } }) });
  assert.match(noReports, /Siffror för rundor och insatser finns inte här ännu\./); assert.doesNotMatch(noReports, /600 USD|540 USD/);
  const integration = render({ initialView: 'integration' });
  assert.match(integration, /<h1>Integration<\/h1>/); assert.match(integration, /<code>\/game\?operator=johnsspelbolag<\/code>/);
  assert.match(integration, /Er nyckel hanteras av Scoutgaming/); assert.doesNotMatch(integration, /api_keys|steg F|O03|Spelarkonton för den här operatören|\/admin\/admin\/players/);
  // Nyckel→bolag: with integrations.read the server sends the company's own keys, masked.
  const own = realSnapshot().operator.id, key = (id, extra) => ({ id, operatorId: own, name: `Nyckel ${id}`, status: 'active', scopes: ['launch', 'play'],
    walletConfigured: false, createdAt: '2026-10-28T08:00:00.000Z', lastUsed: null, revokedAt: null, ...extra });
  const keyed = render({ initialView: 'integration', initialSnapshot: realSnapshot({ apiKeys: { status: 'connected', keys: [key('live'),
    key('old', { status: 'revoked', revokedAt: '2026-10-29T09:00:00.000Z' })] } }) });
  assert.match(keyed, /<h2>.*API-nycklar<\/h2>/); assert.match(keyed, /1 aktiv/); assert.match(keyed, /Nyckel live/); assert.match(keyed, /rättigheter launch, play · skapad 28 okt/);
  assert.match(keyed, /inte använd ännu/); assert.match(keyed, /återkallad 29 okt/); assert.match(keyed, /ck_live_••••/);
  assert.match(keyed, /Nyckel och hemlighet visas aldrig här/); assert.doesNotMatch(keyed, /Er nyckel hanteras av Scoutgaming|cs_/);
  for (const [apiKeys, text] of [[{ status: 'pending', keys: [] }, /Era nycklar visas här när Scoutgaming har knutit dem till bolaget/],
    [{ status: 'connected', keys: [] }, /Ni har ingen nyckel ännu/], [{ status: 'not-connected', reason: 'read-failed', keys: [] }, /Nycklarna kunde inte läsas just nu/]]) {
    assert.match(render({ initialView: 'integration', initialSnapshot: realSnapshot({ apiKeys }) }), text, apiKeys.status);
  }
  assert.throws(() => render({ initialView: 'integration', initialSnapshot: realSnapshot({ apiKeys: { status: 'connected', keys: [key('foreign', { operatorId: 'another-company' })] } }) }), /fel bolagskontext/);
  const help = render({ initialView: 'help' });
  assert.match(help, /<h1>Hjälp och kontakt<\/h1>/); assert.match(help, /Begär material/);
  assert.match(help, /href="mailto:\?subject=Beg%C3%A4ran%20om%20material%20fr%C3%A5n%20Johns%20Bet/);
  assert.match(help, /Rollen administratör får/); assert.match(help, /Bestäms av Scoutgaming/);
  // Hjälp lists the role's menu from the same module as the shell, with each entry's description.
  for (const item of partnerNavigation('sv', PARTNER_PERMISSIONS)) assert.ok(help.includes(`<dt>${item.label}</dt><dd>${item.description}</dd>`), item.id);
  const editorHelp = render({ initialView: 'help', initialSnapshot: realSnapshot({ role: { id: 'partner-editor', label: 'redaktör' }, permissions: [...roleOf('partner-editor').permissions], view: 'help' }) });
  for (const item of partnerNavigationItems) assert.equal(editorHelp.includes(`<dd>${item.description.sv}</dd>`), ['overview', 'rooms', 'dealers', 'help'].includes(item.id), item.id);
  // "Önska bakgrund" is only a request by e-mail to Scoutgaming; nothing enters the package from here.
  assert.match(help, /<option value="background-wish" selected="">Önska bakgrund<\/option>/); assert.match(help, /Beskriv bakgrunden/);
  assert.match(help, /Scoutgaming tar fram förslag och lägger det godkända bland det ni får använda/); assert.match(help, /href="mailto:\?subject=[^"]*%C3%96nska%20bakgrund/);
  assert.doesNotMatch(help, /steg C|steg F|O03/);
});

test('Dealers lists the assigned dealers with the tables they stand at, and says honestly when there are none', () => {
  const html = render({ initialView: 'dealers' });
  assert.match(html, /<h1>Dealers<\/h1>/); assert.match(html, /<div class="eyebrow">Johns Bet<\/div>/, 'the page template: eyebrow, title, intro, actions');
  assert.match(html, /aria-label="PAOW"/);
  // Both tables seat PAOW: each is a link to the table, with its state in words.
  assert.match(html, /href="\/partner\/johnsspelbolag\/rooms\?room=room-john"[^>]*>Johns bord</); assert.match(html, />VIP-bordet</);
  assert.match(textOf(html), /Johns bord öppet/); assert.match(textOf(html), /VIP-bordet pausat/);
  // A paused table opens its card under Spelbord too, where the company may open it again.
  assert.match(html, /href="\/partner\/johnsspelbolag\/rooms\?room=room-vip"[^>]*>VIP-bordet</);
  const archived = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ tables: [...realSnapshot().tables, { ...realSnapshot().tables[1], id: 'room-old', name: 'Gamla bordet', state: 'archived', status: 'archived' }] }) });
  assert.doesNotMatch(archived, /Gamla bordet/, 'archived tables are not listed, as under Spelbord');
  // "Begär annan dealer" opens Hjälp och kontakt with that request chosen; no lime button on a read view.
  assert.match(html, /<a href="\/partner\/johnsspelbolag\/help\?begar=dealer" class="btn">/);
  assert.doesNotMatch(html.slice(html.indexOf('<main')), /class="btn primary"/);
  assert.doesNotMatch(html, /Popularitet|Omsättning|Lägg till i mitt paket|Illustration|kommer snart/i, 'no figures or catalogue the data does not have');
  // Without tables.read the snapshot has no tables: the card says nothing about where the dealer stands.
  const noTables = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ permissions: PARTNER_PERMISSIONS.filter(permission => permission !== 'tables.read'), tables: [] }) });
  assert.match(noTables, /aria-label="PAOW"/); assert.doesNotMatch(noTables, /Inte vid något spelbord|room-john/);
  const free = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ tables: [] }) });
  assert.match(free, /Inte vid något spelbord\. Välj dealern på spelbordet under Spelbord\./);
  // A reader cannot change the dealer, so the card does not send them there.
  const reader = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ tables: [], role: { id: 'partner-viewer', label: 'läsare' }, permissions: [...roleOf('partner-viewer').permissions] }) });
  assert.match(reader, /Inte vid något spelbord\./); assert.doesNotMatch(reader, /Välj dealern under/);
  const none = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ assignment: { ...realSnapshot().assignment, dealers: [] } }) });
  assert.match(none, /Inga dealers ännu/); assert.doesNotMatch(none, /aria-label="PAOW"/);
  // The card shows the dealer's lobby still from the company's own package, at the lobby's public address, only when an
  // open table offers the dealer (the engine serves it without sign-in only then); otherwise the scene or the plate.
  const still = '11111111-2222-4333-8444-555555555555', portraitSrc = `src="/api/presentation/layers/johnsspelbolag/${still}"`;
  const presentation = (role = 'portrait') => ({ schemaVersion: 3, lanes: [], assets: [{ id: still, role, label: 'Lobbybild', contentType: 'image/png' }],
    registeredDealers: [{ id: 'paow', label: 'PAOW', lobby: { still, loop: null, source: { id: '00000000-0000-4000-8000-000000000000', sha256: 'a'.repeat(64) } } }] });
  const pictured = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ presentation: presentation() }) });
  assert.ok(pictured.includes(portraitSrc), 'the lobby still is on the card'); assert.match(pictured, /class="scene-thumb dealer-portrait dealer-media"/);
  assert.ok(!render({ initialView: 'dealers', initialSnapshot: realSnapshot({ presentation: presentation(), tables: [] }) }).includes('/api/presentation/layers/'), 'no open table: no picture request');
  assert.ok(!render({ initialView: 'dealers', initialSnapshot: realSnapshot({ presentation: presentation(), tables: [realSnapshot().tables[1]] }) }).includes('/api/presentation/layers/'), 'a paused table does not offer the dealer in the lobby');
  assert.ok(!render({ initialView: 'dealers', initialSnapshot: realSnapshot({ presentation: presentation('background') }) }).includes('/api/presentation/layers/'), 'only a lobby still, never another material');
  // The menu counts the assigned dealers like the tables.
  assert.match(html, /href="\/partner\/johnsspelbolag\/dealers"[^>]*>[\s\S]*?<span class="count">1<\/span>/);
  const denied = { view: 'dealers', permission: 'presentations.read', role: { id: 'overview-only', label: 'Nattskift' } };
  const refused = render({ initialView: 'dealers', denied, initialSnapshot: realSnapshot({ role: denied.role, permissions: ['overview.read'], view: 'dealers', denied, assignment: undefined }) });
  assert.match(refused, />403</); assert.doesNotMatch(refused, /aria-label="PAOW"/);
  assert.deepEqual(menuOf(refused), hrefs('overview', 'help'));
});

test('the dealer card asks for the lobby loop only under the still\'s conditions, and only on hover', () => {
  const { partnerDealerMedia } = jsxRequire(sourceUrl)('./views/dealers.jsx');
  const still = '11111111-2222-4333-8444-555555555555', loop = '22222222-3333-4444-8555-666666666666';
  const snapshot = ({ stillRole = 'portrait', loopRole = 'portrait', loopType = 'video/mp4', lobbyLoop = loop, slug = 'johnsspelbolag' } = {}) => ({
    operator: { slug }, presentation: { assets: [{ id: still, role: stillRole, contentType: 'image/png' }, { id: loop, role: loopRole, contentType: loopType }],
      registeredDealers: [{ id: 'paow', lobby: { still, loop: lobbyLoop, source: { id: '00000000-0000-4000-8000-000000000000', sha256: 'a'.repeat(64) } } }] } });
  const layer = id => `/api/presentation/layers/johnsspelbolag/${id}`;
  // At an open table: the still and the silent lobby loop, both at the lobby's public address.
  assert.deepEqual(partnerDealerMedia(snapshot(), 'paow', true), { still: layer(still), loop: layer(loop) });
  // No open table, no still or a still that is not a lobby picture: neither the still nor the loop.
  assert.equal(partnerDealerMedia(snapshot(), 'paow', false), null);
  assert.equal(partnerDealerMedia(snapshot({ stillRole: 'background' }), 'paow', true), null);
  assert.equal(partnerDealerMedia(snapshot({ slug: '' }), 'paow', true), null);
  assert.equal(partnerDealerMedia(snapshot(), 'someone-else', true), null);
  // A loop that is not a lobby clip, or none at all: the still alone.
  for (const options of [{ loopRole: 'background' }, { loopType: 'image/png' }, { lobbyLoop: null }])
    assert.deepEqual(partnerDealerMedia(snapshot(options), 'paow', true), { still: layer(still), loop: null }, JSON.stringify(options));
  // The page never requests the loop on load: the video exists only after the pointer rests on the card.
  const html = render({ initialView: 'dealers', initialSnapshot: realSnapshot({ presentation: { schemaVersion: 3, lanes: [], ...snapshot().presentation } }) });
  assert.ok(html.includes(layer(still))); assert.ok(!html.includes(loop), 'no loop address in the first markup'); assert.doesNotMatch(html, /<video/);
});

test('the dealer loop plays only with a fine pointer that can hover, never with reduced motion or saved data', () => {
  const { dealerLoopAllowed } = jsxRequire(new URL('../../components/portal/dealer-media.tsx', import.meta.url))('./dealer-media.tsx');
  const view = ({ pointer = true, calm = false, saveData = false } = {}) => ({ navigator: { connection: { saveData } },
    matchMedia: query => ({ matches: query.includes('reduced-motion') ? calm : pointer }) });
  assert.equal(dealerLoopAllowed(view()), true);
  assert.equal(dealerLoopAllowed(view({ pointer: false })), false, 'a phone gets the still');
  assert.equal(dealerLoopAllowed(view({ calm: true })), false, 'reduced motion gets the still');
  assert.equal(dealerLoopAllowed(view({ saveData: true })), false, 'saved data gets the still');
  assert.equal(dealerLoopAllowed(undefined), false, 'no window (server rendering): nothing plays');
});

test('Hjälp opens with the request another view asked for, and the table tabs say Materialval', () => {
  const asked = render({ initialView: 'help' }, {});
  assert.match(asked, /<option value="background-wish" selected="">/);
  const { PartnerOperatorView } = components();
  const runtime = createPartnerWorkspaceContext(validatePartnerSnapshot(realSnapshot({ view: 'help' })), { surface: 'partner', user: 'john-admin' });
  const dealer = renderToStaticMarkup(React.createElement(PartnerOperatorView, { runtime, view: 'help', requestKind: 'dealer', copy: partnerCopy('sv'), language: 'sv', user: 'john-admin' }));
  assert.match(dealer, /<option value="dealer" selected="">En annan dealer<\/option>/);
  const unknown = renderToStaticMarkup(React.createElement(PartnerOperatorView, { runtime, view: 'help', requestKind: 'nope', copy: partnerCopy('sv'), language: 'sv', user: 'john-admin' }));
  assert.match(unknown, /<option value="background-wish" selected="">/);
  assert.equal(partnerRoomTabs.find(tab => tab.id === 'utseende')?.label, 'Materialval');
  assert.deepEqual(partnerNavigationItems.map(item => item.label.sv), ['Översikt', 'Spelbord', 'Dealers', 'Spelare', 'Rapporter', 'Team', 'Integration', 'Hjälp och kontakt']);
});

test('shell strings exist in both languages and the snapshot validator rejects fixtures and foreign resources', () => {
  const sv = partnerCopy('sv'), en = partnerCopy('en');
  assert.deepEqual(Object.keys(sv), Object.keys(en));
  for (const copy of [sv, en]) for (const [key, value] of Object.entries(copy)) assert.ok(typeof value === 'string' && value, key);
  assert.equal(partnerCopy('unsupported'), sv);
  assert.throws(() => validatePartnerSnapshot({ ...realSnapshot(), preview: true }));
  assert.throws(() => validatePartnerSnapshot({ ...realSnapshot(), operators: [] }));
  for (const key of ['tables', 'team']) {
    assert.throws(() => validatePartnerSnapshot({ ...realSnapshot(), [key]: [{ id: 'foreign', operatorId: 'other' }] }), key);
    assert.throws(() => validatePartnerSnapshot({ ...realSnapshot(), [key]: null }), key);
  }
  assert.throws(() => createPartnerWorkspaceContext(realSnapshot(), { surface: 'internal', user: 'john-admin' }));
  assert.throws(() => createPartnerWorkspaceContext({ ...realSnapshot(), viewer: { user: 'someone-else' } }, { surface: 'partner', user: 'john-admin' }));
  assert.equal(operatorPackageRevision(realSnapshot()), '7');
  assert.throws(() => render({ initialSnapshot: { ...realSnapshot(), preview: true } }), /verklig partnerarbetsyta/);
});

function harness(language = 'sv') {
  const slots = []; let cursor = 0;
  const hooks = { ...React,
    useState: value => { const index = cursor++; if (!(index in slots)) slots[index] = typeof value === 'function' ? value() : value; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }]; },
    useRef: value => { const index = cursor++; if (!(index in slots)) slots[index] = { current: value }; return slots[index]; },
    useMemo: work => work(), useCallback: work => work, useEffect: () => {} };
  return { hooks, reset: () => { cursor = 0; }, module: components({ language, hooks }) };
}

test('a verified own-company saved receipt updates the package view and clears the waiting draft without replacing team or rooms', () => {
  const { module, reset } = harness();
  const snapshot = realSnapshot({ team: [{ id: 'staff', operatorId: 'john' }], draft: { revision: 2, basePackageRevision: 7 } });
  const props = { surface: 'partner', initialSnapshot: snapshot, apiBase: '/admin-app/api/partner/snapshot', user: 'john-admin', initialView: 'rooms' };
  const session = module.PartnerOperatorWorkspace(props).type;
  const walk = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(walk)];
  const view = () => { reset(); return walk(session(props)).find(node => node.type?.name === 'PartnerOperatorView'); };
  const before = view().props.runtime.snapshot;
  const lane = defaultPresentationLane('astrid'); lane.dealers = ['astrid', 'vera']; lane.layers.dealer.allowed = ['astrid', 'vera'];
  const receipt = { operatorId: 'john', packageRevision: 8, draftRevision: 3, draft: null, branding: { lane: lane.id, dealer: 'vera' }, presentation: { schemaVersion: 1, projectRevision: 'frozen-r1', lanes: [lane], assets: [] } };
  view().props.onAppearanceSaved({ ...receipt, operatorId: 'other' }); assert.deepEqual(view().props.runtime.snapshot, before);
  view().props.onAppearanceSaved(receipt); const after = view().props.runtime.snapshot;
  assert.equal(after.packageRevision, '8'); assert.equal(after.operator.packageRevision, '8'); assert.equal(after.branding.dealer, 'vera'); assert.equal(after.presentation, receipt.presentation); assert.equal(after.presentations, undefined); assert.equal(after.draft, null);
  assert.deepEqual(after.team, before.team); assert.deepEqual(after.tables, before.tables); assert.deepEqual(after.operators, before.operators);
  view().props.onAppearanceSaved({ ...receipt, packageRevision: 7, branding: { dealer: 'astrid' } }); assert.deepEqual(view().props.runtime.snapshot, after);
});

test('the room editor keeps its element identity across menu and history view changes', () => {
  const slots = []; let cursor = 0;
  const hooks = { ...React, useState: value => { const index = cursor++; if (!(index in slots)) slots[index] = typeof value === 'function' ? value() : value; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }]; }, useEffect: callback => callback() };
  const module = components({ hooks });
  const roomSelection = { roomId: 'room-john', unavailable: false }, onRoomSelectionChange = () => {};
  const runtime = createPartnerWorkspaceContext(realSnapshot(), { surface: 'partner', user: 'john-admin', notify() {} });
  const base = { runtime, copy: partnerCopy('sv'), apiBase: '/api/partner', language: 'sv', roomSelection, onRoomSelectionChange, user: 'john-admin' };
  const render = view => { cursor = 0; return module.PartnerOperatorView({ ...base, view }); };
  const room = tree => tree.props.children[0];
  const first = room(render('rooms')), away = room(render('overview')), back = room(render('rooms'));
  assert.equal(first.props.hidden, false); assert.equal(away.props.hidden, true); assert.equal(back.props.hidden, false);
  assert.equal(first.type, away.type); assert.equal(first.props.children.type, away.props.children.type);
  assert.equal(away.props.children.props.active, false); assert.equal(back.props.children.props.active, true);
  assert.equal(back.props.children.props.selection, roomSelection); assert.equal(back.props.children.props.onSelectionChange, onRoomSelectionChange);
});

test('overview and Ekonomi markup are stable across server time zones', () => {
  const previous = process.env.TZ;
  const draw = () => ['overview', 'reports'].map(initialView => render({ initialView })).join('');
  try { process.env.TZ = 'UTC'; const utc = draw(); process.env.TZ = 'Europe/Stockholm'; assert.equal(draw(), utc); }
  finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});
