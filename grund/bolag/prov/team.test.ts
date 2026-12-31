// Bolagets team: listan, inbjudningarna, rollerna och lägena. Allt går som rollen webb, och en rutt är en riktig skyddad().
// Samtidiga ändringar provas i samtidigt.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import {
  type App, type BolagsAktor, type Brev, type KontoFel, type Rutt, type ScoutAktor, skapaApp, skapaInbjudet, skyddad, svar,
} from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import type { Bolagsroll } from '../behorighet.ts';
import { bjudIn, bolagBakom, bytMedlemsroll, lasTeam, sattMedlemslage, valjLosenord } from '../index.ts';
import type { Medlem } from '../typer.ts';
import { anropa, avtryck, journalen, laser, skriver, URSPRUNG, type Varld, varld } from './hjalp.ts';

const requestId = '00000000-0000-4000-8000-0000000000be';
const OKANT = '00000000-0000-4000-8000-0000000009ff';
const { scout: HUS, a: A, b: B, avstangt: C } = ID.bolag;
const { aAdmin, aLasare, avstangtMedlemskap } = ID.konton;

const chefen = async (v: Varld): Promise<ScoutAktor> => (await v.aktor('scout')).aktor as ScoutAktor;
const administratoren = async (v: Varld): Promise<BolagsAktor> => (await v.aktor('aAdmin')).aktor as BolagsAktor;

/** Ett bolagskonto till, med e-post. Ett klart konto har fixturens lösenord. */
async function nyttKonto(v: Varld, epost: string, val: { klart?: boolean; status?: string } = {}): Promise<string> {
  const { rows } = await v.admin.query<{ id: string }>(
    `INSERT INTO identity.accounts (role, display_name, status, password_salt, password_hash)
     SELECT 'operator', 'Konto till', $1, CASE WHEN $2 THEN password_salt END, CASE WHEN $2 THEN password_hash END
     FROM identity.accounts WHERE id = $3 RETURNING id`, [val.status ?? 'active', val.klart ?? true, aAdmin]);
  await giEpost(v, rows[0]!.id, epost);
  return rows[0]!.id;
}
const giEpost = (v: Varld, kontoId: string, epost: string): Promise<unknown> =>
  v.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, kontoId]);
