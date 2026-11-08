// Snabbjobbet över HTTP (apps/admin/lib/snabb-api.mjs via studio-jobs-api.mjs): fotot laddas upp till en jobbmapp
// med typ- och storlekskontroll, servern bygger kedjan (sidan väljer aldrig stegen), Skapa dealern köar resten med
// planens kostnad som tak, riktiga körningar nekas tills de öppnas och när något saknas i drift, och samma Admin-
// session, scope och ursprung gäller som för övriga jobbvägar. Kön och Blob är stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStudioJobsApi } from '../../lib/studio-jobs-api.mjs';
import { snabbImageType } from '../../lib/snabb-api.mjs';
import { StudioStorageError } from '../../../../packages/studio-registry/server/document-contract.mjs';

const origin = 'https://studio.example.invalid', scope = { environment: 'jobs-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const base = `${origin}/admin-app/api/jobs/snabb`;
const FOTO_ID = '6f1c2b3a-4d5e-4f60-8a71-000000000401', NEW_ID = '6f1c2b3a-4d5e-4f60-8a71-000000000402';
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4096, 3)]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = async response => ({ status: response.status, body: await response.json().catch(() => null) });

function fixture({ session, riktigOppen = false, dealers = ['anna'], standardPlacement = null } = {}) {
  const rows = new Map(), files = new Map(), calls = [], raced = [];
  let ids = [FOTO_ID, NEW_ID];
  const view = row => ({ id: row.id, kind: row.kind, status: row.status, attempts: 0, maxAttempts: row.maxAttempts, payload: row.payload, progress: null, hasJournal: false,
    createdBy: row.createdBy, createdAt: row.createdAt, availableAt: row.createdAt, startedAt: null, heartbeatAt: null, finishedAt: null, lastError: null, cancelRequestedAt: row.cancelRequestedAt ?? null });
  let clock = 0;
  const store = {
    async ready() { return true; },
    async enqueueMany(entries, { actor, uniqueName }) {
      if (entries.some(entry => rows.has(entry.id))) throw new StudioStorageError('studio_conflict', 409);
      const reserved = [...rows.values()].map(row => row.payload.namn).concat(raced.splice(0));
      if (uniqueName && reserved.includes(uniqueName.namn)) { calls.push(['name-taken', uniqueName.namn]); throw new StudioStorageError('studio_job_name_taken', 409); }
      calls.push(['enqueue', entries.map(entry => entry.request.payload.steg), actor]);
      return entries.map(({ id, request }) => { const row = { id, kind: request.kind, payload: request.payload, maxAttempts: request.maxAttempts, status: 'queued', createdBy: actor, createdAt: new Date(Date.UTC(2026, 10, 6, 10, 0, clock++)).toISOString() }; rows.set(id, row); return view(row); });
    },
    async listChain(kind, kedja) { return [...rows.values()].filter(row => row.kind === kind && row.payload.kedja === kedja).map(view); },
    async listChainIds(kind) { return [...new Set([...rows.values()].filter(row => row.kind === kind).map(row => row.payload.kedja))].reverse(); },
    async recentNames(kinds) { assert.deepEqual(kinds, ['snabb', 'snabblage']); return [...rows.values()].filter(row => kinds.includes(row.kind)).map(row => row.payload.namn); },
    async requestCancel(id, { actor }) { const row = rows.get(id); calls.push(['cancel', id, actor]); row.cancelRequestedAt = '2026-11-06T10:05:00.000Z'; return view(row); },
    async get(id) { const row = rows.get(id); return row ? view(row) : null; },
    async list() { return [...rows.values()].map(view); },
  };
  const blob = {
    async put(key, body, options) { files.set(key, { body: Buffer.from(body), type: options?.contentType }); return { url: 'x', pathname: key }; },
    async get(key) { const value = files.get(key); return value ? { stream: new Blob([value.body]).stream(), size: value.body.length, contentType: value.type } : null; },
  };
  const authorize = async () => { if (session === null) throw Object.assign(new Error('studio_login_required'), { statusCode: 401 }); return session ?? { user: 'Personal', role: 'admin', scope }; };
  const api = createStudioJobsApi({ authorize, config, store, blob, dealerIds: async () => dealers, snabbOptions: { riktigOppen, newId: () => ids.shift(), standardPlacement } });
  const request = (method, path = '', body, headers = {}) => new Request(base + path, { method,
    headers: { origin, 'sec-fetch-site': 'same-origin', cookie: 'bo_jwt=fixture', ...(body === undefined ? {} : { 'content-type': Buffer.isBuffer(body) ? 'image/jpeg' : 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }) });
  const call = async (...args) => read(await api.handle(request(...args)));
  const finish = (steg, status = 'succeeded') => { for (const row of rows.values()) if (row.payload.steg === steg && row.status === 'queued') row.status = status; };
  const planFile = (kedja, value) => files.set(`croupier/jobs/${kedja}/artifacts/snabb-plan.json`, { body: Buffer.from(JSON.stringify(value)), type: 'application/json' });
  return { api, call, rows, files, calls, finish, planFile, raced };
}
const planValue = (extra = {}) => ({ schema: 'snabb-plan/1', prov: false, kostnad: { hogst: 1867, forvantat: 1754 }, saknas: [], steg: [], ...extra });

test('the photo is stored in a job folder as an image only, with its size and sha256', async () => {
  const f = fixture();
  const stored = await f.call('POST', '/foto', jpeg);
  assert.equal(stored.status, 201, JSON.stringify(stored.body));
  assert.deepEqual(stored.body.foto, { jobb: FOTO_ID, sha256: sha(jpeg), size: jpeg.length, typ: 'jpg' });
  assert.deepEqual(f.files.get(`croupier/jobs/${FOTO_ID}/artifacts/foto.jpg`).body, jpeg);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2048)]);
  assert.equal(snabbImageType(png), 'png');
  for (const [body, headers, status] of [[Buffer.from('GIF89a'.padEnd(2048, 'x')), {}, 400], [png, {}, 400], [jpeg, { 'content-type': 'text/plain' }, 400],
    [jpeg, { 'content-length': String(5 * 1024 * 1024) }, 413], [Buffer.from([0xff, 0xd8, 0xff]), {}, 400]]) {
    const answer = await f.call('POST', '/foto', body, headers);
    assert.deepEqual([answer.status, answer.body?.error], [status, 'snabb_foto_ogiltig'], JSON.stringify(headers));
  }
  assert.equal((await f.call('POST', '/foto', jpeg, { origin: 'https://evil.example.invalid' })).status, 403);
  assert.equal(f.files.size, 1, 'nothing else was stored');
});

