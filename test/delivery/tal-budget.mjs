import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MOVING_PROVIDER_BUDGET_MAX_MICRO_USD, movingSpeechCostPolicy, validMovingBudgetAmendment } from '../../services/game/speech/moving/moving-speech-budget.mjs';
import { createSpeechJournal } from '../../services/game/speech/postgres-speech-journal.mjs';
import { movingEndpointRegistration } from '../../packages/studio-registry/server/moving-speech-registration.mjs';
import { loadPGlite, PGLITE_QUERY_OPTIONS } from '../fixtures/pglite-pool.mjs';
import { CONFIRMATION, DRY_RUN_DECISION, applyAmendment, parseArgs, parseUsd, runTalBudget } from '../../tools/tal-budget.mjs';

// Påhittade värden. Inget nät och ingen extern databas: klienten, RunPod, Render och journalen är attrapper. Värdena byggs
// vid körning ur delar, så att ingen hel nyckel- eller adressform står i filen (en hemlighetsskanner läser den som en
// riktig, som för saldo.mjs provnycklar).
const SECRETS = [['rp', 'SECRET', 'runpod', 'value'].join('_'), ['rnd', 'SECRET', 'render'].join('_'),
  ['postgres:', '', [['user', ['pw', 'SECRET'].join('_')].join(':'), 'host'].join('@'), 'db'].join('/')];
// Beslutsreferensen byggs också ur delar: den är ingen hemlighet, men en skanner läser en lång literal bredvid
// authorizationId som en.
const DECISION = ['jakob', 'chat', '20261110', 'hoj', 'talbudgeten'].join('-');
const VALUES = { RUNPOD_API_KEY_JAKOB_PRIVAT: SECRETS[0], RENDER_API_KEY: SECRETS[1], SCOUTGAMING_MAIN_APP_URL: SECRETS[2] };
const REGISTRY = { services: { engine: { id: 'srv-engine', role: 'engine', production: true } } };
const ENVIRONMENTS = { environments: [{ id: 'main', scope: { environmentId: 'production', workspaceId: 'croupier' } }] };
const POLICY = movingSpeechCostPolicy({});
const NOW = Date.parse('2026-11-10T23:30:00Z');
const UUIDS = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
const WRITE = /\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|TRUNCATE)\b/i;
const profile = (dealerId, endpointId) => ({ id: dealerId, label: dealerId, dealerId, endpointId, releaseDigest: 'a1'.repeat(32), bankHash: 'document' });
const health = ({ running = 0, inProgress = 0, inQueue = 0 } = {}) => ({ jobs: { completed: 44, failed: 0, inProgress, inQueue, retried: 0 },
  workers: { idle: 0, initializing: 0, ready: 0, running, throttled: 1, unhealthy: 0 } });

/** Produktionens läge 10 november 23:30Z, avrundat: Maud 54 försök 4,578647 USD, Vera 24 försök 2,793433 USD. */
function world() {
  return {
    nowMs: NOW, openSessions: 0, gpu: 17822080, fullfile: 0, spendUsd: 12.746991, spendStatus: 200,
    health: { bo8xu23swg5cmr: health(), '1pt07624s5iqfg': health() },
    bindings: [
      { environment_id: 'production', budget_id: 'maud-test-20261017', count: '54', workspaces: '1', workspace_id: 'croupier', used: '4578647', binding_limit: '13200000', last_at_ms: String(NOW - 18000000), open: '0' },
      { environment_id: 'production', budget_id: 'vera-v1-test-20261017', count: '24', workspaces: '1', workspace_id: 'croupier', used: '2793433', binding_limit: '13200000', last_at_ms: String(NOW - 1500000), open: '0' },
    ],
    amendments: [], sql: [], calls: [],
  };
}