const kontoFor = async (v: Varld, epost: string): Promise<string | undefined> => (await v.admin.query<{ id: string }>(
  'SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [epost])).rows[0]?.id;
const rad = async (v: Varld, operatorId: string, kontoId: string): Promise<unknown[] | undefined> => (await v.admin.query<Rad>(
  'SELECT role, status, revision FROM identity.operator_memberships WHERE operator_id = $1 AND account_id = $2', [operatorId, kontoId],
)).rows.map((en) => Object.values(en))[0];
/** Journalen från och med rad nr fran. */
const nyaRader = async (v: Varld, fran = 0): Promise<unknown[][]> => (await journalen(v)).slice(fran).map((en) => [
  en.action, en.operator_id, en.actor_id, en.subject_kind, en.subject_id, en.revision_before, en.revision_after, en.detail,
]);
const AV_CHEF = { slag: 'scout', roll: 'admin', vy: 'chef' };
const AV_BOLAG = { slag: 'operator' };

// Rutterna, som ytan skriver dem ---------------------------------------------------------------------------------

type Mejla = (brev: Brev) => Promise<unknown>;
type Indata = { epost: string; roll?: Bolagsroll };
/** Brevet går efter commit, och svaret är detsamma om det finns ett brev eller inte. */
const bjudrutt = (app: App, mejla: Mejla, sist: () => void = () => {}, tak: { tak?: 'inbjudan' } = { tak: 'inbjudan' }): Rutt =>
  skyddad(app, { slag: 'skriv', yta: 'operator', ...tak, indata: (ra) => ra as Indata }, async (a) => {
    const { bolag } = await bolagBakom(a.tx, a.aktor, a.delar.bolag!, 'team.bjud_in');
    const brev = await bjudIn(a.tx, a.aktor, { operatorId: bolag.id, epost: a.indata.epost, roll: a.indata.roll ?? 'member', requestId: a.begaran });
    sist();
    return async () => {
      if (brev) await mejla(brev);
      return svar(200, { ok: true });
    };
  });
const lagesrutt = (app: App): Rutt =>
  skyddad(app, { slag: 'skriv', yta: 'operator', indata: (ra) => ra as { kontoId: string; lage: 'active' | 'suspended'; expectedRevision: number } },
    async ({ tx, aktor, indata, begaran }) => svar(200, await sattMedlemslage(tx, aktor, { ...indata, operatorId: A, requestId: begaran })));
const i = (huvuden: Headers, kropp?: unknown, bolag = 'bolag-a') => ({ huvuden, kropp, delar: { bolag } });

// Listan ---------------------------------------------------------------------------------------------------------

// partner-team-api:182, operator-admin-api:100 och 236
test('listan ger det valda bolagets medlemmar med namn och knappar, och aldrig en hel e-post', async (t) => {
  const v = await varld(t);
  const [chef, admin] = [await chefen(v), await administratoren(v)];
  const annan = await nyttKonto(v, 'andra.administratoren@bolag.example');
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')", [A, annan]);
  await skriver(v, (tx) => bjudIn(tx, admin, { operatorId: A, epost: 'inbjuden@bolag.example', roll: 'member', requestId }));
  const inbjuden = (await kontoFor(v, 'inbjuden@bolag.example'))!;

  const somText = (team: readonly Medlem[]): Record<string, unknown[]> => Object.fromEntries(
    team.map(({ kontoId, visningsnamn, roll, lage, revision, far }) => [kontoId, [visningsnamn, roll, lage, revision, far]]));
  const vantat = (far: Record<'admin' | 'annan' | 'lasare' | 'avstangd', string[]>): Record<string, unknown[]> => ({
    [aAdmin]: ['Administratör A', 'admin', 'active', 1, far.admin],
    [aLasare]: ['Läsare A', 'member', 'active', 1, far.lasare],
    [avstangtMedlemskap]: ['Avstängd medlem A', 'member', 'suspended', 1, far.avstangd],
    [annan]: ['Konto till', 'admin', 'active', 1, far.annan],
    [inbjuden]: ['Inbjuden', 'member', 'invited', 1, ['avstang']],
  });
  const adminsLista = await laser(v, (tx) => lasTeam(tx, admin, A));
  assert.deepEqual(somText(adminsLista), vantat({ admin: [], annan: [], lasare: ['avstang'], avstangd: ['slapp_in'] }));
  const alla = ['roll', 'avstang'];
  // Scout hittar bolaget med adressen, som sidan gör.
  const chefensLista = await laser(v, async (tx) => lasTeam(tx, chef, (await bolagBakom(tx, chef, 'bolag-a', 'team.lasa')).bolag.id));
  assert.deepEqual(somText(chefensLista), vantat({ admin: alla, annan: alla, lasare: alla, avstangd: ['slapp_in'] }));
  for (const lista of [adminsLista, chefensLista]) {
    assert.deepEqual(lista.flatMap(({ kontoId, epost }) => (epost === null ? [] : [[kontoId, epost]])), [[inbjuden, 'i***@bolag.example']]);
  }

  const bolagB = await laser(v, (tx) => lasTeam(tx, chef, B));
  assert.deepEqual(bolagB.map(({ kontoId }) => kontoId), [ID.konton.bAdmin, ID.konton.bLasare]);
  assert.deepEqual(await laser(v, (tx) => lasTeam(tx, chef, C)), []);
  for (const okant of [OKANT, 'x', '']) await assert.rejects(laser(v, (tx) => lasTeam(tx, chef, okant)), { kod: 'saknas' });

  // Scout ser teamet i ett avstängt bolag, men utan knappar.
  await v.admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [B]);
  assert.deepEqual((await laser(v, (tx) => lasTeam(tx, chef, B))).map(({ far }) => far), [[], []]);
});

test('den maskerade adressen följer med hur gammal inbjudan än är, men bara åt den som får läsa journalen och bara ur det egna bolaget', async (t) => {
  const v = await varld(t);
  const [chef, admin, lasare] = [await chefen(v), await administratoren(v), (await v.aktor('aLasare')).aktor];
  for (const [vem, operatorId, epost] of [[admin, A, 'anna@bolag.example'], [admin, A, 'bo@bolag.example'], [chef, B, 'bara.b@bolag.example']] as const) {
    await skriver(v, (tx) => bjudIn(tx, vem, { operatorId, epost, roll: 'member', requestId }));
  }
  const [anna, bo, baraB] = [await kontoFor(v, 'anna@bolag.example'), await kontoFor(v, 'bo@bolag.example'), await kontoFor(v, 'bara.b@bolag.example')];
  // Med i båda, men inbjuden bara av bolag B. Bolag A får inte veta det.
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'member', 'active')", [A, baraB]);
  // En rad som bryter mot regeln att journalen aldrig bär en hel adress.
  await v.admin.query(
    `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id, detail)
     VALUES ($1, $2, 'member.added', 'member', $3, '{"epost":"hel.adress@bolag.example"}')`, [A, aAdmin, aLasare]);
  await v.admin.query(
    `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id) SELECT $1, $2, 'game.paused', 'game', 'prov' FROM generate_series(1, 101)`, [A, aAdmin]);

  const vantat = { [anna!]: 'a***@bolag.example', [bo!]: 'b***@bolag.example', [baraB!]: null, [aLasare]: 'h***@bolag.example', [aAdmin]: null, [avstangtMedlemskap]: null };
  for (const aktor of [admin, chef]) {
    const team = await laser(v, (tx) => lasTeam(tx, aktor, A));
    assert.deepEqual(Object.fromEntries(team.map(({ kontoId, epost }) => [kontoId, epost])), vantat);
    assert.ok(team.every(({ tillagd }) => tillagd instanceof Date));
    assert.doesNotMatch(JSON.stringify(team), /anna|bo@|bara|hel\.adress/);
  }
  const lasarens = await laser(v, (tx) => lasTeam(tx, lasare, A));
  assert.equal(lasarens.length, 6);
  assert.ok(lasarens.every(({ epost, tillagd }) => epost === null && tillagd === null));
  for (const aktor of [admin, lasare]) await assert.rejects(laser(v, (tx) => lasTeam(tx, aktor, B)), { kod: 'saknas' });
  // Svaret på en ändring bär samma uppgifter.
  const { epost } = await skriver(v, (tx) => sattMedlemslage(tx, admin, { operatorId: A, kontoId: bo!, lage: 'suspended', expectedRevision: 1, requestId }));
  assert.equal(epost, 'b***@bolag.example');
});