test('a new chain queues only the plan, with a free dealer id; the page never chooses the steps', async () => {
  const f = fixture();
  const { body: { foto } } = await f.call('POST', '/foto', jpeg);
  const created = await f.call('POST', '', { etikett: '  Anna  ', foto, prov: true });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const chain = created.body.kedja;
  assert.equal(chain.kedja, FOTO_ID, 'the plan job is the folder the photo already lies in');
  assert.deepEqual([chain.namn, chain.etikett, chain.prov, chain.foto, chain.lage], ['prov-anna', 'Anna', true, 'jpg', 'kontroll']);
  assert.deepEqual(chain.steg.map(row => row.status), ['vantar', 'inte-startat', 'inte-startat', 'inte-startat', 'inte-startat']);
  assert.equal(chain.steg[0].job.files.artifacts, `/admin-app/api/jobs/${FOTO_ID}/files/artifacts/`);
  assert.deepEqual(f.calls, [['enqueue', ['plan'], 'Personal']]);
  // A description alone gets a new id and the dealer id avoids the project's dealers.
  // Ett pensionerat eller reserverat id väljs aldrig: importen skulle neka det efter de betalda stegen.
  const retired = await fixture({ riktigOppen: true, dealers: [] }).call('POST', '', { etikett: 'Vera', beskrivning: 'kvinna', prov: false });
  assert.notEqual(retired.body.kedja.namn, 'vera');
  const real = fixture({ riktigOppen: true, dealers: ['anna'] });
  const described = await real.call('POST', '', { etikett: 'Anna', beskrivning: 'kvinna 35 år, mörkt hår', prov: false });
  assert.deepEqual([described.status, described.body.kedja.namn, described.body.kedja.kedja], [201, 'anna-2', FOTO_ID]);
  for (const body of [{ etikett: '', beskrivning: 'x', prov: true }, { etikett: 'Anna', prov: true }, { etikett: 'Anna', beskrivning: 'x', prov: 'ja' },
    { etikett: 'Anna', beskrivning: 'x', prov: true, steg: ['dealer'] }]) {
    assert.deepEqual([(await f.call('POST', '', body)).body?.error], ['snabb_ogiltig'], JSON.stringify(body));
  }
  assert.deepEqual([(await f.call('POST', '', { etikett: 'Anna', beskrivning: 'x', prov: false })).status], [422], 'real runs stay closed until the import exists');
  assert.equal((await f.call('POST', '', { etikett: 'Anna', foto: { ...foto, sha256: 'b'.repeat(64) }, prov: true })).body.error, 'snabb_foto_saknas');
  // A name taken by another chain between the read and the insert gives the next free one.
  const race = fixture({ dealers: [] });
  const raced = await race.call('POST', '', { etikett: 'Bo', beskrivning: 'man', prov: true });
  assert.deepEqual([raced.status, raced.body.kedja?.namn], [201, 'prov-bo'], JSON.stringify(raced.body));
  race.raced.push('prov-bo-2');
  const second = await race.call('POST', '', { etikett: 'Bo', beskrivning: 'man', prov: true });
  assert.deepEqual([second.status, second.body.kedja?.namn], [201, 'prov-bo-3'], JSON.stringify(second.body));
  assert.deepEqual(race.calls.filter(row => row[0] === 'name-taken'), [['name-taken', 'prov-bo-2']]);
});

test('the general jobs route refuses the chain kind: only the snabb route chooses the steps and the cap', async () => {
  const f = fixture({ riktigOppen: true });
  const payload = { kedja: NEW_ID, nr: 2, efter: FOTO_ID, steg: 'dealer', namn: 'anna', etikett: 'Anna', prov: false, tak: 100000 };
  const answer = await read(await f.api.handle(new Request(`${origin}/admin-app/api/jobs`, { method: 'POST',
    headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'snabb', payload }) })));
  assert.deepEqual([answer.status, answer.body.error], [400, 'studio_job_kind_chain']);
  assert.equal(f.rows.size, 0);
});