function fakeClient(state) {
  const answer = (text, values = []) => {
    const tag = /\/\* ([a-z-]+:[a-z_]+) \*\//.exec(text)?.[1];
    switch (tag) {
      case 'tal-budget:clock': return [{ now_ms: String(state.nowMs) }];
      case 'tal-budget:amendments_ready': case 'moving-budget-settle:amendments_ready': return [{ present: true }];
      case 'tal-budget:budgets': return state.bindings;
      case 'tal-budget:amendments': return state.amendments;
      case 'tal-budget:totals': return [{ gpu: String(state.gpu), fullfile: String(state.fullfile), open_sessions: String(state.openSessions) }];
      case 'tal-budget:endpoint': return [{ endpoint_id: values[1] === 'vera-v1-test-20261017' ? '1pt07624s5iqfg' : 'bo8xu23swg5cmr' }];
      case 'moving-budget-settle:rows': case 'moving-budget-settle:amendments': return [];
      case 'tal-budget:project':
        if (state.projectFails) throw Object.assign(new Error('permission denied for table documents'), { code: '42501' });
        state.projectScope = values;
        return state.project ? [{ value: state.project }] : [];
      default: return [];
    }
  };
  return { query: async (text, values) => {
    state.sql.push(text);
    // readBackFails: the connection breaks after the journal has been called (the read-back).
    if (state.readBackFails && state.calls.length && text.includes('tal-budget:budgets')) throw Object.assign(new Error('Connection terminated'), { code: 'ECONNRESET' });
    return { rows: answer(text, values) };
  }, end: async () => { state.ended = true; } };
}

function fakeFetch(state) {
  return async url => {
    if (url.includes('api.render.com')) return Response.json({ key: 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES',
      value: JSON.stringify([profile('maud', 'bo8xu23swg5cmr'), profile('vera-v1', '1pt07624s5iqfg')]) });
    const endpoint = /api\.runpod\.ai\/v2\/([^/]+)\/health$/.exec(url)?.[1];
    if (endpoint) return state.health[endpoint] ? Response.json(state.health[endpoint]) : new Response('{}', { status: 404 });
    if (url.includes('/v2/billing/serverless')) return state.spendStatus === 200
      ? Response.json({ metadata: { query: { endTime: '2026-11-11T00:00:00Z' }, totals: { totalAmount: state.spendUsd } }, records: [{ totalAmount: state.spendUsd }] })
      : new Response('{}', { status: state.spendStatus });
    return new Response('{}', { status: 500 });
  };
}

/** A journal that validates like the real one would accept and records every call; the read-back then sees the amendment. */
function fakeJournal(state, { refuse = null } = {}) {
  return async ({ environmentId }) => ({
    async authorizeMovingBudgetAmendment(args) {
      state.calls.push({ environmentId, ...structuredClone(args) });
      if (refuse) throw Object.assign(new Error(refuse), { code: refuse });
      const { amendment } = args;
      state.amendments.push({ environment_id: environmentId, workspace_id: args.scope.workspaceId, budget_id: amendment.budgetId, amendment_id: amendment.amendmentId,
        previous_limit: String(amendment.expectedLimitMicroUsd), budget_limit: String(amendment.newLimitMicroUsd), reserved_before: String(amendment.expectedReservedMicroUsd),
        created_at_ms: String(state.nowMs + 1000), amendment });
      return { amendmentId: amendment.amendmentId, budgetId: amendment.budgetId, totalBudgetMicroUsd: amendment.newLimitMicroUsd, alreadyApplied: false };
    },
  });
}