// Inbjudan -------------------------------------------------------------------------------------------------------

// operator-admin-api:132 och 247, partner-team-api:197 och 310
test('bjudIn: en ny person får en länk, ett klart konto blir medlem direkt och ett annat konto nekas', async (t) => {
  const v = await varld(t);
  const [chef, admin] = [await chefen(v), await administratoren(v)];
  const klart = await nyttKonto(v, 'klart@bolag.example');
  await nyttKonto(v, 'sparrat@bolag.example', { status: 'blocked' });
  await nyttKonto(v, 'oppen.sparrad@bolag.example', { klart: false, status: 'blocked' });
  await giEpost(v, ID.spelare.a1, 'spelare@bolag.example');
  await giEpost(v, ID.konton.scout, 'scout@bolag.example');
  await giEpost(v, aAdmin, 'sjalv@bolag.example');
  await giEpost(v, aLasare, 'lasare@bolag.example');

  type Fall = { vem?: ScoutAktor; operatorId?: string; epost: string; roll?: Bolagsroll };
  const bjud = ({ vem, operatorId = A, epost, roll = 'member' }: Fall): Promise<Brev | null> =>
    skriver(v, (tx) => bjudIn(tx, vem ?? admin, { operatorId, epost, roll, requestId }));

  // Finns inte: ett konto utan lösenord, en inbjuden rad och ett brev. E-posten normaliseras och maskas i journalen.
  const brev = await bjud({ epost: ' Ny.Person@Bolag.example ' });
  const ny = (await kontoFor(v, 'ny.person@bolag.example'))!;
  assert.match(brev!.lank, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual({ ...brev, lank: '' }, {
    till: 'ny.person@bolag.example', slag: 'invite', lank: '', mottagare: 'operator', bolag: 'Bolag A', roll: 'member',
  });
  assert.deepEqual(await rad(v, A, ny), ['member', 'invited', 1]);
  // Klart, saknas: medlem direkt, utan brev.
  assert.equal(await bjud({ epost: 'KLART@bolag.example' }), null);
  assert.deepEqual(await rad(v, A, klart), ['member', 'active', 1]);
  // Scout utser en administratör, också i sitt eget bolag, som får ha medlemmar.
  assert.equal(await bjud({ vem: chef, operatorId: HUS, epost: 'klart@bolag.example', roll: 'admin' }), null);
  assert.deepEqual(await rad(v, HUS, klart), ['admin', 'active', 1]);
  const husbrev = await bjud({ vem: chef, operatorId: HUS, epost: 'husets@bolag.example', roll: 'admin' });
  assert.deepEqual([husbrev!.roll, await rad(v, HUS, (await kontoFor(v, 'husets@bolag.example'))!)], ['admin', ['admin', 'invited', 1]]);

  const [epost, epostKlart, epostHus] = ['n***@bolag.example', 'k***@bolag.example', 'h***@bolag.example'];
  const husets = (await kontoFor(v, 'husets@bolag.example'))!;
  assert.deepEqual(await nyaRader(v), [
    ['member.invited', A, aAdmin, 'member', ny, null, 1, { roll: 'member', epost, av: AV_BOLAG }],
    ['member.added', A, aAdmin, 'member', klart, null, 1, { roll: 'member', epost: epostKlart, av: AV_BOLAG }],
    ['member.added', HUS, chef.kontoId, 'member', klart, null, 1, { roll: 'admin', epost: epostKlart, av: AV_CHEF }],
    ['member.invited', HUS, chef.kontoId, 'member', husets, null, 1, { roll: 'admin', epost: epostHus, av: AV_CHEF }],
  ]);

  // Varje nej, och inget är skrivet. En ny roll skriver aldrig över den som finns.
  const fore = await avtryck(v);
  const nej: readonly (readonly [Fall, string])[] = [
    [{ epost: 'inte en adress' }, 'ogiltigt'],
    [{ epost: 42 as unknown as string }, 'ogiltigt'],
    [{ epost: 'annan@bolag.example', roll: 'chef' as Bolagsroll }, 'ogiltigt'],
    [{ epost: 'annan@bolag.example', roll: undefined as unknown as Bolagsroll, vem: chef, operatorId: OKANT }, 'saknas'],
    [{ epost: 'spelare@bolag.example' }, 'ogiltigt'],
    [{ epost: 'scout@bolag.example' }, 'ogiltigt'],
    [{ epost: 'scout@bolag.example', vem: chef }, 'ogiltigt'],
    [{ epost: 'sparrat@bolag.example' }, 'ogiltigt'],
    [{ epost: 'oppen.sparrad@bolag.example' }, 'ogiltigt'],
    [{ epost: 'sjalv@bolag.example' }, 'nekad'],
    [{ epost: 'annan@bolag.example', roll: 'admin' }, 'nekad'],
    [{ epost: 'annan@bolag.example', operatorId: B }, 'saknas'],
    [{ epost: 'annan@bolag.example', vem: chef, operatorId: C }, 'nekad'],
    [{ epost: 'klart@bolag.example' }, 'finns'],
    [{ epost: 'lasare@bolag.example', vem: chef, roll: 'admin' }, 'finns'],
  ];
  for (const [fall, kod] of nej) await assert.rejects(bjud(fall), { kod }, JSON.stringify([fall.epost, fall.roll, kod]));
  assert.deepEqual(await avtryck(v), fore);
});

test('bjudIn: en öppen inbjudan får en ny länk, och den gamla slutar gälla', async (t) => {
  const v = await varld(t);
  const [chef, admin] = [await chefen(v), await administratoren(v)];
  const epost = 'oppen@bolag.example';
  const bjud = (vem: ScoutAktor | BolagsAktor, operatorId: string, roll: Bolagsroll = 'member'): Promise<Brev | null> =>
    skriver(v, (tx) => bjudIn(tx, vem, { operatorId, epost, roll, requestId }));
  const lankar = async (): Promise<Rad[]> => (await v.admin.query('SELECT digest, created_by FROM identity.account_tokens')).rows;

  const forsta = await bjud(chef, B);
  const kontoId = (await kontoFor(v, epost))!;
  const gamla = await lankar();
  // Inte medlem än: en inbjuden rad till, och ett nytt brev med det egna bolagets namn.
  const andra = await bjud(admin, A);
  assert.deepEqual([andra!.till, andra!.slag, andra!.bolag, andra!.roll], [epost, 'invite', 'Bolag A', 'member']);
  assert.notEqual(andra!.lank, forsta!.lank);
  assert.deepEqual([await rad(v, B, kontoId), await rad(v, A, kontoId)], [['member', 'invited', 1], ['member', 'invited', 1]]);
  const nya = await lankar();
  assert.deepEqual([nya.length, nya[0]!.created_by], [1, aAdmin]);
  assert.notEqual(nya[0]!.digest, gamla[0]!.digest);

  // Samma roll en gång till: bara en ny länk.
  const antal = (await journalen(v)).length;
  const tredje = await bjud(admin, A);
  assert.notEqual(tredje!.lank, andra!.lank);
  assert.deepEqual(await rad(v, A, kontoId), ['member', 'invited', 1]);
  assert.deepEqual(await nyaRader(v, antal), [
    ['account.link_sent', A, aAdmin, 'account', kontoId, null, null, { slag: 'invite', epost: 'o***@bolag.example', av: AV_BOLAG }],
  ]);

  // En annan roll, eller en rad som inte är inbjuden: inget ändras, och den senaste länken gäller fortfarande.
  const fore = await avtryck(v);
  await assert.rejects(bjud(chef, A, 'admin'), { kod: 'finns' });
  assert.deepEqual(await avtryck(v), fore);
  await v.admin.query("UPDATE identity.operator_memberships SET status = 'suspended' WHERE account_id = $1", [kontoId]);
  const avstangd = await avtryck(v);
  await assert.rejects(bjud(admin, A), { kod: 'finns' });
  assert.deepEqual(await avtryck(v), avstangd);
});

test('bjudIn: en inbjudan som gick ut blir medlemskap när kontot är klart, och en återkallad inbjudan väcks inte', async (t) => {
  const v = await varld(t);
  const [chef, admin] = [await chefen(v), await administratoren(v)];
  // Personen är klar genom ett annat bolag. Raden i bolag A blev kvar.
  const kontoId = await nyttKonto(v, 'klart@bolag.example');
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'member', 'invited')", [A, kontoId]);
  const bjud = (vem: ScoutAktor | BolagsAktor, epost: string, roll: Bolagsroll = 'member'): Promise<Brev | null> =>
    skriver(v, (tx) => bjudIn(tx, vem, { operatorId: A, epost, roll, requestId }));
  const satt = (kontoId: string, expectedRevision: number, lage: 'active' | 'suspended'): Promise<Medlem> =>
    skriver(v, (tx) => sattMedlemslage(tx, admin, { operatorId: A, kontoId, lage, expectedRevision, requestId }));
  await assert.rejects(bjud(chef, 'klart@bolag.example', 'admin'), { kod: 'finns' });
  assert.equal(await bjud(admin, 'klart@bolag.example'), null);
  assert.deepEqual(await rad(v, A, kontoId), ['member', 'active', 2]);
  assert.deepEqual(await nyaRader(v), [
    ['member.added', A, aAdmin, 'member', kontoId, 1, 2, { roll: 'member', epost: 'k***@bolag.example', av: AV_BOLAG }],
  ]);
  await assert.rejects(bjud(admin, 'klart@bolag.example'), { kod: 'finns' });

  // En öppen inbjudan dras tillbaka. Länken väljer då ett lösenord men ger inget medlemskap.
  const brev = (await bjud(admin, 'oppen@bolag.example'))!;
  const oppen = (await kontoFor(v, 'oppen@bolag.example'))!;
  assert.deepEqual((await satt(oppen, 1, 'suspended')).far, ['slapp_in']);
  await assert.rejects(bjud(admin, 'oppen@bolag.example'), { kod: 'finns' });
  // Insläppt utan lösenord: en ny länk går att få.
  assert.equal((await satt(oppen, 2, 'active')).lage, 'active');
  const ny = (await bjud(admin, 'oppen@bolag.example'))!;
  assert.notEqual(ny.lank, brev.lank);
  await satt(oppen, 3, 'suspended');
  await valjLosenord(v.app, { nyckel: ny.lank, losenord: 'personens eget provord', begaran: new Request(`${URSPRUNG}/api/prov`, { method: 'POST' }) });
  assert.deepEqual(await rad(v, A, oppen), ['member', 'suspended', 4]);
});