test('Skapa dealern queues the rest only after the plan, with the cap; a running chain and a finished one refuse', async () => {
  const f = fixture({ riktigOppen: true });
  const { body: { kedja: { kedja } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).body.error, 'snabb_pagar');
  f.finish('plan');
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).body.error, 'snabb_plan_saknas', 'no plan file: nothing is queued');
  // Saknades något när planen gjordes: fortsätt gör om kontrollen (gratis) i stället för att kedjan fastnar.
  // Rött före rättelsen: svaret var 422 snabb_saknas_i_drift för gott, även när det saknade hade tillkommit.
  f.planFile(kedja, planValue({ saknas: ['Runway-nyckeln (RUNWAY_API_KEY) i jobbtjänsten'] }));
  const recheck = await f.call('POST', `/${kedja}/fortsatt`, {});
  assert.deepEqual([recheck.status, recheck.body.kedja.lage], [202, 'kontroll'], JSON.stringify(recheck.body));
  const plans = [...f.rows.values()].filter(row => row.payload.steg === 'plan');
  assert.deepEqual(plans.map(row => row.payload.nr), [1, 2]);
  assert.equal([...f.rows.values()].filter(row => row.payload.steg !== 'plan').length, 0, 'nothing paid is queued while something is missing');
  f.finish('plan');
  f.planFile(plans[1].id, planValue());
  const started = await f.call('POST', `/${kedja}/fortsatt`, {});
  assert.equal(started.status, 202, JSON.stringify(started.body));
  assert.equal(started.body.kedja.lage, 'pagar');
  const queued = [...f.rows.values()].filter(row => row.payload.steg !== 'plan');
  assert.deepEqual(queued.map(row => [row.payload.steg, row.payload.tak, row.payload.prov]), [['portratt', 2500, false], ['dealer', 2500, false], ['klippkarta', 2500, false], ['import', 2500, false]]);
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).body.error, 'snabb_pagar');
  // Avbryt asks the queue to cancel every unfinished job of the chain.
  const cancelled = await f.call('POST', `/${kedja}/cancel`, {});
  assert.equal(cancelled.status, 202); assert.equal(cancelled.body.kedja.avbryts, true);
  assert.equal(f.calls.filter(row => row[0] === 'cancel').length, 4);
  for (const steg of ['portratt', 'dealer', 'klippkarta', 'import']) f.finish(steg);
  assert.equal((await f.call('GET', `/${kedja}`)).body.kedja.lage, 'klar');
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).body.error, 'snabb_klar');
  const listed = await f.call('GET');
  assert.deepEqual([listed.body.riktigOppen, listed.body.takMinst, listed.body.kedjor.map(row => row.kedja)], [true, 2500, [kedja]]);
});

test('the cap is the plan when the plan costs more than the minimum', async () => {
  const f = fixture({ riktigOppen: true });
  const { body: { kedja: { kedja } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  f.finish('plan');
  f.planFile(kedja, planValue({ kostnad: { hogst: 3000, forvantat: 2800 } }));
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).status, 202);
  assert.deepEqual([...new Set([...f.rows.values()].filter(row => row.payload.steg !== 'plan').map(row => row.payload.tak))], [3000]);
});

test('a prov chain starts without a cap and while real runs are closed; unknown chains are 404 and the session rules hold', async () => {
  const f = fixture();
  const { body: { kedja: { kedja } } } = await f.call('POST', '', { etikett: 'Prov', beskrivning: 'kvinna', prov: true });
  f.finish('plan');
  f.planFile(kedja, planValue({ prov: true, saknas: ['Runway-nyckeln (RUNWAY_API_KEY) i jobbtjänsten'] }));
  const started = await f.call('POST', `/${kedja}/fortsatt`, {});
  assert.equal(started.status, 202, JSON.stringify(started.body));
  assert.deepEqual([...f.rows.values()].filter(row => row.payload.steg !== 'plan').map(row => row.payload.tak), [0, 0, 0, 0]);
  assert.equal((await f.call('GET', '/6f1c2b3a-4d5e-4f60-8a71-000000000999')).status, 404);
  assert.equal((await f.call('GET', '/not-an-id')).status, 404);
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await read(await fixture({ session: null }).api.handle(new Request(base, { headers: { origin } })))).status, 401);
  assert.equal((await read(await fixture({ session: { user: 'Personal', role: 'reader', scope } }).api.handle(new Request(base, { headers: { origin } })))).status, 403);
});

