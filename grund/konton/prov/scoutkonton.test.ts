// Scouts egna konton, som rollen webb. Mejlet går till en lista i minnet, och journalen är en egen skrivare.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { loggaIn } from '../inloggning.ts';
import { valjMedLank } from '../lank.ts';
import type { Roll, Vy } from '../roller.ts';
import { bjudInScout, bytRoll, lasScoutkonton, skickaOm, taBortScout } from '../scoutkonton.ts';
import { lasAktor, utfardaSession } from '../session.ts';
import { oppen, skyddad } from '../skydd.ts';
import { sattSpelarlosenord } from '../spelarlosenord.ts';
import { svar } from '../svar.ts';
import type { App, Brev, Journalrad, Journalskrivare, Mejl, Rutt, ScoutAktor } from '../typer.ts';
import { nyApp, sessionskaka, URSPRUNG } from './hjalp.ts';

const NY = 'ny.chef@scout.example';
const OKANT = '00000000-0000-4000-8000-0000000009ff';

interface Prov {
  admin: Databaspool;
  webb: Databaspool;
  app: App;
  mejl: Mejl;
  brev: Brev[];
  rader: Journalrad[];
  journal: Journalskrivare;
  mejlet: { gar: boolean };
}
/** Riktig klocka: länkens tid räknas från databasens. */
async function prov(t: TestContext, val: { tom?: boolean } = {}): Promise<Prov> {
  const db = await nyPglite(t);
  if (!val.tom) await laggInFixtur(db.pool);
  const [webb, brev, rader, mejlet] = [db.som('webb'), [] as Brev[], [] as Journalrad[], { gar: true }];
  const mejl: Mejl = {
    async skicka(ett) {
      // PGlite har en enda anslutning. Frågan går bara fram när transaktionen är klar.
      const { rows } = await db.pool.query('SELECT digest FROM identity.account_tokens');
      assert.notEqual(rows.length, 0, 'Länken är sparad innan brevet går.');
      brev.push(ett);
      return { skickat: mejlet.gar };
    },
  };
  const app = nyApp(webb, { mejl, klocka: () => new Date() });
  return { admin: db.pool, webb, app, mejl, brev, rader, mejlet, journal: async (_tx, rad) => { rader.push(rad); } };
}
interface Svarat { status: number; kropp: Record<string, unknown>; cookie: string; text: string }
async function anropa(rutt: Rutt, kropp: unknown, cookie = ''): Promise<Svarat> {
  const ut = await rutt(new Request(`${URSPRUNG}/api/konton`, {
    method: 'POST', body: JSON.stringify(kropp),
    headers: { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie },
  }), { params: Promise.resolve({}) });
  const text = await ut.text();
  return { status: ut.status, kropp: JSON.parse(text) as Record<string, unknown>, cookie: ut.headers.getSetCookie()[0]?.split(';')[0] ?? '', text };
}
const som = <T>(ra: unknown): T => ra as T;

/** Rutterna som ytan skriver dem: brevet går efter commit, och svaret säger om det gick. */
function rutter({ app, journal, mejl }: Prov): Record<'bjudIn' | 'skickaOm' | 'taBort' | 'loggaIn' | 'valj', Rutt> {
  const skicka = (brev: Brev) => async () => {
    const { skickat } = await mejl.skicka(brev);
    return svar(200, { slag: brev.slag, skickat });
  };
  return {
    bjudIn: skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in', tak: 'inbjudan', indata: som<{ epost: string; roll: Roll }> },
      async ({ tx, aktor, indata }) => skicka(await bjudInScout(tx, aktor, indata, journal))),
    skickaOm: skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in', tak: 'inbjudan', indata: som<{ kontoId: string }> },
      async ({ tx, aktor, indata }) => skicka(await skickaOm(tx, aktor, indata, journal))),
    taBort: skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.tabort', indata: som<{ kontoId: string }> },
      async ({ tx, aktor, indata }) => { await taBortScout(tx, aktor, indata, journal); return svar(200, { ok: true }); }),
    loggaIn: oppen(app, { slag: 'skriv', indata: som<{ namn: string; losenord: string }> }, ({ indata, begaran }) =>
      loggaIn(app, { ...indata, ytor: ['scout'], begaran })),
    valj: oppen(app, { slag: 'skriv', indata: som<{ nyckel: string; losenord: string }> }, ({ indata, begaran }) =>
      valjMedLank(app, { ...indata, ytor: ['scout'], begaran }, async () => {})),
  };
}
const kakaFor = (webb: Databaspool, kontoId: string): Promise<string> => sessionskaka(webb, kontoId, 'scout', new Date());
const aktorFor = async (webb: Databaspool, kontoId: string, vy: Vy = 'chef'): Promise<ScoutAktor> =>
  lasAktor(webb, new Headers({ cookie: await kakaFor(webb, kontoId) }), { yta: 'scout', vy, nu: new Date() });