// partner-admin-workspace:279, partner-team-api:310
test('brevet går efter commit och aldrig när transaktionen rullas tillbaka, och svaret säger inte om kontot fanns', async (t) => {
  const v = await varld(t);
  const { huvuden } = await v.aktor('aAdmin');
  await nyttKonto(v, 'klart@bolag.example');
  const sett: unknown[] = [];
  const rutt = bjudrutt(v.app, async (brev) => {
    // PGlite har en enda anslutning. Frågan går bara fram när transaktionen är klar.
    sett.push([brev.till, await rad(v, A, (await kontoFor(v, brev.till))!)]);
  });
  const nytt = await anropa(rutt, i(huvuden, { epost: 'ny@bolag.example' }));
  const fanns = await anropa(rutt, i(huvuden, { epost: 'klart@bolag.example' }));
  assert.deepEqual([nytt.status, nytt.kropp], [200, { ok: true }]);
  assert.deepEqual(fanns, nytt);
  assert.deepEqual(sett, [['ny@bolag.example', ['member', 'invited', 1]]]);

  const fore = await avtryck(v);
  let felaktiga = 0;
  const trasig = bjudrutt(v.app, async () => { felaktiga += 1; }, () => { throw new Error('efter inbjudan'); });
  assert.equal((await anropa(trasig, i(huvuden, { epost: 'aldrig@bolag.example' }))).status, 503);
  assert.equal((await anropa(rutt, i(huvuden, { epost: 'klart@bolag.example' }))).kod, 'finns');
  assert.deepEqual([sett.length, felaktiga], [1, 0]);
  assert.deepEqual(await avtryck(v), fore);
});

