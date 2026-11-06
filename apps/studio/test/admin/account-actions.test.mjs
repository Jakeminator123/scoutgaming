import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { accountCommand, INVITE_REFUSED, inviteBody, inviteProblem, mailNotice, newPlayerBody, newPlayerProblem, passwordProblem, playerStateAction, reasonProblem, REMOVE_REFUSED } from '../../components/admin/account-actions.mjs';
import * as accounts from '../../components/admin/admin-accounts.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const good = { username: 'anna.b', name: 'Anna B', password: 'x'.repeat(12), repeat: 'x'.repeat(12), currency: 'SEK' };

test('en begäran går till Admins API som JSON, och bara ett bekräftat svar räknas', async () => {
  const calls = [];
  const fetchImpl = answer => async (url, init) => { calls.push({ url, init }); return answer; };
  assert.deepEqual(await accountCommand('players/status', { playerId: 'p', status: 'blocked', reason: 'Test' }, fetchImpl(reply(200, { ok: true }))), { ok: true });
  assert.match(calls[0].url, /\/api\/admin\/players\/status$/);
  assert.deepEqual([calls[0].init.method, calls[0].init.credentials, calls[0].init.redirect], ['POST', 'same-origin', 'error']);
  assert.deepEqual(JSON.parse(calls[0].init.body), { playerId: 'p', status: 'blocked', reason: 'Test' });
  await assert.rejects(accountCommand('players/create', {}, fetchImpl(reply(409, {}))), /upptaget/);
  await assert.rejects(accountCommand('players/create', {}, fetchImpl(reply(403, {}))), /behörighet/);
  await assert.rejects(accountCommand('players/create', {}, fetchImpl(reply(422, {}))), /Kontrollera fälten/);
  for (const uncertain of [reply(503, {}), reply(200, { ok: false }), reply(200, null)]) await assert.rejects(accountCommand('players/password', {}, fetchImpl(uncertain)), /kontrollera kontot innan du försöker igen/);
  await assert.rejects(accountCommand('players/password', {}, async () => { throw Error('nät'); }), /kontrollera kontot innan du försöker igen/, 'ett svar som inte kom fram kan ha gått igenom');
});

test('felmeddelandet nämner aldrig det som skickades', async () => {
  const secret = 'z'.repeat(16);
  for (const answer of [reply(422, { error: secret }), reply(500, { message: secret })]) {
    await assert.rejects(accountCommand('players/password', { playerId: 'p', password: secret, reason: 'x' }, async () => answer), error => !error.message.includes(secret));
  }
});

test('ny spelare: namn, visningsnamn och lösenord prövas innan något skickas', () => {
  assert.equal(newPlayerProblem(good), '');
  assert.match(newPlayerProblem({ ...good, username: 'Anna' }), /Inloggningsnamnet/);
  assert.match(newPlayerProblem({ ...good, username: 'ab' }), /Inloggningsnamnet/);
  assert.match(newPlayerProblem({ ...good, name: '  ' }), /visningsnamn/);
  const short = 'k'.repeat(4);
  assert.match(newPlayerProblem({ ...good, password: short, repeat: short }), /12–128/);
  assert.match(newPlayerProblem({ ...good, repeat: 'y'.repeat(12) }), /inte lika/);
  assert.deepEqual(newPlayerBody({ ...good, name: ' Anna B ' }), { username: 'anna.b', name: 'Anna B', password: 'x'.repeat(12), currency: 'SEK', reason: 'Skapad i Admin' }, 'upprepningen skickas aldrig');
});

test('lösenord och orsak har serverns gränser', () => {
  assert.equal(passwordProblem('a'.repeat(12), 'a'.repeat(12)), '');
  assert.match(passwordProblem('a'.repeat(129), 'a'.repeat(129)), /12–128/);
  const broken = ['rad', 'brytning-här'].join('\n');
  assert.match(passwordProblem(broken, broken), /tecken som inte går/);
  assert.equal(reasonProblem(' Spelaren bad om det '), '');
  assert.match(reasonProblem('   '), /orsak/);
  assert.match(reasonProblem('x'.repeat(501)), /orsak/);
});

test('ett aktivt konto spärras, ett spärrat öppnas och ett stängt har ingen åtgärd', () => {
  assert.deepEqual([playerStateAction('active').status, playerStateAction('blocked').status], ['blocked', 'active']);
  assert.equal(playerStateAction('closed'), null);
  assert.equal(playerStateAction('constructor'), null);
});

// Sidan som servern ritar den, med åtgärderna utbytta.
async function page(payload) {
  const seen = { actions: [], create: 0 };
  const overrides = { '@/components/portal/ui': jsxRequire(import.meta.url)('../../components/portal/ui.tsx'), '@/components/admin/admin-accounts.mjs': accounts, '@/components/admin/admin-overview.css': {},
    '@/components/admin/admin-tabs': jsxRequire(import.meta.url)('../../components/admin/admin-tabs.tsx'), '@/components/admin/admin-search': { AdminSearch: () => React.createElement('i') },
    '@/components/admin/account-tools': { NewPlayerButton: () => { seen.create += 1; return React.createElement('i'); }, PlayerActions: props => { seen.actions.push(props); return React.createElement('i'); } },
    '@/lib/admin-pages': { adminSession: async () => ({}) }, '@/lib/admin-reads': { readAdminApi: async () => payload, tryAdminRead: async (route, read) => read() } };
  const Page = jsxRequire(import.meta.url, overrides)('../../app/admin/ny/accounts/page.tsx').default;
  return { html: renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) })), seen };
}
const players = [{ id: 'p-1', name: 'Åsa', balance: 10, currency: 'SEK', status: 'active', passwordChangeAllowed: true }, { id: 'p-2', name: 'Bo', balance: 5, currency: 'EUR', status: 'closed' }];

