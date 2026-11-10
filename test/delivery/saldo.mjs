import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSaldo, collectKeys, fmt, loadSources, maskEmail, parseArgs, renderText, runSaldo, shortId } from '../../tools/saldo.mjs';

// No network: fetch is a fake. Key values are built at run time and must never appear in the output.
const secret = label => `fixture-${label}-${randomUUID()}`;
const blobToken = storeId => ['vercel', 'blob', 'rw', storeId, randomUUID().replaceAll('-', '')].join('_');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
const manifest = { stores: [{ storeId: 'store_MainStore1234', store: 'scoutgaming-main-media', tokenVariable: 'BLOB_READ_WRITE_TOKEN', environment: 'Produktion' }] };
const NOW = Date.parse('2026-11-10T20:00:00Z');
const EMAILS = ['testkonto.ett@example.com', 'testkonto.tva@example.org', 'vercel.person@example.net', 'neon.person@example.com'];
const source = (label, values, readers = null) => ({ label, readers, values: new Map(Object.entries(values)) });

function keys() {
  return {
    RUNPOD_API_KEY_JAKOB_PRIVAT: secret('runpod-jakob'), RUNPOD_API_KEY: secret('runpod-kevin'), ELEVENLABS_API_KEY: secret('eleven'),
    OPENAI_API_KEY: secret('openai'), RUNWAY_API_KEY: secret('runway'), DID_API_KEY: secret('did'), VERCEL_TOKEN_SCOUTGAMING: secret('vercel'),
    RENDER_API_KEY: secret('render'), NEON_API_KEY: secret('neon'), BLOB_READ_WRITE_TOKEN: blobToken('MainStore1234'),
    SCOUTGAMING_MAIN_APP_URL: 'postgresql://user@host/db', JAKOB_ADMIN_LOGIN_PW: secret('login'),
  };
}