// operator-admin-api:247, partner-team-api:354
for (const [rutten, tak] of [['en rutt med tak', { tak: 'inbjudan' }], ['en rutt som har glömt taket', {}]] as const) {
  test(`den sjätte inbjudan på en timme nekas, och en nekad inbjudan räknas inte: ${rutten}`, async (t) => {
    const v = await varld(t);
    const { huvuden } = await v.aktor('aAdmin');
    const rutt = bjudrutt(v.app, async (brev) => { v.brev.push(brev); }, undefined, tak);
    for (let nr = 1; nr <= 5; nr += 1) {
      assert.equal((await anropa(rutt, i(huvuden, { epost: 'inte en adress' }))).kod, 'ogiltigt');
      assert.equal((await anropa(rutt, i(huvuden, { epost: `nr${nr}@bolag.example`, roll: 'admin' }))).kod, 'nekad');
      assert.equal((await anropa(rutt, i(huvuden, { epost: `nr${nr}@bolag.example` }))).status, 200, String(nr));
    }
    const fore = await avtryck(v);
    const sjatte = await anropa(rutt, i(huvuden, { epost: 'nr6@bolag.example' }));
    assert.deepEqual([sjatte.status, sjatte.kod], [429, 'for_manga']);
    assert.deepEqual(await avtryck(v), fore);
    assert.equal(v.brev.length, 5);
    assert.equal(await kontoFor(v, 'nr6@bolag.example'), undefined);
  });
}