/** Listan läses i samma ögonblicksbild som aktören, som i en läsande rutt. */
const lasKonton = (webb: Databaspool, cookie: string, vy: Vy): ReturnType<typeof lasScoutkonton> =>
  transaktion(webb, async (tx) => lasScoutkonton(tx, await lasAktor(tx, new Headers({ cookie }), { yta: 'scout', vy, nu: new Date() })), { lage: 'las' });

/** Ett Scoutkonto till, med fixturens lösenord om inget annat sägs. */
async function nyttKonto(admin: Databaspool, val: { roll?: Roll; losenord?: boolean; epost?: string; status?: string } = {}): Promise<string> {
  const { rows } = await admin.query<{ id: string }>(
    `INSERT INTO identity.accounts (role, display_name, status, password_salt, password_hash)
     SELECT $1, 'Konto till', $2, CASE WHEN $3 THEN password_salt END, CASE WHEN $3 THEN password_hash END
     FROM identity.accounts WHERE id = $4 RETURNING id`,
    [val.roll ?? 'admin', val.status ?? 'active', val.losenord ?? true, ID.konton.scout],
  );
  const { id } = rows[0]!;
  if (val.epost) await admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [val.epost, id]);
  return id;
}
/** Allt som funktionerna får ändra. */
async function bild(admin: Databaspool): Promise<Rad[][]> {
  const tabeller = ['accounts', 'account_logins', 'account_tokens', 'sessions'];
  const ut: Rad[][] = [];
  for (const tabell of tabeller) ut.push((await admin.query(`SELECT to_jsonb(r)::text AS rad FROM identity.${tabell} r ORDER BY 1`)).rows);
  return ut;
}
const lankar = async (admin: Databaspool): Promise<Rad[]> =>
  (await admin.query('SELECT digest, account_id, kind, extract(epoch FROM expires_at - now())::float8 / 3600 AS timmar FROM identity.account_tokens')).rows;