// One fake per provider; overrides replace a provider's answer by URL fragment.
function providers(values, overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET' });
    for (const [fragment, answer] of Object.entries(overrides)) if (url.includes(fragment)) return answer(url, init);
    const auth = init.headers?.Authorization;
    if (url === 'https://api.runpod.io/graphql') {
      const jakob = auth === `Bearer ${values.RUNPOD_API_KEY_JAKOB_PRIVAT}`;
      const query = JSON.parse(init.body).query;
      if (/currentSpendPerHr/.test(query)) return json({ data: { myself: { currentSpendPerHr: jakob ? 0.25 : 0 } } });
      return json({ data: { myself: { id: jakob ? 'user_AbCdEfGh12345678' : 'zz99yy88xx77ww66', email: jakob ? EMAILS[0] : EMAILS[1], clientBalance: jakob ? 14.02 : 3.5 } } });
    }
    if (url.startsWith('https://api.runpod.io/v2/serverless')) {
      const jakob = auth === `Bearer ${values.RUNPOD_API_KEY_JAKOB_PRIVAT}`;
      return json({ endpoints: jakob
        ? [{ id: 'ep1', name: 'scoutgaming-moving-maud', workers: { min: 0, max: 1 }, env: { KEY: values.ELEVENLABS_API_KEY } }, { id: 'ep2', name: 'scoutgaming-moving-vera', workers: { min: 1, max: 1 } }]
        : [{ id: 'ep3', name: 'kevin-old', workers: { min: 0, max: 2 } }], pagination: { hasNextPage: false } });
    }
    if (url === 'https://api.elevenlabs.io/v1/user') return json({ user_id: 'elUser0099887766', xi_api_key: values.ELEVENLABS_API_KEY, first_name: 'Hemlig',
      subscription: { tier: 'creator', status: 'active', character_count: 60_000, character_limit: 100_000, next_character_count_reset_unix: Date.parse('2026-11-28T00:00:00Z') / 1000 } });
    if (url === 'https://api.elevenlabs.io/v1/voices') return json({ voices: [{ name: 'Vera', category: 'cloned' }, { name: 'Maud', category: 'professional' }, { name: 'Rachel', category: 'premade' }] });
    if (url.startsWith('https://api.elevenlabs.io/v1/usage/character-stats')) return json({ time: [1, 2, 3], usage: { All: [7000, 0, 7000] } });
    if (url === 'https://api.openai.com/v1/models') return json({ data: [{ id: 'a' }, { id: 'b' }] }, 200, { 'openai-organization': 'org-AbCdEfGhIjKl', 'openai-project': 'proj_ZyXwVuTsRq' });
    if (url === 'https://api.dev.runwayml.com/v1/organization') return json({ creditBalance: 12_345, tier: { maxMonthlyCreditSpend: 100_000 } });
    if (url === 'https://api.dev.runwayml.com/v1/organization/usage') return json({ results: [{ date: '2026-11-09', usedCredits: [{ model: 'gen4_turbo', amount: 500 }, { model: 'gen4_image', amount: 200 }] }] });
    if (url === 'https://api.d-id.com/credits') return json({ credits: [{ owner_id: 'google-oauth2|1234567890', expire_at: '2026-12-01T00:00:00Z' }], remaining: 40, total: 100 });
    if (url === 'https://api.vercel.com/v2/user') return json({ user: { email: EMAILS[2], billing: { plan: 'hobby' } } });
    if (url.startsWith('https://api.vercel.com/v2/teams')) return json({ teams: [{ name: 'Scoutgaming', slug: 'scoutgaming', billing: { plan: 'pro' } }] });
    if (url.startsWith('https://api.render.com/v1/owners')) return json([{ owner: { type: 'team', name: 'Scoutgaming', email: EMAILS[2] } }, { owner: { type: 'user', name: 'Hemlig Person', email: EMAILS[3] } }]);
    if (url === 'https://console.neon.tech/api/v2/users/me') return json({ email: EMAILS[3], plan: 'launch' });
    if (url.startsWith('https://console.neon.tech/api/v2/projects')) return json({ projects: [{ name: 'croupier-production' }, { name: 'scoutgaming-preview' }] });
    if (url === 'https://console.neon.tech/api/v2/users/me/organizations') return json({ organizations: [{ name: 'Scoutgaming', plan: 'scale' }] });
    if (url.startsWith('https://vercel.com/api/blob')) return json({ blobs: [{ pathname: 'x' }] });
    return json({}, 500);
  };
  return { fetchImpl, calls };
}

async function run(values, { overrides, argv = [] } = {}) {
  const { fetchImpl, calls } = providers(values, overrides);
  const lines = [];
  const report = await runSaldo(argv, { fetchImpl, sources: [source('.env.local', values)], out: line => lines.push(line), now: () => NOW, manifest });
  return { report, text: lines.join('\n'), calls };
}
const account = (report, name) => report.accounts.find(a => a.names.includes(name));

test('maskering: e-post som ja***@gm***.com, id:n till 8 tecken, svenska tal', () => {
  assert.equal(maskEmail('jane.doe@gmail.com'), 'ja***@gm***.com');
  assert.equal(maskEmail('Jo@Example.co.uk'), 'j***@ex***.uk');
  assert.equal(maskEmail('a@b.se'), 'a***@b***.se');
  assert.equal(maskEmail('inte en adress'), null);
  assert.equal(maskEmail(null), null);
  assert.equal(shortId('user_AbCdEfGh12345678'), 'user_AbCdEfGh');
  assert.equal(shortId('zz99yy88xx77ww66'), 'zz99yy88');
  assert.equal(shortId(''), null);
  assert.equal(fmt(12345.678, 2), '12 345,68');
  assert.equal(fmt(-0.001, 2), '0,00');
  assert.equal(fmt(null), '?');
});