async function run(argv, state, extra = {}) {
  const lines = [];
  let ids = 0;
  const report = await runTalBudget(argv, { values: VALUES, fetchImpl: fakeFetch(state), connect: async () => fakeClient(state), journalFactory: fakeJournal(state, extra),
    out: line => lines.push(line), registry: REGISTRY, environments: ENVIRONMENTS, newId: () => UUIDS[ids++ % UUIDS.length], policy: POLICY });
  const text = lines.join('\n');
  for (const secret of SECRETS) assert.ok(!text.includes(secret), 'inga nycklar eller adresser i utskriften');
  return { report, text };
}
const readOnly = state => {
  assert.ok(!state.sql.some(text => WRITE.test(text)), 'bara läsande SQL');
  assert.ok(state.sql.includes('BEGIN READ ONLY'));
};
const statusOf = (report, id) => report.checks.filter(item => item.check === id).map(item => item.status);

test('belopp och argument: USD med högst sex decimaler, --apply kräver miljö och beslut', () => {
  assert.equal(parseUsd('60'), 60000000);
  assert.equal(parseUsd('60.5'), 60500000);
  assert.equal(parseUsd('0.000001'), 1);
  for (const bad of ['', '0', '-1', '1e3', '60,5', '60.0000001', '012', 'abc', '10000']) assert.equal(parseUsd(bad), null, bad);
  assert.deepEqual(parseArgs([]), { raise: null, to: null, apply: false, environment: null, global: null, authorization: null, actor: 'Jakob', json: false, envFile: null });
  assert.equal(parseArgs(['--raise', 'vera-v1', '--to', '60']).to, 60000000);
  for (const argv of [['--raise', 'maud'], ['--to', '60'], ['--raise', 'Maud', '--to', '60'], ['--raise', 'maud', '--to', '60', '--apply'],
    ['--raise', 'maud', '--to', '60', '--apply', '--environment', 'production'], ['--raise', 'maud', '--to', '60', '--apply', '--beslut', 'jakob-x'],
    ['--raise', 'maud', '--to', '60', '--apply', '--dry-run', '--environment', 'production', '--beslut', 'jakob-x'], ['--apply'], ['--global', '250'], ['--okänd']])
    assert.throws(() => parseArgs(argv), error => error.usage === true, JSON.stringify(argv));
});

test('listan: en rad per dealerbudget med använt, tak, kvar, försök, senast och tillägg; bara läsning', async () => {
  const state = world();
  const { report, text } = await run([], state);
  assert.equal(report.exitCode, 0);
  readOnly(state);
  assert.equal(state.ended, true);
  assert.match(text, /production {3}maud-test-20261017 +54 +0 +4\.58 +13\.20 +8\.62 +2026-11-10 18:30 +inga/);
  assert.match(text, /vera-v1-test-20261017 +24 +0 +2\.79 +13\.20 +10\.41/);
  assert.deepEqual(report.budgets.map(item => [item.budgetId, item.ceiling, item.ceilingSource]), [['maud-test-20261017', 13200000, 'bindings'], ['vera-v1-test-20261017', 13200000, 'bindings']]);
});

test('torrkörning: skriver inget, visar varje fält med underlag och varje villkor, avslutskod 0', async () => {
  const state = world();
  const { report, text } = await run(['--raise', 'maud', '--to', '60'], state);
  assert.equal(report.status, 'ready');
  assert.equal(report.exitCode, 0);
  readOnly(state);
  assert.equal(state.calls.length, 0, 'journalen anropas inte i en torrkörning');
  const amendment = report.amendment;
  assert.equal(validMovingBudgetAmendment(amendment), true);
  assert.deepEqual({ ...amendment, evidenceSha256: 'x' }, { amendmentId: UUIDS[0], budgetId: 'maud-test-20261017', actor: 'Jakob', authorizationId: DRY_RUN_DECISION,
    evidenceSha256: 'x', observedAtMs: NOW, expectedLimitMicroUsd: 13200000, expectedReservedMicroUsd: 4578647, expectedReservationCount: 54,
    newLimitMicroUsd: 60000000, globalLimitMicroUsd: MOVING_PROVIDER_BUDGET_MAX_MICRO_USD, providerSpentMicroUsd: 12746991,
    // Journalens reservationer i miljön plus Veras outnyttjade tak (13,20 − 2,793433).
    otherReservedMicroUsd: 17822080 + 10406567, windowReserveMicroUsd: 60000000 - 4578647 });
  assert.match(amendment.evidenceSha256, /^[a-f0-9]{64}$/);
  for (const id of ['budget', 'mål', 'session', 'worker', 'färskt', 'summa', 'giltigt']) assert.deepEqual(statusOf(report, id), ['OK'], id);
  for (const field of ['expectedLimitMicroUsd', 'providerSpentMicroUsd', 'otherReservedMicroUsd', 'windowReserveMicroUsd', 'globalLimitMicroUsd']) assert.match(text, new RegExp(`  ${field} +\\d+ \\(`));
  assert.match(text, /Leverantören 12\.75 \+ behållet 28\.23 \+ fönstret 55\.42 = 96\.40 USD ≤ providertaket 250\.00 USD/);
  assert.match(text, /node tools\/tal-budget\.mjs --raise maud --to 60 --apply --environment production --beslut <beslut>/);
});