test('det första Scoutkontot bjuder in en till, som väljer lösenord, loggar in, tas bort och nekas vid nästa anrop', async (t) => {
  const p = await prov(t, { tom: true });
  await skapaForstaScoutkonto(p.admin, { anvandarnamn: 'forsta', visningsnamn: 'Första kontot', losenord: PROVLOSENORD });
  const r = rutter(p);
  const forsta = await anropa(r.loggaIn, { namn: 'forsta', losenord: PROVLOSENORD });
  assert.deepEqual([forsta.status, forsta.kropp], [200, { yta: 'scout', vyer: ['chef', 'utvecklare'] }]);

  const bjuden = await anropa(r.bjudIn, { epost: ` ${NY.toUpperCase()} `, roll: 'admin' }, forsta.cookie);
  assert.deepEqual([bjuden.status, bjuden.kropp], [200, { slag: 'invite', skickat: true }]);
  const [brev] = p.brev;
  assert.deepEqual({ ...brev, lank: '' }, { till: NY, slag: 'invite', lank: '', mottagare: 'scout' });
  assert.equal(bjuden.text.includes(brev!.lank), false);
  const [lank] = await lankar(p.admin);
  assert.notEqual(lank!.digest, brev!.lank);
  assert.ok(Math.abs((lank!.timmar as number) - 72) < 0.1);
  const kontoId = lank!.account_id as string;
  assert.deepEqual((await anropa(r.bjudIn, { epost: NY, roll: 'admin' }, forsta.cookie)).kropp.kod, 'upptaget');

  // Kontot går inte att logga in på förrän lösenordet är valt.
  const losenord = 'valt av personen';
  assert.equal((await anropa(r.loggaIn, { namn: NY, losenord })).status, 401);
  assert.equal((await anropa(r.valj, { nyckel: brev!.lank, losenord })).status, 200);
  const andra = await anropa(r.loggaIn, { namn: NY, losenord });
  assert.equal(andra.status, 200);
  const lista = async (): Promise<unknown> =>
    (await lasKonton(p.webb, forsta.cookie, 'chef')).map(({ roll, status, klart, epost }) => ({ roll, status, klart, epost }));
  const enAdmin = { roll: 'admin', status: 'active', klart: true };
  assert.deepEqual(await lista(), [{ ...enAdmin, epost: null }, { ...enAdmin, epost: NY }]);

  assert.equal((await anropa(r.taBort, { kontoId }, forsta.cookie)).status, 200);
  const nekat = await anropa(r.bjudIn, { epost: 'en.till@scout.example', roll: 'admin' }, andra.cookie);
  assert.deepEqual([nekat.status, nekat.kropp.kod], [401, 'ej_inloggad']);
  assert.equal((await anropa(r.loggaIn, { namn: NY, losenord })).status, 401);
  assert.deepEqual(await lista(), [{ ...enAdmin, epost: null }]);
  // Raden finns kvar åt journalen, och e-posten är ledig igen.
  assert.equal((await p.admin.query('SELECT status FROM identity.accounts WHERE id = $1', [kontoId])).rows[0]!.status, 'closed');
  assert.equal((await anropa(r.bjudIn, { epost: NY, roll: 'admin' }, forsta.cookie)).status, 200);

  assert.deepEqual(p.rader.map(({ handling, slag, operatorId, detalj }) => ({ handling, slag, operatorId, detalj })), [
    { handling: 'account.invited', slag: 'account', operatorId: null, detalj: { epost: 'n***@scout.example', roll: 'admin' } },
    { handling: 'account.removed', slag: 'account', operatorId: null, detalj: { roll: 'admin', epost: 'n***@scout.example' } },
    { handling: 'account.invited', slag: 'account', operatorId: null, detalj: { epost: 'n***@scout.example', roll: 'admin' } },
  ]);
  for (const rad of p.rader) assert.equal(rad.requestId, rad.aktor.begaran);
});

test('ett fel i länken, ett upptaget namn eller ett fel i rutten lämnar inget konto och skickar inget brev', async (t) => {
  const p = await prov(t);
  await p.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", ['spelare@bolag.example', ID.spelare.a1]);
  const cookie = await kakaFor(p.webb, ID.konton.scout);
  const { bjudIn } = rutter(p);
  const fore = await bild(p.admin);
  for (const epost of ['spelare@bolag.example', 'SPELARE@bolag.example']) {
    assert.equal((await anropa(bjudIn, { epost, roll: 'admin' }, cookie)).kropp.kod, 'upptaget');
  }
  const faller = skyddad(p.app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in', indata: som<{ epost: string; roll: Roll }> },
    async ({ tx, aktor, indata }) => {
      const brev = await bjudInScout(tx, aktor, indata, p.journal);
      if (brev) throw new Error('HEMLIG text');
      return async () => { p.brev.push(brev); return svar(200, {}); };
    });
  const ut = await anropa(faller, { epost: NY, roll: 'admin' }, cookie);
  assert.equal(ut.status, 503);
  assert.doesNotMatch(ut.text, /HEMLIG/);
  await p.admin.query(`CREATE FUNCTION identity.provfel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'HEMLIG'; END $$`);
  await p.admin.query('CREATE TRIGGER provfel BEFORE INSERT ON identity.account_tokens FOR EACH ROW EXECUTE FUNCTION identity.provfel()');
  assert.equal((await anropa(bjudIn, { epost: NY, roll: 'admin' }, cookie)).status, 503);
  assert.deepEqual(await bild(p.admin), fore);
  assert.deepEqual(p.brev, []);
});