test('alla leverantörer läses: konto, saldo, takt och användning per nyckel; avslutskod 0', async () => {
  const values = keys();
  const { report, text, calls } = await run(values);
  assert.equal(report.exitCode, 0, JSON.stringify(report.unreadable));
  assert.deepEqual(report.accounts.map(a => a.providerId), ['runpod', 'runpod', 'elevenlabs', 'openai', 'runway', 'd-id', 'vercel', 'render', 'neon', 'blob']);
  assert.ok(report.accounts.every(a => a.status === 'OK'));
  const jakob = account(report, 'RUNPOD_API_KEY_JAKOB_PRIVAT');
  assert.equal(jakob.account, 'te***@ex***.com, id user_AbCdEfGh');
  assert.equal(jakob.balance, '14,02 USD');
  assert.match(jakob.rate, /^0,250 USD per timme just nu; saldot räcker cirka 2,3 dagar/);
  assert.match(jakob.notes[0], /Endpoints: 2, varav 1 med workersMin över 0 \(kostar hela tiden: scoutgaming-moving-vera\)/);
  assert.match(jakob.use, /bär produktionens rörliga tal/);
  assert.match(account(report, 'RUNPOD_API_KEY').use, /Kevins konto/);
  const eleven = account(report, 'ELEVENLABS_API_KEY');
  assert.equal(eleven.account, 'id elUser00, nivå creator, egna röster: Maud, Vera');
  assert.equal(eleven.balance, '40 000 av 100 000 tecken kvar (40 %), 60 000 använda; nollställs 2026-11-28');
  assert.match(eleven.rate, /^2 000 tecken per dag senaste 7 dagarna; kvoten räcker cirka 20 dagar/);
  assert.match(account(report, 'OPENAI_API_KEY').balance, /inget saldo-API för vanliga nycklar/);
  assert.match(account(report, 'OPENAI_API_KEY').account, /organisation org-AbCdEfGh, projekt proj_ZyXwVuTs, nyckeln fungerar \(2 modeller\)/);
  assert.equal(account(report, 'RUNWAY_API_KEY').balance, '12 345 krediter (123,45 USD)');
  assert.match(account(report, 'RUNWAY_API_KEY').rate, /^100 krediter per dag/);
  assert.match(account(report, 'DID_API_KEY').balance, /^40 av 100 krediter kvar; gäller till 2026-12-01/);
  assert.equal(account(report, 'VERCEL_TOKEN_SCOUTGAMING').account, 've***@ex***.net, plan hobby');
  assert.deepEqual(account(report, 'VERCEL_TOKEN_SCOUTGAMING').notes, ['Team: Scoutgaming (pro).']);
  assert.equal(account(report, 'RENDER_API_KEY').account, 'arbetsyta Scoutgaming, användare ne***@ex***.com');
  assert.match(account(report, 'NEON_API_KEY').notes.join(' '), /Organisationer: Scoutgaming \(scale\)\. Projekt: croupier-production, scoutgaming-preview\./);
  assert.equal(account(report, 'BLOB_READ_WRITE_TOKEN').account, 'lager store_MainStor (scoutgaming-main-media, Produktion)');
  assert.equal(account(report, 'BLOB_READ_WRITE_TOKEN').balance, null, 'Blob, Vercel, Render och Neon visar bara konto och plan');
  assert.deepEqual(report.warnings, []);
  assert.match(text, /^RunPod: RUNPOD_API_KEY_JAKOB_PRIVAT \(\.env\.local\)$/m);
  assert.match(text, /^ {2}Kvot: 40 000 av 100 000 tecken kvar/m);
  assert.match(text, /Sammanfattning: 10 konton lästa, 0 OLÄST, 0 med lågt saldo\. Inga nycklar skrevs ut\.$/);
  // Only reads: GET everywhere except RunPod's GraphQL query and Runway's usage query.
  for (const call of calls.filter(c => c.method !== 'GET')) assert.match(call.url, /^https:\/\/api\.runpod\.io\/graphql$|^https:\/\/api\.dev\.runwayml\.com\/v1\/organization\/usage$/);
  assert.ok(!calls.some(c => /postgres|login/i.test(c.url)), 'databasadresser och inloggningar provas inte');
});