test('--apply anropar journalen exakt en gång med ett giltigt tillägg och läser tillbaka taket; samma körning igen ger alreadyApplied', async () => {
  const state = world();
  const argv = ['--raise', 'maud', '--to', '60', '--apply', '--environment', 'production', '--beslut', DECISION];
  const { report, text } = await run(argv, state);
  assert.equal(report.exitCode, 0, text);
  assert.equal(report.status, 'applied');
  assert.equal(state.calls.length, 1);
  const [call] = state.calls;
  assert.equal(call.confirmation, CONFIRMATION);
  assert.deepEqual(call.scope, { environment: 'production', workspaceId: 'croupier' });
  assert.deepEqual(call.workerState, { workers: 0, busy: 0, available: 0 });
  assert.equal(validMovingBudgetAmendment(call.amendment), true);
  assert.equal(call.amendment.authorizationId, DECISION);
  assert.equal(call.amendment.newLimitMicroUsd, 60000000);
  assert.ok(!state.sql.some(text => WRITE.test(text)), 'verktyget skriver bara genom journalen');
  assert.match(text, /Tillbakaläst: taket 60\.00 USD \(tillägg\), använt 4\.58 USD i 54 försök/);
  assert.deepEqual(report.readBack, { ceilingMicroUsd: 60000000, ceilingSource: 'amendment', usedMicroUsd: 4578647, count: 54 });

  const again = await run(argv, state);
  assert.equal(again.report.status, 'alreadyApplied');
  assert.equal(again.report.exitCode, 0);
  assert.equal(state.calls.length, 1, 'ingen andra höjning');
  assert.match(again.text, /Redan verkställt \(alreadyApplied\): tillägget 11111111-1111-4111-8111-111111111111 .* höjde taket 13\.20 → 60\.00 USD/);
  // Ett lägre mål efter höjningen är en vägran, aldrig en sänkning.
  const lower = await run(['--raise', 'maud', '--to', '50'], state);
  assert.equal(lower.report.exitCode, 1);
  assert.deepEqual(statusOf(lower.report, 'mål'), ['NEJ']);
  // Veras tillägg räknar nu Mauds nya fönster som behållet.
  const vera = await run(['--raise', 'vera-v1', '--to', '60'], state);
  assert.equal(vera.report.exitCode, 0);
  assert.equal(vera.report.amendment.otherReservedMicroUsd, 17822080 + (60000000 - 4578647));
  assert.match(vera.text, /= 143\.20 USD ≤ providertaket 250\.00 USD/);
});