test('varje rad får sina åtgärder med kontots läge, och Ny spelare är sidans knapp', async () => {
  const { html, seen } = await page({ administration: true, players });
  assert.equal(seen.create, 1);
  assert.deepEqual(seen.actions, [{ playerId: 'p-1', name: 'Åsa', status: 'active', passwordAllowed: true }, { playerId: 'p-2', name: 'Bo', status: 'closed', passwordAllowed: false }]);
  assert.doesNotMatch(html, /ändringar görs i gamla Admin/);
});

test('utan kontohantering från servern visas inga åtgärder alls', async () => {
  const { seen } = await page({ players });
  assert.deepEqual([seen.create, seen.actions.length], [0, 0]);
});

test('åtgärderna själva ritas: knapparna för ett aktivt konto, och inget för ett stängt', () => {
  const tools = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/account-tools.tsx');
  const active = renderToStaticMarkup(React.createElement(tools.PlayerActions, { playerId: 'p', name: 'Åsa', status: 'active', passwordAllowed: true }));
  assert.match(active, />Spärra</); assert.match(active, />Byt lösenord</);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(tools.PlayerActions, { playerId: 'p', name: 'Åsa', status: 'blocked', passwordAllowed: false })), /Byt lösenord/);
  assert.equal(renderToStaticMarkup(React.createElement(tools.PlayerActions, { playerId: 'p', name: 'Bo', status: 'closed', passwordAllowed: true })), '');
  assert.match(renderToStaticMarkup(React.createElement(tools.NewPlayerButton)), />Ny spelare</);
});

test('personal: e-posten prövas, behörigheten är alltid administratör och åtgärdens egna nej sägs i klartext', async () => {
  assert.equal(inviteProblem(' Anna@Example.test '), '');
  for (const bad of ['', 'anna', 'anna@', 'a b@example.test', 'x'.repeat(250) + '@a.se']) assert.match(inviteProblem(bad), /giltig e-postadress/, bad);
  assert.deepEqual(inviteBody(' Anna@Example.test '), { email: 'anna@example.test', role: 'admin' });
  const refuse = status => async () => reply(status, {});
  await assert.rejects(accountCommand('users/invite', {}, refuse(404), INVITE_REFUSED), /e-post för Admin är inställd/);
  await assert.rejects(accountCommand('users/invite', {}, refuse(409), INVITE_REFUSED), /redan ett konto/);
  await assert.rejects(accountCommand('users/remove', {}, refuse(409), REMOVE_REFUSED), /sista administratören/);
  await assert.rejects(accountCommand('users/remove', {}, refuse(403), REMOVE_REFUSED), /ditt eget konto/);
  await assert.rejects(accountCommand('users/remove', {}, refuse(401), REMOVE_REFUSED), /Logga in igen/, 'utan egen mening gäller den allmänna');
  assert.deepEqual([mailNotice({ ok: true, emailSent: true }, 'ja', 'nej'), mailNotice({ ok: true, emailSent: false }, 'ja', 'nej'), mailNotice({ ok: true }, 'ja', 'nej')], ['ja', 'nej', 'nej'], 'bara ett uttryckligt ja räknas som skickat');
});

test('Personal ritas med åtgärder per rad, och det egna kontot pekas ut', async () => {
  const seen = { rows: [], invite: 0 };
  const overrides = { '@/components/portal/ui': jsxRequire(import.meta.url)('../../components/portal/ui.tsx'), '@/components/admin/admin-accounts.mjs': accounts, '@/components/admin/admin-overview.css': {},
    '@/components/admin/admin-overview.mjs': await import('../../components/admin/admin-overview.mjs'), '@/components/admin/admin-tabs': jsxRequire(import.meta.url)('../../components/admin/admin-tabs.tsx'),
    '@/components/admin/account-tools': { InviteStaffButton: () => { seen.invite += 1; return React.createElement('i'); }, StaffActions: props => { seen.rows.push(props); return React.createElement('i'); } },
    '@/lib/admin-pages': { adminSession: async () => ({ session: { user: 'jakob' } }) },
    '@/lib/admin-reads': { readAdminApi: async () => ({ users: [{ username: 'jakob', email: 'hemlig@example.test', active: 1 }, { username: 'ny@example.test', active: 0 }] }), tryAdminRead: async (route, read) => read() } };
  const Page = jsxRequire(import.meta.url, overrides)('../../app/admin/ny/accounts/personal/page.tsx').default;
  const html = renderToStaticMarkup(await Page());
  assert.equal(seen.invite, 1);
  assert.deepEqual(seen.rows, [{ username: 'jakob', active: true, self: true }, { username: 'ny@example.test', active: false, self: false }]);
  assert.match(html, /Ditt konto/); assert.doesNotMatch(html, /hemlig@example\.test/, 'e-posten ur svaret når aldrig sidan'); assert.doesNotMatch(html, /gamla Admin/);
});

test('personalens åtgärder ritas: det egna kontot har ingen Ta bort', () => {
  const tools = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/account-tools.tsx');
  const other = renderToStaticMarkup(React.createElement(tools.StaffActions, { username: 'ny@example.test', active: false, self: false }));
  assert.match(other, />Skicka inbjudan igen</); assert.match(other, />Ta bort</);
  const mine = renderToStaticMarkup(React.createElement(tools.StaffActions, { username: 'jakob', active: true, self: true }));
  assert.match(mine, />Skicka lösenordsmejl</); assert.doesNotMatch(mine, />Ta bort</);
  assert.match(renderToStaticMarkup(React.createElement(tools.InviteStaffButton)), />Bjud in</);
});