test('taket i bjudIn räknar personens egna inbjudningar till bolaget den senaste timmen', async (t) => {
  const v = await varld(t);
  const [chef, admin] = [await chefen(v), await administratoren(v)];
  const bjud = (vem: ScoutAktor | BolagsAktor, operatorId: string, namn: string): Promise<Brev | null> =>
    skriver(v, (tx) => bjudIn(tx, vem, { operatorId, epost: `${namn}@bolag.example`, roll: 'member', requestId }));
  /** En rad i journalen går inte att ändra, så åldern sätts när den skrivs. */
  const lagg = (antal: number, minuter: number, operatorId: string, vem: { kontoId: string }, handling: string): Promise<unknown> =>
    v.admin.query(
      `INSERT INTO identity.journal (at, operator_id, actor_id, action, subject_kind, subject_id)
       SELECT now() - make_interval(mins => $1), $2, $3, $4, 'member', 'prov' FROM generate_series(1, $5)`,
      [minuter, operatorId, vem.kontoId, handling, antal]);

  // Räknas inte för administratören: för gammalt, någon annans, ett annat bolag och en annan handling.
  await lagg(5, 61, A, admin, 'member.invited');
  await lagg(5, 1, A, chef, 'member.invited');
  await lagg(5, 1, B, admin, 'member.invited');
  await lagg(5, 1, A, admin, 'member.suspended');
  // Räknas: en medlem utan brev och en ny länk.
  await lagg(2, 55, A, admin, 'member.added');
  await lagg(2, 30, A, admin, 'account.link_sent');
  assert.notEqual(await bjud(admin, A, 'femte'), null);
  await assert.rejects(bjud(admin, A, 'sjatte'), (nej: KontoFel) => {
    // Den äldsta av de fem är 55 minuter.
    assert.ok(nej.kod === 'for_manga' && nej.vanta! > 0 && nej.vanta! <= 300, `${nej.kod} ${nej.vanta}`);
    return true;
  });
  await assert.rejects(bjud(chef, A, 'sjatte'), { kod: 'for_manga' });
  assert.notEqual(await bjud(chef, B, 'sjatte'), null);
});

// partner-team-api:118 och 144
test('teamet kräver inloggning, det egna ursprunget och en skrivande transaktion, och läsaren ändrar inget', async (t) => {
  const v = await varld(t);
  const [admin, lasare] = [await v.aktor('aAdmin'), await v.aktor('aLasare')];
  const [bjud, lage] = [bjudrutt(v.app, async (brev) => { v.brev.push(brev); }), lagesrutt(v.app)];
  const andring = { kontoId: aLasare, lage: 'suspended', expectedRevision: 1 };
  const fore = await avtryck(v);
  assert.equal((await anropa(bjud, i(new Headers(), { epost: 'ny@bolag.example' }))).status, 401);
  assert.equal((await anropa(lage, i(new Headers(), andring))).status, 401);
  for (const [namn, varde] of [['origin', 'https://annan.example'], ['sec-fetch-site', 'cross-site']] as const) {
    const huvuden = new Headers(admin.huvuden);
    huvuden.set('origin', URSPRUNG);
    huvuden.set('content-type', 'application/json');
    huvuden.set(namn, varde);
    const ut = await lage(new Request(`${URSPRUNG}/api/team`, { method: 'POST', headers: huvuden, body: JSON.stringify(andring) }), { params: Promise.resolve({}) });
    assert.equal(ut.status, 403, namn);
  }
  assert.equal((await anropa(bjud, i(lasare.huvuden, { epost: 'ny@bolag.example' }))).kod, 'nekad');
  assert.equal((await anropa(lage, i(lasare.huvuden, { ...andring, kontoId: avstangtMedlemskap, lage: 'active' }))).kod, 'nekad');
  const las = <T>(arbete: Parameters<typeof laser<T>>[1]): Promise<T> => laser(v, arbete);
  const aktor = admin.aktor;
  await assert.rejects(las((tx) => bjudIn(tx, aktor, { operatorId: A, epost: 'ny@bolag.example', roll: 'member', requestId })), { kod: 'lagring' });
  await assert.rejects(las((tx) => sattMedlemslage(tx, aktor, { ...andring, lage: 'suspended', operatorId: A, requestId })), { kod: 'lagring' });
  assert.deepEqual(await avtryck(v), fore);
  assert.equal(v.brev.length, 0);
});

// Roller och lägen -----------------------------------------------------------------------------------------------