test('en öppen session eller en worker som inte är dränerad hindrar, även med --apply: avslutskod 1 och inget anrop', async () => {
  const apply = ['--apply', '--environment', 'production', '--beslut', 'jakob-x'];
  const open = world();
  open.openSessions = 1;
  const busy = await run(['--raise', 'maud', '--to', '60', ...apply], open);
  assert.equal(busy.report.exitCode, 1);
  assert.deepEqual(statusOf(busy.report, 'session'), ['NEJ']);
  assert.equal(open.calls.length, 0);
  assert.match(busy.text, /1 villkor hindrar \(NEJ\)\. Inget skrivs/);

  const warm = world();
  warm.health['1pt07624s5iqfg'] = health({ running: 1 });
  const notDrained = await run(['--raise', 'vera-v1', '--to', '60', ...apply], warm);
  assert.equal(notDrained.report.exitCode, 1);
  assert.deepEqual(statusOf(notDrained.report, 'worker'), ['NEJ']);
  assert.match(notDrained.text, /1pt07624s5iqfg \(driftprofilen och journalens senaste försök\) är inte dränerad: running 1/);
  assert.equal(warm.calls.length, 0);
  const queued = world();
  queued.health.bo8xu23swg5cmr = health({ inQueue: 1 });
  assert.equal((await run(['--raise', 'maud', '--to', '60'], queued)).report.exitCode, 1, 'ett köat jobb är inte dränerat');
});

test('ett belopp över invarianterna: NEJ med högsta tak som ryms; över 150 USD är det journalens tekniska tak', async () => {
  const state = world();
  state.spendUsd = 200;
  const over = await run(['--raise', 'maud', '--to', '60'], state);
  assert.equal(over.report.exitCode, 1);
  assert.deepEqual(statusOf(over.report, 'summa'), ['NEJ']);
  assert.deepEqual(statusOf(over.report, 'giltigt'), ['NEJ'], 'validMovingBudgetAmendment nekar samma summa');
  // 250 − 200 − 28,228647 + 4,578647 = 26,35 USD.
  assert.equal(over.report.maxTargetMicroUsd, 26350000);
  assert.match(over.text, /Högsta tak som ryms nu: 26\.35 USD/);
  const fits = await run(['--raise', 'maud', '--to', '26.35'], state);
  assert.equal(fits.report.exitCode, 0);
  assert.equal(validMovingBudgetAmendment(fits.report.amendment), true);
  const tooHigh = await run(['--raise', 'maud', '--to', '151'], world());
  assert.equal(tooHigh.report.exitCode, 1);
  assert.deepEqual(statusOf(tooHigh.report, 'mål'), ['NEJ']);
  assert.equal(state.calls.length, 0);
});

test('journalen nekar efter läsningen: avslutskod 1 och taket läses tillbaka oförändrat; oläsbar leverantör ger avslutskod 2', async () => {
  const state = world();
  const refused = await run(['--raise', 'maud', '--to', '60', '--apply', '--environment', 'production', '--beslut', 'jakob-x'], state,
    { refuse: 'generated_speech_budget_amendment_conflict' });
  assert.equal(refused.report.exitCode, 1);
  assert.equal(state.calls.length, 1);
  assert.match(refused.text, /Journalen svarade generated_speech_budget_amendment_conflict: budgeten ändrades efter läsningen/);
  assert.match(refused.text, /Tillbakaläst: taket 13\.20 USD \(bindningarnas tak\)/);

  // The journal wrote, then the read-back failed: never "nothing written", and the plan is still printed.
  const broken = world();
  broken.readBackFails = true;
  const unverified = await run(['--raise', 'maud', '--to', '60', '--apply', '--environment', 'production', '--beslut', 'jakob-x'], broken);
  assert.equal(broken.calls.length, 1);
  assert.equal(unverified.report.exitCode, 2);
  assert.equal(unverified.report.status, 'unverified');
  assert.doesNotMatch(unverified.text, /Inget skrevs/);
  assert.match(unverified.text, /Tillägget fält för fält/);
  assert.match(unverified.text, /Skrivet: tillägget 11111111-1111-4111-8111-111111111111, taket 60\.00 USD\./);
  assert.match(unverified.text, /Tillbakaläsningen misslyckades \(läsningen avbröts\): tillägget kan vara skrivet\. Kör node tools\/tal-budget\.mjs --environment production/);

  const unreadable = world();
  unreadable.spendStatus = 503;
  const noSpend = await run(['--raise', 'maud', '--to', '60', '--apply', '--environment', 'production', '--beslut', 'jakob-x'], unreadable);
  assert.equal(noSpend.report.exitCode, 2);
  assert.deepEqual(statusOf(noSpend.report, 'leverantör'), ['OLÄST']);
  assert.equal(noSpend.report.amendment, null, 'inget tillägg utan leverantörens kostnad');
  assert.equal(unreadable.calls.length, 0);
});