test('en ny länk ersätter den gamla, och ett mejl som inte gick sägs i svaret utan att något ändras', async (t) => {
  const p = await prov(t);
  const cookie = await kakaFor(p.webb, ID.konton.scout);
  const r = rutter(p);
  p.mejlet.gar = false;
  assert.deepEqual((await anropa(r.bjudIn, { epost: NY, roll: 'admin' }, cookie)).kropp, { slag: 'invite', skickat: false });
  const [forst] = await lankar(p.admin);
  const kontoId = forst!.account_id as string;
  assert.deepEqual((await anropa(r.skickaOm, { kontoId }, cookie)).kropp, { slag: 'invite', skickat: false });
  const efter = await lankar(p.admin);
  assert.deepEqual(efter.map(({ account_id, kind }) => [account_id, kind]), [[kontoId, 'invite']]);
  assert.notEqual(efter[0]!.digest, forst!.digest);
  // Den gamla länken är död, den nya går att använda trots att mejlet inte gick.
  const losenord = 'valt av personen';
  assert.equal((await anropa(r.valj, { nyckel: p.brev[0]!.lank, losenord })).status, 404);
  assert.equal((await anropa(r.valj, { nyckel: p.brev[1]!.lank, losenord })).status, 200);

  // Den som har valt lösenord får en återställning, med kortare tid. Lösenordet gäller tills länken används.
  assert.deepEqual((await anropa(r.skickaOm, { kontoId }, cookie)).kropp, { slag: 'reset', skickat: false });
  const [reset] = await lankar(p.admin);
  assert.equal(reset!.kind, 'reset');
  assert.ok(Math.abs((reset!.timmar as number) - 2) < 0.1);
  assert.equal((await anropa(r.loggaIn, { namn: NY, losenord })).status, 200);
  assert.deepEqual(p.rader.map(({ handling, detalj }) => [handling, detalj]), [
    ['account.invited', { epost: 'n***@scout.example', roll: 'admin' }],
    ['account.link_sent', { epost: 'n***@scout.example', slag: 'invite' }],
    ['account.link_sent', { epost: 'n***@scout.example', slag: 'reset' }],
  ]);
  for (const { lank } of p.brev) assert.equal(JSON.stringify(p.rader).includes(lank), false);
});

test('vyn Utvecklare, en annan roll, det egna kontot och konton utanför Scout nekas innan något skrivs', async (t) => {
  const p = await prov(t);
  const [annan, stangd, sparrad, utanEpost] = [
    await nyttKonto(p.admin, { epost: 'annan@scout.example' }), await nyttKonto(p.admin), await nyttKonto(p.admin, { status: 'blocked' }), await nyttKonto(p.admin),
  ];
  await p.admin.query("UPDATE identity.accounts SET status = 'closed', closed_at = now() WHERE id = $1", [stangd]);
  const chef = await aktorFor(p.webb, ID.konton.scout);
  const utvecklare = await aktorFor(p.webb, ID.konton.scout, 'utvecklare');
  const baraUtvecklare = await aktorFor(p.webb, await nyttKonto(p.admin, { roll: 'developer' }), 'utvecklare');
  const cookie = await kakaFor(p.webb, ID.konton.scout);
  const fore = await bild(p.admin);
  const nekas = (gor: Parameters<typeof transaktion<unknown>>[1], kod: string, om?: string): Promise<void> =>
    assert.rejects(transaktion(p.webb, gor), { kod }, om);

  for (const aktor of [utvecklare, baraUtvecklare]) {
    await nekas((tx) => bjudInScout(tx, aktor, { epost: NY, roll: 'admin' }, p.journal), 'nekad');
    await nekas((tx) => skickaOm(tx, aktor, { kontoId: annan }, p.journal), 'nekad');
    await nekas((tx) => bytRoll(tx, aktor, { kontoId: annan, roll: 'admin' }, p.journal), 'nekad');
    await nekas((tx) => taBortScout(tx, aktor, { kontoId: annan }, p.journal), 'nekad');
    await nekas((tx) => sattSpelarlosenord(tx, aktor, { kontoId: ID.spelare.a1, losenord: PROVLOSENORD, skal: 'Provet' }, p.journal), 'nekad');
  }
  await assert.rejects(lasKonton(p.webb, cookie, 'utvecklare'), { kod: 'nekad' });
  // Bara admin går att dela ut än.
  for (const roll of ['operator', 'player', 'chief', 'developer', 'superadmin', '']) {
    await nekas((tx) => bjudInScout(tx, chef, { epost: NY, roll: roll as Roll }, p.journal), 'ogiltigt', roll);
    await nekas((tx) => bytRoll(tx, chef, { kontoId: annan, roll: roll as Roll }, p.journal), 'ogiltigt', roll);
  }
  await nekas((tx) => bjudInScout(tx, chef, { epost: 'inte-en-adress', roll: 'admin' }, p.journal), 'ogiltigt');
  // Ingen ändrar sig själv.
  await nekas((tx) => bytRoll(tx, chef, { kontoId: chef.kontoId, roll: 'admin' }, p.journal), 'nekad');
  await nekas((tx) => taBortScout(tx, chef, { kontoId: chef.kontoId }, p.journal), 'nekad');
  // Ett bolagskonto och en spelare finns inte härifrån sett, så ingen kan ge dem en länk eller en roll.
  for (const kontoId of [ID.konton.aAdmin, ID.spelare.a1, OKANT, 'inte-ett-id']) {
    await nekas((tx) => skickaOm(tx, chef, { kontoId }, p.journal), 'saknas', kontoId);
    await nekas((tx) => bytRoll(tx, chef, { kontoId, roll: 'admin' }, p.journal), 'saknas', kontoId);
    await nekas((tx) => taBortScout(tx, chef, { kontoId }, p.journal), 'saknas', kontoId);
  }
  await nekas((tx) => taBortScout(tx, chef, { kontoId: stangd }, p.journal), 'stangt');
  await nekas((tx) => bytRoll(tx, chef, { kontoId: stangd, roll: 'admin' }, p.journal), 'stangt');
  for (const kontoId of [stangd, sparrad]) await nekas((tx) => skickaOm(tx, chef, { kontoId }, p.journal), 'stangt');
  await nekas((tx) => skickaOm(tx, chef, { kontoId: utanEpost }, p.journal), 'ogiltigt');
  assert.deepEqual(await bild(p.admin), fore);
  assert.deepEqual(p.rader, []);
});