// partner-team-api:239, operator-admin-api:176, partner-admin-workspace:185
test('rollen och läget följer revisionen, och varje ändring har en rad i journalen med den som gjorde den', async (t) => {
  const v = await varld(t);
  const [chef, admin] = [await chefen(v), await administratoren(v)];
  const val = { operatorId: A, kontoId: aLasare, requestId };
  type Vem = ScoutAktor | BolagsAktor;
  const byt = (vem: Vem, u: object, roll: Bolagsroll): Promise<Medlem> =>
    skriver(v, (tx) => bytMedlemsroll(tx, vem, { ...val, expectedRevision: 1, ...u, roll }));
  const satt = (vem: Vem, u: object, lage: 'active' | 'suspended'): Promise<Medlem> =>
    skriver(v, (tx) => sattMedlemslage(tx, vem, { ...val, expectedRevision: 1, ...u, lage }));
  const { rows: [raden] } = await v.admin.query<{ tillagd: Date }>(
    'SELECT created_at AS tillagd FROM identity.operator_memberships WHERE operator_id = $1 AND account_id = $2', [A, aLasare]);
  const lasare = { kontoId: aLasare, visningsnamn: 'Läsare A', epost: null, tillagd: raden!.tillagd };

  assert.deepEqual(await byt(chef, {}, 'admin'), { ...lasare, roll: 'admin', lage: 'active', revision: 2, far: ['roll', 'avstang'] });
  await assert.rejects(byt(chef, {}, 'member'), { kod: 'inaktuell' });
  assert.deepEqual(await rad(v, A, aLasare), ['admin', 'active', 2]);
  // Bolagets administratör rör inte en annan administratör, ingen byter roll själv, och ett nej kommer före revisionen.
  await assert.rejects(satt(admin, { expectedRevision: 2 }, 'suspended'), { kod: 'nekad' });
  await assert.rejects(satt(admin, {}, 'suspended'), { kod: 'nekad' });
  await assert.rejects(byt(admin, { expectedRevision: 2 }, 'member'), { kod: 'nekad' });
  assert.equal((await byt(chef, { expectedRevision: 2 }, 'member')).revision, 3);

  assert.deepEqual(await satt(admin, { expectedRevision: 3 }, 'suspended'), { ...lasare, roll: 'member', lage: 'suspended', revision: 4, far: ['slapp_in'] });
  // En avstängd släpps in först. Rollen byts inte, och den stängs inte av en gång till.
  await assert.rejects(byt(chef, { expectedRevision: 4 }, 'admin'), { kod: 'nekad' });
  await assert.rejects(satt(admin, { expectedRevision: 4 }, 'suspended'), { kod: 'nekad' });
  await assert.rejects(satt(admin, { expectedRevision: 3 }, 'suspended'), { kod: 'inaktuell' });
  assert.deepEqual(await satt(admin, { expectedRevision: 4 }, 'active'), { ...lasare, roll: 'member', lage: 'active', revision: 5, far: ['avstang'] });

  const post = (handling: string, av: Vem, fore: number, detalj: object): unknown[] =>
    [handling, A, av.kontoId, 'member', aLasare, fore, fore + 1, { ...detalj, av: av === chef ? AV_CHEF : AV_BOLAG }];
  assert.deepEqual(await nyaRader(v), [
    post('member.role', chef, 1, { roll: { fran: 'member', till: 'admin' } }),
    post('member.role', chef, 2, { roll: { fran: 'admin', till: 'member' } }),
    post('member.suspended', admin, 3, { roll: 'member' }),
    post('member.reactivated', admin, 4, { roll: 'member' }),
  ]);
  assert.equal((await journalen(v)).every(({ request_id }) => request_id === requestId), true);

  const fore = await avtryck(v);
  const nu = { expectedRevision: 5 };
  const nej: readonly (readonly [() => Promise<Medlem>, string])[] = [
    [() => byt(chef, nu, 'member'), 'nekad'],
    [() => byt(chef, nu, 'agare' as Bolagsroll), 'ogiltigt'],
    [() => satt(chef, nu, 'active'), 'nekad'],
    [() => satt(chef, nu, 'invited' as 'active'), 'ogiltigt'],
    [() => satt(admin, { kontoId: aAdmin }, 'suspended'), 'nekad'],
    [() => satt(chef, { kontoId: OKANT }, 'suspended'), 'saknas'],
    [() => satt(chef, { kontoId: 'x' }, 'suspended'), 'saknas'],
    // Samma person i ett annat bolag är någon annan.
    [() => satt(chef, { ...nu, operatorId: B }, 'suspended'), 'saknas'],
    ...[0, '5', 5.5, null, undefined].map((expectedRevision) => [() => satt(admin, { expectedRevision }, 'suspended'), 'inaktuell'] as const),
  ];
  for (const [nr, [forsok, kod]] of nej.entries()) await assert.rejects(forsok(), { kod }, String(nr));
  // En inbjuden byter inte roll och släpps inte in. Att dra tillbaka inbjudan provas för sig.
  await skriver(v, (tx) => skapaInbjudet(tx, { epost: 'inbjuden@bolag.example', roll: 'operator', skapadAv: aAdmin, nu: new Date() }));
  const inbjuden = (await kontoFor(v, 'inbjuden@bolag.example'))!;
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'member', 'invited')", [A, inbjuden]);
  await assert.rejects(satt(chef, { kontoId: inbjuden }, 'active'), { kod: 'nekad' });
  await assert.rejects(byt(chef, { kontoId: inbjuden }, 'admin'), { kod: 'nekad' });
  await v.admin.query('DELETE FROM identity.operator_memberships WHERE account_id = $1', [inbjuden]);
  await v.admin.query('DELETE FROM identity.account_tokens');
  await v.admin.query('DELETE FROM identity.account_logins WHERE account_id = $1', [inbjuden]);
  await v.admin.query('DELETE FROM identity.accounts WHERE id = $1', [inbjuden]);
  assert.deepEqual(await avtryck(v), fore);
});