// GPU-platsen läses som i tal-status och motorn (movingSpeechEndpointId): raden i projektet först, variabeln som reserv.
// Variabeln på croupier-v3 har maud → bo8xu23swg5cmr och vera-v1 → 1pt07624s5iqfg (fakeFetch).
const ROW_ENDPOINT = ['aaaaaaaa', '1111'].join('');
const placeOf = report => ({ endpoint: report.evidence.provider.profileEndpoint, source: report.evidence.provider.profileSource,
  health: report.evidence.provider.health.map(item => [item.endpointId, item.sources]) });

test('GPU-platsen: raden i projektet går före variabeln, en dealer utan rad får variabelns, en rad som inte går att använda ger ingen', async () => {
  const project = dealers => ({ dealers: dealers.map(([id, movingEndpoint]) => ({ id, ...(movingEndpoint === undefined ? {} : { movingEndpoint }) })) });

  // (1) Maud har en rad med en annan endpoint än variabelns: radens gäller.
  const rowed = world();
  rowed.project = project([['maud', movingEndpointRegistration({ endpointId: ROW_ENDPOINT, createdAtMs: NOW - 60000 })], ['vera-v1']]);
  rowed.health[ROW_ENDPOINT] = health();
  const first = await run(['--raise', 'maud', '--to', '60'], rowed);
  assert.equal(first.report.exitCode, 0, first.text);
  readOnly(rowed);
  const begin = rowed.sql.indexOf('BEGIN READ ONLY');
  const projectRead = rowed.sql.findIndex(text => text.includes('tal-budget:project'));
  assert.ok(begin >= 0 && projectRead > begin && rowed.sql.indexOf('ROLLBACK', begin) > projectRead, 'projektet läses i journalens READ ONLY-transaktion');
  assert.deepEqual(rowed.projectScope, ['production', 'croupier']);
  assert.deepEqual(placeOf(first.report), { endpoint: ROW_ENDPOINT, source: 'document',
    health: [[ROW_ENDPOINT, ['dealerns rad i projektet']], ['bo8xu23swg5cmr', ['journalens senaste försök']]] });
  assert.match(first.text, new RegExp(`Endpointen ${ROW_ENDPOINT} \\(dealerns rad i projektet\\) är dränerad`));
  rowed.health[ROW_ENDPOINT] = health({ running: 1 });
  const warmRow = await run(['--raise', 'maud', '--to', '60'], rowed);
  assert.equal(warmRow.report.exitCode, 1, 'radens endpoint är den som ska vara dränerad');
  assert.match(warmRow.text, new RegExp(`${ROW_ENDPOINT} \\(dealerns rad i projektet\\) är inte dränerad: running 1`));

  // (2) Vera har ingen rad i samma projekt: variabelns profil.
  const second = await run(['--raise', 'vera-v1', '--to', '60'], rowed);
  assert.equal(second.report.exitCode, 0, second.text);
  assert.deepEqual(placeOf(second.report), { endpoint: '1pt07624s5iqfg', source: 'env', health: [['1pt07624s5iqfg', ['driftprofilen', 'journalens senaste försök']]] });

  // (3) Mauds rad går inte att använda: ingen endpoint alls, inte variabelns bo8xu23swg5cmr.
  const broken = world();
  broken.project = project([['maud', { endpointId: ROW_ENDPOINT }]]);
  const third = await run(['--raise', 'maud', '--to', '60'], broken);
  assert.equal(third.report.evidence.provider.profileEndpoint, null);
  assert.equal(third.report.evidence.provider.profileSource, null);
  assert.deepEqual(placeOf(third.report).health, [['bo8xu23swg5cmr', ['journalens senaste försök']]], 'bara journalens endpoint, aldrig som driftprofil');
  assert.deepEqual(statusOf(third.report, 'endpoint'), ['INFO']);
  assert.match(third.text, /Dealerns GPU-plats i projektets rad används inte \(moving_speech_endpoint_invalid\), så dealern har ingen endpoint/);
});