test('lågt saldo: RunPod under 10 USD bara på kontot som bär produktionen, ElevenLabs under 10 % av kvoten', async () => {
  const values = keys();
  const graphql = (url, init) => {
    const jakob = init.headers.Authorization === `Bearer ${values.RUNPOD_API_KEY_JAKOB_PRIVAT}`;
    if (/currentSpendPerHr/.test(JSON.parse(init.body).query)) return json({ data: { myself: { currentSpendPerHr: 0 } } });
    return json({ data: { myself: { id: 'u1', email: EMAILS[0], clientBalance: jakob ? 9.5 : 2 } } });
  };
  const user = () => json({ user_id: 'u2', subscription: { tier: 'creator', character_count: 95_500, character_limit: 100_000 } });
  const { report, text } = await run(values, { overrides: { 'api.runpod.io/graphql': graphql, 'elevenlabs.io/v1/user': user } });
  assert.equal(report.exitCode, 0, 'lågt saldo ändrar inte avslutskoden');
  assert.deepEqual(report.warnings.filter(w => w.category === 'lågt saldo').map(w => w.detail), [
    'RunPod (RUNPOD_API_KEY_JAKOB_PRIVAT): saldot 9,50 USD är under 10 USD på kontot som bär produktionen',
    'ElevenLabs (ELEVENLABS_API_KEY): 4,5 % av kvoten kvar (4 500 tecken), under 10 %',
  ]);
  assert.match(text, /\nVarningar\n {2}LÅGT SALDO RunPod \(RUNPOD_API_KEY_JAKOB_PRIVAT\)/);
  assert.equal(report.summary.low, 2);
  // Above 10 USD but emptied within a day at the current cost: warned too, on the production account only.
  const burning = buildSaldo([{ providerId: 'runpod', names: ['RUNPOD_API_KEY_JAKOB_PRIVAT'], sources: [], production: true, data: { balance: 14, spendPerHr: 1.2, endpoints: [] } },
    { providerId: 'runpod', names: ['RUNPOD_API_KEY'], sources: [], data: { balance: 14, spendPerHr: 1.2, endpoints: [] } }]);
  assert.deepEqual(burning.warnings.map(w => w.detail), [
    'RunPod (RUNPOD_API_KEY_JAKOB_PRIVAT): saldot 14,00 USD räcker cirka 12 timmar med nuvarande kostnad 1,200 USD per timme på kontot som bär produktionen']);
  assert.match(burning.accounts[0].rate, /; saldot räcker cirka 12 timmar i den takten$/);
  // At exactly the thresholds there is no warning.
  const pure = buildSaldo([{ providerId: 'runpod', names: ['RUNPOD_API_KEY_JAKOB_PRIVAT'], sources: [], production: true, data: { balance: 10 } },
    { providerId: 'elevenlabs', names: ['ELEVENLABS_API_KEY'], sources: [], data: { used: 90, limit: 100 } }]);
  assert.deepEqual(pure.warnings.filter(w => w.category === 'lågt saldo'), []);
});

test('en leverantör som svarar 401 blir OLÄST med skälet, fäller inte de andra och ger avslutskod 2', async () => {
  const values = keys();
  const { report, text } = await run(values, { overrides: { 'api.openai.com/v1/models': () => json({ error: { message: `bad key ${values.OPENAI_API_KEY}` } }, 401) } });
  assert.equal(report.exitCode, 2);
  const openai = account(report, 'OPENAI_API_KEY');
  assert.deepEqual([openai.status, openai.reason], ['OLÄST', 'HTTP 401']);
  assert.deepEqual(report.unreadable, [{ source: 'OpenAI (OPENAI_API_KEY)', reason: 'HTTP 401' }]);
  assert.equal(report.accounts.filter(a => a.status === 'OK').length, 9);
  assert.match(text, /^OpenAI: OPENAI_API_KEY \(\.env\.local\) {2}OLÄST\n {2}Används till: .*\n {2}OLÄST: HTTP 401$/m);
  assert.match(text, /Kunde inte läsas: OpenAI \(OPENAI_API_KEY\) \(HTTP 401\)\.$/);
  // A network failure and a restricted ElevenLabs key are reasons too, never texts from the provider.
  const offline = await run(values, { overrides: { 'api.render.com': () => { throw new TypeError('fetch failed'); }, 'elevenlabs.io/v1/user': () => json({ detail: { status: 'missing_permissions', message: values.ELEVENLABS_API_KEY } }, 401) } });
  assert.equal(account(offline.report, 'RENDER_API_KEY').reason, 'nätfel');
  // The restricted ElevenLabs key: the quota is OLÄST, but the account's own voices still say which account it is.
  const restricted = account(offline.report, 'ELEVENLABS_API_KEY');
  assert.deepEqual([restricted.status, restricted.reason, restricted.account], ['OLÄST', 'nyckeln saknar rättigheten user_read', 'egna röster: Maud, Vera']);
  assert.match(offline.text, /^ElevenLabs: ELEVENLABS_API_KEY \(\.env\.local\) {2}OLÄST\n.*\n {2}OLÄST: nyckeln saknar rättigheten user_read\n {2}Konto: egna röster: Maud, Vera\n {2}Kvot: går inte att läsa/m);
  assert.ok(!offline.calls.some(c => c.url.includes('character-stats')), 'utan user_read läses ingen förbrukning');
  assert.equal(offline.report.exitCode, 2);
});