test('Skapa dealern refuses a dealer id another dealer took meanwhile, and goes on for the chain that owns it', async () => {
  const dealers = [];
  const f = fixture({ riktigOppen: true, dealers });
  const { body: { kedja: { kedja, namn } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  f.finish('plan');
  f.planFile(kedja, planValue());
  // Någon skapade en dealer med samma id i Admin efter att kedjan startade: inget betalt köas.
  dealers.push(namn);
  const taken = await f.call('POST', `/${kedja}/fortsatt`, {});
  assert.deepEqual([taken.status, taken.body.error], [409, 'snabb_dealer_upptagen']);
  assert.equal([...f.rows.values()].filter(row => row.payload.steg !== 'plan').length, 0);
  // En annan kedjas bindning gör inte dealern till den här kedjans.
  const binding = (state, owner = kedja) => f.files.set(`croupier/jobs/${kedja}/artifacts/dealer-bindning.json`, { body: Buffer.from(JSON.stringify({ schema: 'snabb-dealer-bindning/1', kedja: owner, dealerId: namn, state })), type: 'application/json' });
  binding('created', '6f1c2b3a-4d5e-4f60-8a71-000000000999');
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).body.error, 'snabb_dealer_upptagen');
  // Kedjans egen dealer får fortsätta, både bekräftad (created) och när bekräftelsen aldrig hann skrivas (claimed):
  // importen slutför då claimed → created.
  binding('claimed');
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).status, 202);
});

test('omgjorda klipp: en klar kedja får en ny klippkarta och en ny import för sin egen dealer, och inget annat', async () => {
  const f = fixture({ riktigOppen: true });
  const { body: { kedja: { kedja, namn } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  // Medan kedjan inte är klar: nekas.
  assert.deepEqual([(await f.call('POST', `/${kedja}/omgjorda`, {})).status, (await f.call('POST', `/${kedja}/omgjorda`, {})).body.error], [409, 'snabb_pagar']);
  f.finish('plan');
  f.planFile(kedja, planValue());
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).status, 202);
  for (const steg of ['portratt', 'dealer', 'klippkarta', 'import']) f.finish(steg);
  const binding = state => f.files.set(`croupier/jobs/${kedja}/artifacts/dealer-bindning.json`, { body: Buffer.from(JSON.stringify({ schema: 'snabb-dealer-bindning/1', kedja, dealerId: namn, state })), type: 'application/json' });
  // Bara kedjans bekräftade dealer (created) får omgjorda klipp.
  binding('claimed');
  assert.equal((await f.call('POST', `/${kedja}/omgjorda`, {})).body.error, 'snabb_dealer_upptagen');
  binding('created');
  const before = [...f.rows.values()].length;
  const queued = await f.call('POST', `/${kedja}/omgjorda`, {});
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  const rows = [...f.rows.values()].slice(before);
  assert.deepEqual(rows.map(row => [row.payload.steg, row.payload.prov, row.payload.tak]), [['klippkarta', false, 2500], ['import', false, 2500]]);
  const lastImport = [...f.rows.values()].find(row => row.payload.steg === 'import');
  assert.equal(rows[0].payload.efter, lastImport.id); assert.equal(rows[1].payload.efter, rows[0].id);
  assert.equal(queued.body.kedja.lage, 'pagar');
  assert.equal((await f.call('POST', `/${kedja}/omgjorda`, {})).body.error, 'snabb_pagar');
  for (const steg of ['klippkarta', 'import']) f.finish(steg);
  assert.equal((await f.call('GET', `/${kedja}`)).body.kedja.lage, 'klar');
  // En provkedja har ingen dealer i Admin.
  const prov = await f.call('POST', '', { etikett: 'Prov', beskrivning: 'kvinna', prov: true });
  assert.equal((await f.call('POST', `/${prov.body.kedja.kedja}/omgjorda`, {})).body.error, 'snabb_prov');
});