test('GPU-platsen: ett projekt som inte går att läsa ger OLÄST, aldrig variabelns endpoint; andra miljöer läser inget projekt', async () => {
  const state = world();
  state.projectFails = true;
  const { report, text } = await run(['--raise', 'maud', '--to', '60'], state);
  assert.equal(report.status, 'error');
  assert.equal(report.exitCode, 2);
  readOnly(state);
  assert.ok(statusOf(report, 'worker').includes('OLÄST'));
  assert.match(text, /Dealerns GPU-plats \(raden i projektet, annars driftprofilen på croupier-v3\) kunde inte läsas \(projektet kunde inte läsas ur Neon\), så endpointen är inte säkert känd/);
  assert.equal(report.evidence.provider.profileEndpoint, null);
  assert.deepEqual(placeOf(report).health, [['bo8xu23swg5cmr', ['journalens senaste försök']]]);
  assert.doesNotMatch(text, /42501|permission denied/, 'databasens feltext skrivs inte ut');

  const elsewhere = world();
  elsewhere.projectFails = true;
  const other = await run(['--raise', 'maud', '--to', '60', '--environment', 'staging'], elsewhere);
  assert.ok(!elsewhere.sql.some(text => text.includes('tal-budget:project')), 'GPU-platsen gäller produktionens projekt');
  assert.deepEqual(statusOf(other.report, 'endpoint'), ['INFO']);
});