test('ingen nyckel, hel e-postadress eller leverantörstext i utskriften, varken text eller JSON', async () => {
  const values = keys();
  for (const overrides of [{}, { 'api.openai.com/v1/models': () => json({ error: { message: values.OPENAI_API_KEY } }, 401) }]) {
    for (const argv of [[], ['--json']]) {
      const { text } = await run(values, { overrides, argv });
      for (const [name, value] of Object.entries(values)) assert.ok(!text.includes(value), `läcker ${name}`);
      for (const email of EMAILS) assert.ok(!text.includes(email), `hel e-post ${email}`);
      assert.ok(!text.includes('Hemlig'), 'förnamn och personnamn skrivs inte ut');
      assert.ok(!text.includes('AbCdEfGh12345678') && !text.includes('google-oauth2|1234567890'), 'id:n kortas');
    }
  }
});

test('partiella fel: endpoints och kostnad per timme som inte går att läsa ger en anteckning, inte OLÄST', async () => {
  const values = keys();
  const graphql = (url, init) => (/currentSpendPerHr/.test(JSON.parse(init.body).query)
    ? json({ errors: [{ message: 'Cannot query field' }] }, 400) : json({ data: { myself: { id: 'u1', email: EMAILS[0], clientBalance: 20 } } }));
  const { report } = await run(values, { overrides: { 'api.runpod.io/graphql': graphql, 'api.runpod.io/v2/serverless': () => json({}, 503), 'elevenlabs.io/v1/voices': () => json({}, 500) } });
  assert.equal(report.exitCode, 0);
  const jakob = account(report, 'RUNPOD_API_KEY_JAKOB_PRIVAT');
  assert.equal(jakob.status, 'OK');
  assert.equal(jakob.rate, 'kostnaden per timme kunde inte läsas');
  assert.deepEqual(jakob.notes, ['Endpoints: kunde inte läsas (HTTP 503)']);
  assert.equal(account(report, 'ELEVENLABS_API_KEY').account, 'id elUser00, nivå creator');
  assert.deepEqual(report.warnings.filter(w => w.category === 'delvis oläst').map(w => w.detail), [
    'RunPod (RUNPOD_API_KEY): endpoints kunde inte läsas', 'RunPod (RUNPOD_API_KEY_JAKOB_PRIVAT): endpoints kunde inte läsas', 'ElevenLabs (ELEVENLABS_API_KEY): rösterna kunde inte läsas']);
});