test('ett klipp i taget: utan send bara kostnaden, med send omgörningen och sedan klippkarta och import, för kedjans egen dealer', async () => {
  const f = fixture({ riktigOppen: true });
  const { body: { kedja: { kedja, namn } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  // Medan kedjan inte är klar: nekas, och inget köas.
  assert.deepEqual([(await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos5'] })).status, (await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos5'] })).body.error], [409, 'snabb_pagar']);
  f.finish('plan');
  f.planFile(kedja, planValue());
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).status, 202);
  for (const steg of ['portratt', 'dealer', 'klippkarta', 'import']) f.finish(steg);
  const binding = state => f.files.set(`croupier/jobs/${kedja}/artifacts/dealer-bindning.json`, { body: Buffer.from(JSON.stringify({ schema: 'snabb-dealer-bindning/1', kedja, dealerId: namn, state })), type: 'application/json' });
  binding('claimed');
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos5'] })).body.error, 'snabb_dealer_upptagen');
  binding('created');
  // En klar riktig kedja visar facken som kan göras om.
  const shown = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.equal(shown.omgor, null);
  assert.ok(shown.omgorFack.some(row => row.klipp === 'tillbord') && shown.omgorFack.some(row => row.klipp === 'beteende:nickar'));
  // Ogiltiga val nekas innan något läses.
  for (const body of [{ klipp: [] }, { klipp: ['pos9'] }, { klipp: ['pos1', 'pos1'] }, { klipp: Array.from({ length: 9 }, (_, i) => `pos${(i % 7) + 1}${i > 6 ? '-i' : ''}`) },
    { klipp: ['beteende:dansar'] }, { klipp: ['pos1'], send: 'ja' }, { klipp: ['pos1'], extra: 1 }]) {
    const answer = await f.call('POST', `/${kedja}/omgor`, body);
    assert.deepEqual([answer.status, answer.body.error], [400, 'snabb_omgor_ogiltig'], JSON.stringify(body));
  }
  // send false (förval): kostnaden enligt prislistan, inget köas.
  const before = f.rows.size;
  const priced = await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos1-iv', 'pos5', 'grundloop', 'tillbord', 'beteende:nickar'] });
  assert.equal(priced.status, 200, JSON.stringify(priced.body));
  assert.deepEqual(priced.body.kostnad.rader.map(row => [row.klipp, row.hogst]), [['pos1-iv', 112], ['pos5', 58], ['grundloop', 200], ['tillbord', 208], ['beteende:nickar', 100]]);
  assert.equal(priced.body.kostnad.hogst, 678);
  assert.equal(shown.filmbank, 'paow', 'a plan from before Standard 2 has no filmbank: PAOW');
  // En kedja på Standard 2 (planens filmbank astrid2): blockens innehåll, rubriker och pris är den bankens, och omgörningen bär banken.
  f.planFile(kedja, planValue({ filmbank: 'astrid2' }));
  const s2 = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.equal(s2.filmbank, 'astrid2');
  assert.equal(s2.omgorFack.find(row => row.klipp === 'block:block_02').rubrik, 'Hela blocket 2: giv till plats 2');
  assert.equal(s2.omgorFack.filter(row => row.klipp.startsWith('block:')).length, 10);
  const s2pris = await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos1-iv', 'block:block_02', 'pos4', 'block:block_10'] });
  assert.equal(s2pris.status, 200, JSON.stringify(s2pris.body));
  assert.deepEqual(s2pris.body.kostnad.rader.map(row => [row.klipp, row.hogst]), [['pos1-iv', 112], ['block:block_02', 112], ['pos4', 58], ['block:block_10', 140]]);
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['block:block_02', 'pos2-v'] })).body.error, 'snabb_omgor_ogiltig', 'pos2-v ingår i Standard 2:s block_02');
  // Planen går inte att läsa: banken gissas aldrig (PAOW vore fel för en Standard 2-kedja); 503 och inget köas, inga fack.
  f.files.delete(`croupier/jobs/${kedja}/artifacts/snabb-plan.json`);
  assert.deepEqual(await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos5'], send: true }).then(r => [r.status, r.body.error]), [503, 'snabb_plan_saknas']);
  const utan = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.deepEqual([utan.filmbank, utan.omgorFack], [null, []]);
  f.planFile(kedja, planValue());
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['block:block_02', 'pos4'] })).body.error, 'snabb_omgor_ogiltig', 'pos4 ingår i PAOW:s block_02');
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['block:block_10'] })).body.error, 'snabb_omgor_ogiltig', 'PAOW har fem block');
  assert.equal(f.rows.size, before);
  // send true: omgörningen (snabblaget, betald) först, klippkartan väntar på den, importen på klippkartan.
  const queued = await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos5'], send: true });
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  const rows = [...f.rows.values()].slice(before);
  assert.deepEqual(rows.map(row => [row.kind, row.payload.steg]), [['snabblage', 'omgor'], ['snabb', 'klippkarta'], ['snabb', 'import']]);
  assert.deepEqual(rows[0].payload, { namn, steg: 'omgor', send: true, val: {}, tvinga: [], klipp: ['pos5'] });
  assert.equal(rows[1].payload.efter, rows[0].id); assert.equal(rows[2].payload.efter, rows[1].id);
  assert.equal(queued.body.kedja.lage, 'pagar');
  assert.deepEqual(queued.body.kedja.omgor.klipp, [{ klipp: 'pos5', rubrik: 'Giv till plats 5' }]);
  // Den pågående kedjan visar fortfarande sin bank och dess fack (planen läses i varje läge, inte bara när kedjan är klar).
  f.planFile(kedja, planValue({ filmbank: 'astrid2' }));
  const pagar = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.deepEqual([pagar.lage, pagar.filmbank, pagar.omgorFack.find(row => row.klipp === 'block:block_02').rubrik], ['pagar', 'astrid2', 'Hela blocket 2: giv till plats 2']);
  f.planFile(kedja, planValue());
  // Samma begäran igen medan den pågår: nekas.
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['pos5'], send: true })).body.error, 'snabb_pagar');
  for (const row of rows) row.status = 'succeeded';
  const done = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.equal(done.lage, 'klar'); assert.equal(done.omgor.status, 'succeeded');
  // Nästa omgörning får ett nytt id (klippkartans försök räknas upp).
  const again = await f.call('POST', `/${kedja}/omgor`, { klipp: ['beteende:ler'], send: true });
  assert.equal(again.status, 202, JSON.stringify(again.body));
  assert.notEqual([...f.rows.values()].at(-3).id, rows[0].id);
  // En provkedja har ingen dealer i Admin.
  const prov = await f.call('POST', '', { etikett: 'Prov', beskrivning: 'kvinna', prov: true });
  assert.equal((await f.call('POST', `/${prov.body.kedja.kedja}/omgor`, { klipp: ['pos5'] })).body.error, 'snabb_prov');
});