// Den riktiga journalen och verktygets SQL på PostgreSQL (PGlite, i processen): tillägget som verktyget bygger godtas av
// authorizeMovingBudgetAmendment, ett andra försök på samma läsning nekas och taket blir målet en gång.
test('PGlite: den riktiga journalen tar emot tillägget en gång, läser tillbaka 60 USD och nekar en upprepning', async t => {
  const db = await (await loadPGlite()).create();
  t.after(() => db.close());
  await db.exec('CREATE SCHEMA croupier_studio;');
  for (const file of ['002-generation-journals.sql', '004-fullfile-reservations.sql', '013-moving-speech-admission.sql', '014-moving-speech-budget-amendments.sql', '019-trial-budget-ceilings.sql'])
    await db.exec(await readFile(new URL(`../../ops/neon-studio/${file}`, import.meta.url), 'utf8'));
  const client = { query: (sql, values = []) => db.query(sql, values.map(value => (value === null || value === undefined || typeof value === 'string' ? value ?? null : String(value))), PGLITE_QUERY_OPTIONS),
    end: async () => {} };
  await db.query(`INSERT INTO croupier_studio.speech_execution_leases VALUES ('isolated-qa','stream-session','old-runtime',1,0,false)`);
  await db.query(`INSERT INTO croupier_studio.gpu_budget_policies VALUES ('isolated-qa',1,10000000,0)`);
  let count = 0;
  const seed = async (budgetId, reserved, createdAt) => {
    const id = (++count).toString(16).padStart(32, '0');
    await db.query(`INSERT INTO croupier_studio.gpu_sessions (environment_id,session_id,endpoint_id,worker_id,holder_id,lease_fence,state,job_id,created_at_ms,terminal_status,terminal_reason,released_at_ms)
      VALUES ('isolated-qa',$1,'endpoint-fixture',$2,'old-runtime',1,'terminal',$3,$4,'COMPLETED','provider',$5)`, [id, `croupier-${id}`, `job-${count}`, createdAt, createdAt + 60000]);
    await db.query("INSERT INTO croupier_studio.gpu_reservations VALUES ('isolated-qa',$1,'2026-11-10'::date,$2)", [id, reserved]);
    await db.query(`INSERT INTO croupier_studio.speech_requests (environment_id,request_key,owner_hash,request_id,fingerprint,capability,state,lease_resource,holder_id,lease_fence,created_at_ms,updated_at_ms)
      VALUES ('isolated-qa',$1,$2,$3,$2,'stream','completed','stream-session','old-runtime',1,$4,$4)`, [id + id, 'a'.repeat(64), `request-${count}`, createdAt]);
    await db.query(`INSERT INTO croupier_studio.moving_speech_bindings (environment_id,workspace_id,session_id,request_key,project_revision,binding,media_references,budget_id,budget_limit_micro_usd,reserved_micro_usd,created_at_ms)
      VALUES ('isolated-qa','qa',$1,$2,'project','{}','[{}]',$3,13200000,$4,$5)`, [id, id + id, budgetId, reserved, createdAt]);
  };
  const start = Date.parse('2026-11-10T10:00:00Z');
  for (let index = 0; index < 3; index++) await seed('maud-test-20261017', 95600 + index, start + index * 120000);
  await seed('vera-v1-test-20261017', 114600, start + 600000);
  const state = world();
  state.health = { 'endpoint-fixture': health() };
  const lines = [];
  const options = { values: VALUES, fetchImpl: fakeFetch(state), connect: async () => client, out: line => lines.push(line), registry: REGISTRY, environments: ENVIRONMENTS, policy: POLICY };
  const argv = ['--raise', 'maud', '--to', '60', '--apply', '--environment', 'isolated-qa', '--beslut', 'fixture-tal-budget'];
  const first = await runTalBudget(argv, options);
  assert.equal(first.exitCode, 0, lines.join('\n'));
  assert.equal(first.amendment.expectedReservedMicroUsd, 95600 * 3 + 3);
  assert.equal(first.amendment.expectedReservationCount, 3);
  assert.equal(first.amendment.otherReservedMicroUsd, 95600 * 3 + 3 + 114600 + (13200000 - 114600));
  assert.deepEqual(first.readBack, { ceilingMicroUsd: 60000000, ceilingSource: 'amendment', usedMicroUsd: 95600 * 3 + 3, count: 3 });
  const saved = (await db.query('SELECT budget_limit_micro_usd::text AS limit, previous_limit_micro_usd::text AS previous, amendment FROM croupier_studio.moving_speech_budget_amendments', [], PGLITE_QUERY_OPTIONS)).rows;
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0].previous, saved[0].limit], ['13200000', '60000000']);
  assert.deepEqual(saved[0].amendment, first.amendment);

  const again = await runTalBudget(argv, options);
  assert.equal(again.status, 'alreadyApplied');
  assert.equal(again.exitCode, 0);
  // The same evidence once more (a second operator with an old read): the journal's exact match refuses it.
  const stale = await applyAmendment({ client, journalFactory: createSpeechJournal,
    plan: { ...first, amendment: { ...first.amendment, amendmentId: UUIDS[2], authorizationId: 'fixture-tal-budget-2' } } });
  assert.equal(stale.code, 'generated_speech_budget_amendment_conflict');
  assert.equal(stale.exitCode, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM croupier_studio.moving_speech_budget_amendments')).rows[0].n, 1, 'aldrig en dubbel höjning');
  assert.equal(stale.readBack.ceilingMicroUsd, 60000000);
});