test('OpenAI: en admin-nyckel läser kostnaden, 401/403 betyder att den inte går att läsa med nyckeln', async () => {
  const admin = ['sk', 'admin', randomUUID()].join('-');
  const values = { OPENAI_API_KEY: admin };
  const costs = () => json({ data: [{ results: [{ amount: { value: 1.5, currency: 'usd' } }] }, { results: [{ amount: { value: 2 } }] }] });
  const read = await run(values, { overrides: { 'organization/costs': costs } });
  assert.equal(account(read.report, 'OPENAI_API_KEY').rate, '0,50 USD per dag senaste 7 dagarna (3,50 USD totalt)');
  const denied = await run(values, { overrides: { 'organization/costs': () => json({}, 403) } });
  assert.equal(account(denied.report, 'OPENAI_API_KEY').status, 'OK', 'nyckeln fungerar för modellistan');
  assert.equal(account(denied.report, 'OPENAI_API_KEY').rate, 'går inte att läsa med den här nyckeln (HTTP 403)');
  const dead = await run(values, { overrides: { 'organization/costs': () => json({}, 401), 'v1/models': () => json({}, 401) } });
  assert.equal(account(dead.report, 'OPENAI_API_KEY').status, 'OLÄST');
  assert.ok(!read.calls.some(c => c.url.includes('organization/costs') && c.method !== 'GET'));
  const plainKey = await run({ OPENAI_API_KEY: secret('plain') });
  assert.ok(!plainKey.calls.some(c => c.url.includes('organization/costs')), 'en vanlig nyckel provar ingen admin-väg');
});

test('nycklarna: samma värde läses en gång, okända namn hoppas över, Dealer Factorys fil beskrivs med sina läsare', () => {
  const shared = secret('eleven'), other = secret('eleven-2'), runpod = secret('runpod');
  const entries = collectKeys([
    source('.env.local', { ELEVENLABS_API_KEY: shared, RUNPOD_API_KEY_JAKOB_PRIVAT: runpod, EMPTY_KEY: '', RANDOM_SETTING: 'x', MOVING_CALLBACK_ORIGIN: 'https://x' }),
    source('services/studio-worker/dealer-factory/.env', { ELEVENLABS_API_KEY: other }, 'Dealer Factorys talkommandon'),
    source('processmiljön', { RUNPOD_API_KEY: runpod }),
  ]);
  assert.deepEqual(entries.map(e => [e.providerId, e.names, e.sources]), [
    ['elevenlabs', ['ELEVENLABS_API_KEY'], ['.env.local']],
    ['runpod', ['RUNPOD_API_KEY_JAKOB_PRIVAT', 'RUNPOD_API_KEY'], ['.env.local', 'processmiljön']],
    ['elevenlabs', ['ELEVENLABS_API_KEY'], ['services/studio-worker/dealer-factory/.env']],
  ]);
  assert.match(entries[0].use, /Maud, Vera/);
  assert.equal(entries[2].use, 'läses av Dealer Factorys talkommandon');
  assert.equal(entries[1].production, true);
  // OPENCLAW_MODEL_API_KEY is OpenAI only without its own base URL (env-ping's rule).
  assert.deepEqual(collectKeys([source('.env', { OPENCLAW_MODEL_API_KEY: secret('m'), OPENCLAW_MODEL_BASE_URL: 'https://other' })]), []);
});

test('--env-file: en fil som inte kan läsas är OLÄST; parseArgs nekar okända flaggor', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'saldo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'prov.env');
  writeFileSync(file, `RUNWAY_API_KEY=${secret('runway')}\nNOT_A_KEY=1\n`);
  const loaded = loadSources({ envFiles: [file, join(dir, 'saknas.env')], processEnv: { RUNPOD_API_KEY: secret('ignored') }, roots: { main: dir } });
  assert.deepEqual(loaded.sources.map(s => [s.label, [...s.values.keys()].sort()]), [['prov.env', ['NOT_A_KEY', 'RUNWAY_API_KEY']]], 'med --env-file läses inte processmiljön');
  assert.deepEqual(loaded.errors, [{ source: 'saknas.env', reason: 'filen kunde inte läsas' }]);
  const report = buildSaldo([], { fileErrors: loaded.errors });
  assert.equal(report.exitCode, 2);
  assert.match(renderText(report), /Ingen nyckel med ett konto att läsa hittades\.[\s\S]*Kunde inte läsas: saknas\.env \(filen kunde inte läsas\)/);
  assert.deepEqual(parseArgs(['--json', '--env-file', 'a.env', '--env-file', 'b.env']), { json: true, envFiles: ['a.env', 'b.env'] });
  assert.throws(() => parseArgs(['--apply']), /Användning/);
  assert.throws(() => parseArgs(['--env-file']), /Användning/);
});