test('tal: a finished real chain leaves one tal job after its import for the GPU runner, for its own dealer only', async () => {
  const f = fixture({ riktigOppen: true });
  const { body: { kedja: { kedja, namn } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  assert.deepEqual([(await f.call('POST', `/${kedja}/tal`, {})).status, (await f.call('POST', `/${kedja}/tal`, {})).body.error], [409, 'snabb_pagar']);
  f.finish('plan');
  f.planFile(kedja, planValue());
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).status, 202);
  for (const steg of ['portratt', 'dealer', 'klippkarta']) f.finish(steg);
  f.finish('import', 'failed');
  assert.equal((await f.call('POST', `/${kedja}/tal`, {})).body.error, 'snabb_inte_klar');
  for (const row of f.rows.values()) if (row.payload.steg === 'import') row.status = 'succeeded';
  const binding = state => f.files.set(`croupier/jobs/${kedja}/artifacts/dealer-bindning.json`, { body: Buffer.from(JSON.stringify({ schema: 'snabb-dealer-bindning/1', kedja, dealerId: namn, state })), type: 'application/json' });
  binding('claimed');
  assert.equal((await f.call('POST', `/${kedja}/tal`, {})).body.error, 'snabb_dealer_upptagen');
  binding('created');
  for (const body of [{ sprak: ['de'] }, { sprak: [] }, { rost: 'x' }, { annat: 1 }, { repliker: ['Not-A-Line'] }]) {
    const refused = await f.call('POST', `/${kedja}/tal`, body);
    assert.deepEqual([refused.status, refused.body.error], [400, 'snabb_tal_ogiltig'], JSON.stringify(body));
  }
  const queued = await f.call('POST', `/${kedja}/tal`, { sprak: ['sv', 'en'], rost: 'AbCdEf0123456789' });
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  const row = f.rows.get(queued.body.tal.id);
  const lastImport = [...f.rows.values()].find(r => r.payload.steg === 'import');
  assert.deepEqual([row.kind, row.maxAttempts, row.status], ['tal', 1, 'queued']);
  assert.deepEqual(row.payload, { efter: lastImport.id, kedja, namn, rost: 'AbCdEf0123456789', sprak: ['sv', 'en'] });
  // One waiting tal job at a time; the chain itself stays finished (the tal job is not a chain step).
  assert.equal((await f.call('POST', `/${kedja}/tal`, {})).body.error, 'snabb_tal_pagar');
  assert.equal((await f.call('GET', `/${kedja}`)).body.kedja.lage, 'klar');
  row.status = 'failed';
  const again = await f.call('POST', `/${kedja}/tal`, {});
  assert.equal(again.status, 202);
  assert.notEqual(again.body.tal.id, row.id);
  assert.deepEqual(f.rows.get(again.body.tal.id).payload.sprak, ['sv']);
  // The general job route never queues the GPU kind directly.
  const direct = await read(await f.api.handle(new Request(`${origin}/admin-app/api/jobs`, { method: 'POST',
    headers: { origin, 'sec-fetch-site': 'same-origin', cookie: 'bo_jwt=fixture', 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'tal', payload: row.payload }) })));
  assert.deepEqual([direct.status, direct.body.error], [400, 'studio_job_kind_chain']);
  const prov = await f.call('POST', '', { etikett: 'Prov', beskrivning: 'kvinna', prov: true });
  assert.equal((await f.call('POST', `/${prov.body.kedja.kedja}/tal`, {})).body.error, 'snabb_prov');
});

test('Skapa dealern: standardbordet måste ha en placering för kedjans filmbank, läst levande, innan något betalt köas', async () => {
  const asked = [];
  let status = 'placement-missing';
  const f = fixture({ riktigOppen: true, standardPlacement: async bank => { asked.push(bank); return { status, filmBank: bank }; } });
  const { body: { kedja: { kedja } } } = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  f.finish('plan');
  f.planFile(kedja, planValue({ filmbank: 'astrid2' }));
  const refused = await f.call('POST', `/${kedja}/fortsatt`, {});
  assert.deepEqual([refused.status, refused.body.error], [422, 'snabb_bord_utan_placering']);
  assert.deepEqual(asked, ['kevin-astrid2-99d6447b'], 'Standard 2-kedjan slår upp Standard 2:s placering');
  assert.equal([...f.rows.values()].filter(row => row.payload.steg !== 'plan').length, 0, 'inget betalt köat');
  // Placeringen är inlagd (hos vilken dealer som helst): kedjan startar.
  status = 'ready';
  const started = await f.call('POST', `/${kedja}/fortsatt`, {});
  assert.equal(started.status, 202, JSON.stringify(started.body));
  // En plan från före Standard 2 (ingen filmbank) slår upp PAOW.
  const g = fixture({ riktigOppen: true, standardPlacement: async bank => { asked.push(bank); return { status: 'ready', filmBank: bank }; } });
  const { body: { kedja: k2 } } = await g.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false });
  g.finish('plan');
  g.planFile(k2.kedja, planValue());
  assert.equal((await g.call('POST', `/${k2.kedja}/fortsatt`, {})).status, 202);
  assert.equal(asked.at(-1), 'kevin-paow-c7138759');
});