// operator-admin-api:154
test('bolaget har alltid en aktiv administratör kvar', async (t) => {
  const v = await varld(t);
  const chef = await chefen(v);
  const val = { operatorId: A, kontoId: aAdmin, expectedRevision: 1, requestId };
  const sank = (u: object = {}): Promise<Medlem> => skriver(v, (tx) => bytMedlemsroll(tx, chef, { ...val, ...u, roll: 'member' }));
  const stang = (u: object = {}): Promise<Medlem> => skriver(v, (tx) => sattMedlemslage(tx, chef, { ...val, ...u, lage: 'suspended' }));
  const fore = await avtryck(v);
  await assert.rejects(stang(), { kod: 'sista_admin' });
  await assert.rejects(sank(), { kod: 'sista_admin' });
  assert.deepEqual(await avtryck(v), fore);
  // Revisionen prövas före den sista administratören.
  await assert.rejects(sank({ expectedRevision: 2 }), { kod: 'inaktuell' });
  // En administratör som bara är inbjuden räknas inte.
  await skriver(v, (tx) => bjudIn(tx, chef, { operatorId: A, epost: 'inbjuden@bolag.example', roll: 'admin', requestId }));
  await assert.rejects(stang(), { kod: 'sista_admin' });

  await nyttKonto(v, 'andra@bolag.example');
  await skriver(v, (tx) => bjudIn(tx, chef, { operatorId: A, epost: 'andra@bolag.example', roll: 'admin', requestId }));
  assert.deepEqual([(await stang()).lage, await rad(v, A, aAdmin)], ['suspended', ['admin', 'suspended', 2]]);
  await assert.rejects(sank({ kontoId: await kontoFor(v, 'andra@bolag.example') }), { kod: 'sista_admin' });
});

// Prövningen under låset -----------------------------------------------------------------------------------------

// partner-team-api:280, partner-admin-workspace:206, 239 och 266
test('det som ändras mellan ruttens prövning och låset räknas, och då skrivs inget', async (t) => {
  const v = await varld(t);
  await nyttKonto(v, 'andra@bolag.example');
  let emellan: (() => Promise<unknown>) | null = null;
  // Rutten har läst aktören. Ändringen är sparad innan transaktionen öppnas.
  const pool: Databaspool = {
    ...v.webb,
    async connect() {
      const andra = emellan;
      emellan = null;
      await andra?.();
      return v.webb.connect();
    },
  };
  const app = skapaApp({
    ursprung: URSPRUNG, pool: async () => pool, mejl: null, lankvag: '/valj-losenord', sidor: [{ vag: '/valj-losenord', sok: ['t'] }],
    klientadress: () => '203.0.113.3', logg: () => {},
  });
  const medlem = (kontoId: string, till: string): Promise<unknown> =>
    v.admin.query(`UPDATE identity.operator_memberships SET ${till} WHERE operator_id = $1 AND account_id = $2`, [A, kontoId]);
  const fall: readonly (readonly [string, string, () => Promise<unknown>, () => Promise<unknown>])[] = [
    ['aktören stängs av', 'saknas', () => medlem(aAdmin, "status = 'suspended'"), () => medlem(aAdmin, "status = 'active'")],
    ['aktören sänks till läsare', 'nekad', () => medlem(aAdmin, "role = 'member'"), () => medlem(aAdmin, "role = 'admin'")],
    ['bolaget stängs av', 'saknas',
      () => v.admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [A]),
      () => v.admin.query("UPDATE identity.operators SET status = 'active' WHERE id = $1", [A])],
    ['sessionen tas bort', 'ej_inloggad', () => v.admin.query('DELETE FROM identity.sessions WHERE account_id = $1', [aAdmin]), async () => {}],
  ];
  const fore = await avtryck(v);
  const andring = { kontoId: aLasare, lage: 'suspended', expectedRevision: 1 };
  const bjud = bjudrutt(app, async (brev) => { v.brev.push(brev); });
  for (const [vad, kod, gor, angra] of fall) {
    for (const [rutt, kropp] of [[bjud, { epost: 'ny@bolag.example' }], [lagesrutt(app), andring]] as const) {
      const { huvuden } = await v.aktor('aAdmin');
      emellan = gor;
      assert.equal((await anropa(rutt, i(huvuden, kropp))).kod, kod, vad);
      assert.equal(emellan, null, 'ändringen hann göras');
      await angra();
      assert.deepEqual(await avtryck(v), fore, vad);
    }
  }
  // Målet är administratör när låset väl är taget.
  const { huvuden } = await v.aktor('aAdmin');
  emellan = () => medlem(aLasare, "role = 'admin'");
  assert.equal((await anropa(lagesrutt(app), i(huvuden, andring))).kod, 'nekad');
  assert.deepEqual(await rad(v, A, aLasare), ['admin', 'active', 1]);
  emellan = () => medlem(aLasare, "role = 'member', revision = 7");
  assert.equal((await anropa(lagesrutt(app), i(huvuden, andring))).kod, 'inaktuell');
  assert.deepEqual([await journalen(v), v.brev], [[], []]);
  assert.equal((await anropa(lagesrutt(app), i(huvuden, { ...andring, expectedRevision: 7 }))).status, 200);
});