test('en ny roll stänger kontots sessioner, och samma roll en gång till ändrar inget', async (t) => {
  const p = await prov(t);
  const chief = await nyttKonto(p.admin, { roll: 'chief' });
  const [chef, cookie] = [await aktorFor(p.webb, ID.konton.scout), await kakaFor(p.webb, chief)];
  const byt = (): Promise<void> => transaktion(p.webb, (tx) => bytRoll(tx, chef, { kontoId: chief, roll: 'admin' }, p.journal));
  await byt();
  await assert.rejects(lasAktor(p.webb, new Headers({ cookie }), { yta: 'scout', vy: 'chef', nu: new Date() }), { kod: 'ej_inloggad' });
  const efter = await bild(p.admin);
  await byt();
  assert.deepEqual(await bild(p.admin), efter);
  assert.deepEqual(p.rader.map(({ handling, id, detalj }) => [handling, id, detalj]), [['account.role', chief, { fran: 'chief', till: 'admin' }]]);
});

test('den sista administratören som kan logga in går inte att ta bort', async (t) => {
  const p = await prov(t);
  // Varken en öppen inbjudan, ett spärrat konto eller en annan roll räknas som någon som är kvar.
  const inbjuden = await nyttKonto(p.admin, { losenord: false });
  await nyttKonto(p.admin, { status: 'blocked' });
  const chief = await aktorFor(p.webb, await nyttKonto(p.admin, { roll: 'chief' }));
  const taBort = (kontoId: string): Promise<void> => transaktion(p.webb, (tx) => taBortScout(tx, chief, { kontoId }, p.journal));
  const fore = await bild(p.admin);
  await assert.rejects(taBort(ID.konton.scout), { kod: 'sista_admin' });
  assert.deepEqual(await bild(p.admin), fore);
  await taBort(inbjuden);
  await nyttKonto(p.admin);
  await taBort(ID.konton.scout);
  assert.equal((await p.admin.query('SELECT status FROM identity.accounts WHERE id = $1', [ID.konton.scout])).rows[0]!.status, 'closed');
  assert.deepEqual((await p.admin.query('SELECT 1 FROM identity.account_logins WHERE name_key = $1', [INLOGGNING.scout])).rows, []);
});