// Klippnivåerna (packages/presentation/contracts/clip-tiers.mjs, 2026-11-08): sidan skickar omfattning grund eller utokad
// när kedjan skapas eller vid Skapa dealern; en annan omfattning innan något betalt köats gör om planen (gratis), och en klar
// Grund-kedja har påfyllningen till Utökad som en omgörning (niva:utokad) med kostnaden.
test('omfattning: grund or utokad at the start, a new tier before the paid steps redoes the plan, and a finished Grund chain offers the fill to Utökad', async () => {
  const f = fixture({ riktigOppen: true });
  for (const body of [{ etikett: 'Bo', beskrivning: 'man', prov: false, omfattning: 'ultra' }, { etikett: 'Bo', beskrivning: 'man', prov: false, omfattning: 1 }]) {
    assert.deepEqual(await f.call('POST', '', body).then(r => [r.status, r.body.error]), [400, 'snabb_omfattning_ogiltig'], JSON.stringify(body));
  }
  assert.equal(f.rows.size, 0);
  const created = await f.call('POST', '', { etikett: 'Bo', beskrivning: 'man 40 år, kort hår', prov: false, omfattning: 'grund' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { kedja, namn } = created.body.kedja;
  assert.equal(created.body.kedja.omfattning, 'grund');
  const plans = () => [...f.rows.values()].filter(row => row.payload.steg === 'plan');
  assert.deepEqual(plans().map(row => row.payload.omfattning), ['grund']);
  f.finish('plan');
  f.planFile(kedja, planValue({ omfattning: 'grund', nivaer: { grund: { rubrik: 'Grund', fack: 15, hogst: 2006, forvantat: 1960 }, utokad: { rubrik: 'Utökad', fack: 21, hogst: 3514, forvantat: 3466 } } }));
  for (const body of [{ omfattning: 'ultra' }, { omfattning: null }]) {
    assert.deepEqual(await f.call('POST', `/${kedja}/fortsatt`, body).then(r => [r.status, r.body.error]), [400, 'snabb_omfattning_ogiltig'], JSON.stringify(body));
  }
  // Utökad i stället: planen görs om med den nya omfattningen, och inget betalt köas.
  const byt = await f.call('POST', `/${kedja}/fortsatt`, { omfattning: 'utokad' });
  assert.deepEqual([byt.status, byt.body.kedja.lage, byt.body.kedja.omfattning], [202, 'kontroll', 'utokad'], JSON.stringify(byt.body));
  assert.deepEqual(plans().map(row => [row.payload.nr, row.payload.omfattning ?? null]), [[1, 'grund'], [2, 'utokad']]);
  assert.equal(f.rows.size, 2, 'nothing paid is queued');
  f.finish('plan');
  f.planFile(plans()[1].id, planValue());
  // Tillbaka till Grund, sedan Skapa dealern med samma omfattning: de betalda stegen köas som förut.
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, { omfattning: 'grund' })).status, 202);
  f.finish('plan');
  f.planFile(plans()[2].id, planValue({ omfattning: 'grund', kostnad: { hogst: 2006, forvantat: 1960 } }));
  const started = await f.call('POST', `/${kedja}/fortsatt`, { omfattning: 'grund' });
  assert.deepEqual([started.status, started.body.kedja.lage], [202, 'pagar'], JSON.stringify(started.body));
  assert.deepEqual([...f.rows.values()].filter(row => row.payload.steg !== 'plan').map(row => [row.payload.steg, row.payload.tak]),
    [['portratt', 2500], ['dealer', 2500], ['klippkarta', 2500], ['import', 2500]], 'Grund costs less than the smallest cap');
  // När ett betalt steg har köats går omfattningen inte längre att byta (en stoppad kedja fortsätter med sin).
  f.finish('portratt'); f.finish('dealer', 'failed'); f.finish('klippkarta', 'cancelled'); f.finish('import', 'cancelled');
  assert.deepEqual(await f.call('POST', `/${kedja}/fortsatt`, { omfattning: 'utokad' }).then(r => [r.status, r.body.error]), [409, 'snabb_omfattning_last']);
  assert.equal((await f.call('POST', `/${kedja}/fortsatt`, {})).status, 202, 'Försök igen keeps the tier');
  for (const steg of ['dealer', 'klippkarta', 'import']) f.finish(steg);
  // Klar: påfyllningen till Utökad med kostnaden enligt prislistan (vilovarianterna, väntbitarna och tal-kroppen, högst 900).
  const klar = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.equal(klar.lage, 'klar');
  assert.deepEqual([klar.pafyllning.till, klar.pafyllning.klipp, klar.pafyllning.kan, klar.pafyllning.kostnad.hogst], ['utokad', ['niva:utokad'], true, 900]);
  assert.deepEqual(klar.pafyllning.delar.map(row => row.klipp), ['beteende:blinkar', 'beteende:kliar-huvud', 'vantbit:1', 'vantbit:2', 'vantbit:3', 'talkropp']);
  assert.ok(klar.omgorFack.some(row => row.klipp === 'talkropp' && row.rubrik === 'Underlag för tal'));
  // Omgörningen gäller bara kedjans egen dealer (bindningen created).
  f.files.set(`croupier/jobs/${kedja}/artifacts/dealer-bindning.json`, { body: Buffer.from(JSON.stringify({ schema: 'snabb-dealer-bindning/1', kedja, dealerId: namn, state: 'created' })), type: 'application/json' });
  const pris = await f.call('POST', `/${kedja}/omgor`, { klipp: ['niva:utokad'] });
  assert.deepEqual([pris.status, pris.body.kostnad.hogst, pris.body.kostnad.rader[0].rubrik], [200, 900, 'Fyll på till Utökad'], JSON.stringify(pris.body));
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['niva:utokad', 'pos5'] })).body.error, 'snabb_omgor_ogiltig', 'a fill stands alone');
  const before = f.rows.size;
  const fyll = await f.call('POST', `/${kedja}/omgor`, { klipp: ['niva:utokad'], send: true });
  assert.equal(fyll.status, 202, JSON.stringify(fyll.body));
  const rows = [...f.rows.values()].slice(before);
  assert.deepEqual(rows.map(row => [row.kind, row.payload.steg]), [['snabblage', 'omgor'], ['snabb', 'klippkarta'], ['snabb', 'import']]);
  assert.deepEqual(rows[0].payload.klipp, ['niva:utokad']);
  assert.deepEqual(fyll.body.kedja.omgor.klipp, [{ klipp: 'niva:utokad', rubrik: 'Fyll på till Utökad' }]);
  // Efter varje klippkarta skriver jobbmotorn dealerns aktuella läge (artifacts/pafyllning.json); Admin läser bara den
  // senaste lyckade klippkartans. Påfyllningen klar utom tal-kroppen (underkänd): kedjan är fortfarande Grund, påfyllningen
  // erbjuder bara tal-kroppen, till kedjans kandidater (planens kandidater.beteende 1: 200), och talet nekas innan något köas
  // (GPU-jobbet skulle falla utan tal-kropp).
  const lage = (id, saknas) => f.files.set(`croupier/jobs/${id}/artifacts/pafyllning.json`, { body: Buffer.from(JSON.stringify({ schema: 'snabb-pafyllning/1', omfattning: 'grund', till: 'utokad', saknas, namn })), type: 'application/json' });
  for (const row of rows) row.status = 'succeeded';
  lage(rows[1].id, ['talkropp']);
  f.planFile(plans()[2].id, planValue({ omfattning: 'grund', kandidater: { beteende: 1 } }));
  const delvis = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.deepEqual([delvis.omfattning, delvis.talkroppSaknas, delvis.pafyllning.delar.map(row => row.klipp), delvis.pafyllning.kostnad.hogst], ['grund', true, ['talkropp'], 200], JSON.stringify(delvis.pafyllning));
  assert.deepEqual(await f.call('POST', `/${kedja}/tal`, {}).then(r => [r.status, r.body.error]), [409, 'snabb_tal_utan_talkropp']);
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['talkropp'] })).body.kostnad.hogst, 200, 'the chain\'s candidates, as the worker');
  assert.equal((await f.call('POST', `/${kedja}/omgor`, { klipp: ['niva:utokad'] })).body.kostnad.hogst, 200, 'the fill is priced for what is missing');
  // Tal-kroppen görs om för sig; klippkartan efter den säger att inget saknas: kedjan är Utökad, ingen påfyllning (och en
  // begärd påfyllning nekas i stället för att kosta 0), och talet köas.
  const talkropp = await f.call('POST', `/${kedja}/omgor`, { klipp: ['talkropp'], send: true });
  assert.equal(talkropp.status, 202, JSON.stringify(talkropp.body));
  const rows2 = [...f.rows.values()].slice(-3);
  for (const row of rows2) row.status = 'succeeded';
  lage(rows2[1].id, []);
  const fylld = (await f.call('GET', `/${kedja}`)).body.kedja;
  assert.deepEqual([fylld.omfattning, fylld.pafyllning, fylld.talkroppSaknas], ['utokad', null, false]);
  assert.deepEqual(await f.call('POST', `/${kedja}/omgor`, { klipp: ['niva:utokad'] }).then(r => [r.status, r.body.error]), [409, 'snabb_pafyllning_ingen']);
  assert.equal((await f.call('POST', `/${kedja}/tal`, {})).status, 202);
  // Andra fält i /fortsatt ignoreras som före nivåerna (här: kedjan är klar).
  assert.deepEqual(await f.call('POST', `/${kedja}/fortsatt`, { annat: 1 }).then(r => [r.status, r.body.error]), [409, 'snabb_klar']);
  // En kedja utan omfattning (från före nivåerna) är Utökad och har ingen påfyllning.
  const gammal = await f.call('POST', '', { etikett: 'Al', beskrivning: 'man', prov: false });
  assert.equal(gammal.body.kedja.omfattning, 'utokad');
  assert.equal('omfattning' in [...f.rows.values()].at(-1).payload, false);
  f.finish('plan');
  f.planFile(gammal.body.kedja.kedja, planValue());
  assert.equal((await f.call('GET', `/${gammal.body.kedja.kedja}`)).body.kedja.pafyllning, null);
});