test('ett fel i journalen rullar tillbaka varje ändring', async (t) => {
  const p = await prov(t);
  const mal = await nyttKonto(p.admin, { roll: 'chief', epost: 'annan@scout.example' });
  const chef = await aktorFor(p.webb, ID.konton.scout);
  await kakaFor(p.webb, mal);
  await transaktion(p.webb, (tx) => utfardaSession(tx, { kontoId: ID.spelare.a1, yta: 'player', nu: new Date() }));
  await transaktion(p.webb, (tx) => skickaOm(tx, chef, { kontoId: mal }, p.journal));
  const fore = await bild(p.admin);
  let anrop = 0;
  const faller: Journalskrivare = async (tx) => {
    // Ändringen är gjord när journalen skrivs. Därför syns det om den blir kvar.
    anrop += 1;
    assert.notDeepEqual(await bild(som<Databaspool>(tx)), fore);
    throw new Error('Journalen gick inte att skriva.');
  };
  const andringar: Parameters<typeof transaktion<unknown>>[1][] = [
    (tx) => bjudInScout(tx, chef, { epost: NY, roll: 'admin' }, faller),
    (tx) => skickaOm(tx, chef, { kontoId: mal }, faller),
    (tx) => bytRoll(tx, chef, { kontoId: mal, roll: 'admin' }, faller),
    (tx) => taBortScout(tx, chef, { kontoId: mal }, faller),
    (tx) => sattSpelarlosenord(tx, chef, { kontoId: ID.spelare.a1, losenord: 'ett nytt provord 1', skal: 'Provet' }, faller),
  ];
  for (const andra of andringar) {
    await assert.rejects(transaktion(p.webb, andra), /Journalen/);
    assert.deepEqual(await bild(p.admin), fore);
  }
  assert.equal(anrop, andringar.length);
});

test('två administratörer som tar bort varandra samtidigt: en är kvar, och ingen låser fast sig', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const pooler = [db.som('webb'), db.som('webb')] as const;
  const kvar = async (): Promise<string[]> => (await db.admin.query<{ id: string }>(
    "SELECT id FROM identity.accounts WHERE role = 'admin' AND status = 'active'",
  )).rows.map(({ id }) => id);
  for (let varv = 0; varv < 6; varv++) {
    await nyttKonto(db.admin);
    const par = await kvar();
    assert.equal(par.length, 2);
    const aktorer = [await aktorFor(pooler[0], par[0]!), await aktorFor(pooler[1], par[1]!)] as const;
    const utfall = await Promise.allSettled([0, 1].map((nr) => transaktion(pooler[nr]!, (tx) =>
      taBortScout(tx, aktorer[nr]!, { kontoId: par[1 - nr]! }, async () => {}))));
    const nej = utfall.flatMap((ett) => (ett.status === 'rejected' ? [(ett.reason as { kod: string }).kod] : []));
    assert.deepEqual(nej, ['ej_inloggad'], `varv ${varv}`);
    assert.deepEqual(await kvar(), [par[utfall[0]!.status === 'fulfilled' ? 0 : 1]]);
  }
});

test('två som tar bort var sin av de två sista administratörerna köar, och den andra nekas', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const pooler = [db.som('webb'), db.som('webb')] as const;
  const mal = [ID.konton.scout, await nyttKonto(db.admin)];
  const aktorer = [
    await aktorFor(pooler[0], await nyttKonto(db.admin, { roll: 'chief' })), await aktorFor(pooler[1], await nyttKonto(db.admin, { roll: 'chief' })),
  ] as const;
  const [tagen, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forsta = transaktion(pooler[0], async (tx) => {
    await taBortScout(tx, aktorer[0], { kontoId: mal[0]! }, async () => {});
    tagen.resolve();
    await slapp.promise;
  });
  await Promise.race([tagen.promise, forsta]);
  let klar = false;
  const andra = transaktion(pooler[1], (tx) => taBortScout(tx, aktorer[1], { kontoId: mal[1]! }, async () => {}))
    .then(() => 'borta', (fel: { kod: string }) => fel.kod).finally(() => { klar = true; });
  // Den andra ska vänta tills den första har sparat, annars räknar båda med varandras administratör.
  for (const slut = Date.now() + 500; Date.now() < slut && !klar;) await db.admin.query('SELECT pg_sleep(0.05)');
  const vantade = !klar;
  slapp.resolve();
  await forsta;
  assert.deepEqual([vantade, await andra], [true, 'sista_admin']);
});
