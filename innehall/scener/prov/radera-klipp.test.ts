// Ett klipp raderas medan spel, bord och scener kan ha det: hela ordningen som ytan följer, med två anslutningar mot en riktig
// PostgreSQL. Ett klipp som något använder dras bara tillbaka, och den som kommer sist ser vad den första gjorde.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import { lasBolagDelat } from '@scout/grund-bolag';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { lasAnvandning, sattLage, skapaSpel, type Spel, tilldelaScen } from '@scout/grund-publicering';
import type { Klippref } from '@scout/innehall-rorelsescheman/format';
import { lasDealernsRorelser, lasKlippval, taBortKlipp } from '@scout/innehall-rorelsescheman/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { frysDocka, lasKlippscener, lasPublikScen, sattScenlage, skapaUtkast, sparaScenversion, taKlippfiler } from '../lagring.ts';
import { EGEN, laggInSpelbar, LISTAN, valj } from './hjalp-klippval.ts';
import { DEALERN, VALEN } from './hjalp-utlagt.ts';
import { baraPublikt, kopiera, nyFil, nyttId, publicera, raden } from './hjalp.ts';
import { iKo, osparad, utfor } from './samtidigt.ts';

const { a } = ID.bolag;
const skapadAv = ID.konton.scout;
/** SCEN har klippet i version 1, och inget bolag har den. ANNAN har det inte, och Bolag A får välja den. */
const [SCEN, ANNAN] = [nyttId(2401), nyttId(2402)];
/** Dealerns egen rörelse, en variant på vilan. Filerna är rörelsens och den bakade. */
const KLIPP: Klippref = { slag: 'rorelse', ...EGEN };
const FILERNA = [nyttId(3101), nyttId(3102)];
const INAKTUELL = { kod: 'inaktuell', status: 409 };
const EJ_GODKAND = { kod: 'scen_ej_godkand' };

const lasScen = (sceneId: string) => async (tx: Tx) => {
  const svar = await sparaScenversion(tx, { sceneId, expectedRevision: 1, skapadAv, nu: NU });
  assert.ok('version' in svar, svar.utfall);
  return [svar.utfall, svar.version];
};

async function varld(t: TestContext) {
  const databas = await nyProvdatabas(t);
  const { admin } = databas;
  await laggInFixtur(admin);
  const [webb, studio] = [databas.som('webb'), databas.som('studio')];
  await laggInSpelbar(admin, studio);
  for (const [sceneId, namn] of [[ANNAN, 'Provscen 2'], [SCEN, 'Provscen']] as const) {
    await transaktion(studio, (tx) => skapaUtkast(tx, { sceneId, namn, utkast: VALEN, skapadAv, nu: NU }));
  }
  await transaktion(studio, lasScen(ANNAN));
  assert.equal(await valj(studio, EGEN, 'variant'), 'sparat');
  await transaktion(studio, lasScen(SCEN));

  const inloggning = { som: () => webb };
  const { aktor: scout } = await provaktor(inloggning, 'scout', { vy: 'utvecklare' });
  const { aktor: bolagA } = await provaktor(inloggning, 'aAdmin');
  const tilldelas = (sceneId: string) => transaktion(webb, (tx) => tilldelaScen(tx, scout, { operatorIds: [a], sceneId, requestId: randomUUID() }));
  await tilldelas(ANNAN);

  const rader = async (db: Databaspool, sql: string) => (await db.query(sql)).rows;
  return {
    admin, webb, studio, scout, tilldelas,
    laggUndan: (undanlagd: boolean) => transaktion(studio, (tx) => sattScenlage(tx, { sceneId: SCEN, undanlagd })),
    nyttSpel: async (): Promise<Spel> =>
      (await transaktion(webb, (tx) => skapaSpel(tx, bolagA, { operatorId: a, spel: 'blackjack', namn: 'Provspelet', adress: null, requestId: randomUUID() }))).spel,
    laggPa: (spel: Spel, sceneId: string, version = 1) => (tx: Tx) => publicera(tx, bolagA, spel, { sceneId, version }),
    pausa: (spel: Spel) => transaktion(webb, (tx) => sattLage(tx, bolagA, { operatorId: a, gameId: spel.id, lage: 'paused', expectedRevision: spel.revision, requestId: randomUUID() })),
    begarda: () => rader(admin, 'SELECT id, delete_requested_at AS nar FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY id'),
    valet: () => raden(admin, 'studio.clip_choices', `motion_id = '${EGEN.id}'`),
    /** Allt som är låst: scenversionerna, schemana, bakningarna och vyn över filerna. */
    last: () => Promise.all(['scene_versions', 'motion_schedules', 'motion_schedule_items', 'motion_bakes', 'locked_scene_assets'].map((tabell) =>
      rader(admin, `SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY to_jsonb(r)::text`))),
  };
}
type Varld = Awaited<ReturnType<typeof varld>>;

// Ordningen som ytan följer --------------------------------------------------------------------------------------------

const klippen = { dealerId: DEALERN, klipp: [KLIPP] };
async function lasLaget(v: Varld, tx: Tx) {
  const scener = (await lasKlippscener(tx, klippen)).flatMap((ett) => ett.scener);
  return { scener, spelen: await lasAnvandning(tx, v.scout, scener) };
}

/** 1. En läsande transaktion: bolagen som ska låsas, och revisionen som skärmen visar. */
const forbered = (v: Varld) => transaktion(v.studio, async (tx) => ({
  bolagen: (await lasLaget(v, tx)).spelen.map(({ bolag }) => bolag.id),
  revision: (await lasKlippval(tx, DEALERN)).val[0]?.revision ?? null,
}), { lage: 'las' });

/** 2 till 4. `fore` körs före sista steget. */
async function skriv(v: Varld, tx: Tx, { bolagen, revision }: Awaited<ReturnType<typeof forbered>>, fore = (): void => {}) {
  await lasBolagDelat(tx, bolagen);
  const ids = await taKlippfiler(tx, klippen);
  const { scener, spelen } = await lasLaget(v, tx);
  if (spelen.some(({ bolag }) => !bolagen.includes(bolag.id))) throw new SakertFel('inaktuell', 409);
  const lage = spelen.length === 0 && !scener.some(({ valbar }) => valbar) ? 'raderad' : 'tillbakadragen';
  const { utfall } = await taBortKlipp(tx, { dealerId: DEALERN, klipp: KLIPP, revision, lage, av: skapadAv }, {
    film: async () => null, kartan: (db) => lasDealernsRorelser(db, { dealerId: DEALERN, lista: LISTAN }),
  });
  fore();
  if (lage === 'raderad') await begarRadering(tx, { ids, friaVersioner: scener });
  return [lage, utfall];
}
async function radera(v: Varld) {
  const forst = await forbered(v);
  return utfor(v.studio, (tx) => skriv(v, tx, forst));
}

// Proven ---------------------------------------------------------------------------------------------------------------

test('ett klipp som något använder dras bara tillbaka, och raderas en enda gång när inget använder det längre', async (t) => {
  const v = await varld(t);
  const { admin, webb } = v;
  const last = await v.last();
  const barabortdraget = async (vad: string, utfall: string): Promise<void> => {
    assert.deepEqual(await radera(v), ['tillbakadragen', utfall], vad);
    assert.deepEqual(await v.begarda(), [], vad);
  };
  await v.tilldelas(SCEN);
  await barabortdraget('en valbar scen utan spel', 'sparat');

  const oppet = await utfor(webb, v.laggPa(await v.nyttSpel(), SCEN));
  await v.laggUndan(true);
  await barabortdraget('ett öppet spel', 'oforandrat');
  const pausat = await v.pausa(oppet);
  assert.equal(pausat.lage, 'paused');
  await barabortdraget('ett pausat spel', 'oforandrat');

  // Spelet visar en annan scen, men bordet spelar klart den förra.
  const bordet = (version: number) => admin.query('UPDATE play.tables SET game_version = $2 WHERE game_id = $1 RETURNING id', [pausat.id, version]);
  assert.equal((await utfor(webb, v.laggPa(pausat, ANNAN))).version, 2);
  assert.equal((await bordet(1)).rows.length, 1);
  await barabortdraget('ett bord i en äldre version', 'oforandrat');
  const { withdrawn_at, removed_at } = await v.valet();
  assert.ok(withdrawn_at instanceof Date && removed_at === null);

  await bordet(2);
  const tryck = await Promise.all([radera(v), radera(v)]);
  assert.deepEqual(tryck.toSorted(), [['raderad', 'oforandrat'], ['raderad', 'sparat']], 'två tryck samtidigt ger en ändring');
  const [begarda, valet] = [await v.begarda(), await v.valet()];
  assert.deepEqual(begarda.map(({ id }) => id), FILERNA);
  assert.ok(valet.removed_at instanceof Date);
  assert.deepEqual(await radera(v), ['raderad', 'oforandrat']);
  assert.deepEqual([await v.begarda(), await v.valet()], [begarda, valet], 'ett senare tryck ändrar varken raden eller tiden');
  assert.deepEqual(await v.last(), last, 'inget låst är ändrat');
});

test('bolaget lägger ut först: raderingen väntar, ser spelet och skriver inget förrän bolaget är låst', async (t) => {
  const v = await varld(t);
  const { admin, webb } = v;
  await v.tilldelas(SCEN);
  const [spel, annat] = [await v.nyttSpel(), await v.nyttSpel()];
  const fore = await v.valet();
  const bolaget = await osparad(webb, v.laggPa(spel, SCEN));
  const nekas = assert.rejects(radera(v), INAKTUELL);
  await Promise.race([iKo(admin, 1), nekas]);
  bolaget.slapp();
  await bolaget.klar;
  await nekas;
  assert.deepEqual([await v.valet(), await v.begarda()], [fore, []]);

  // Nu är bolaget med i förarbetet. Lägger det ut ett spel till väntar raderingen på bolagets lås, och ingen låser sig.
  const igen = await osparad(webb, v.laggPa(annat, SCEN));
  const raderar = radera(v);
  await Promise.race([iKo(admin, 1), raderar]);
  igen.slapp();
  await igen.klar;
  assert.deepEqual([await raderar, await v.begarda()], [['tillbakadragen', 'sparat'], []]);
});

test('raderingen först: tas den undanlagda scenen tillbaka under tiden får bolaget som väljer den nej, tills den läggs ut på nytt', async (t) => {
  const v = await varld(t);
  const { admin, webb, studio } = v;
  await v.tilldelas(SCEN);
  await v.laggUndan(true);
  const [spel, forst] = [await v.nyttSpel(), await forbered(v)];
  const raderar = await osparad(studio, async (tx) => assert.deepEqual(await skriv(v, tx, forst), ['raderad', 'sparat']));
  // Väntar inte på dealerns lås, så scenen går att välja igen innan raderingen är sparad.
  assert.equal(await v.laggUndan(false), 'sparat');
  const nekas = assert.rejects(utfor(webb, v.laggPa(spel, SCEN)), EJ_GODKAND);
  await Promise.race([iKo(admin, 1), nekas]);
  raderar.slapp();
  await raderar.klar;
  await nekas;
  await assert.rejects(utfor(webb, v.laggPa(spel, SCEN)), EJ_GODKAND);
  assert.deepEqual((await v.begarda()).map(({ id }) => id), FILERNA);
  assert.deepEqual((await admin.query('SELECT FROM publish.game_versions WHERE scene_id = $1', [SCEN])).rows, []);

  assert.deepEqual(await transaktion(studio, lasScen(SCEN)), ['ny', 2]);
  assert.equal((await utfor(webb, v.laggPa(spel, SCEN, 2))).version, 1);
});

test('en scen låses först: raderingen väntar och ser att den nya versionen går att välja', async (t) => {
  const v = await varld(t);
  const laser = await osparad(v.studio, lasScen(ANNAN));
  const raderar = radera(v);
  await Promise.race([iKo(v.admin, 1), raderar]);
  laser.slapp();
  await laser.klar;
  assert.deepEqual([await raderar, await v.begarda()], [['tillbakadragen', 'sparat'], []]);
});

test('raderingen först: den som låser en scen väntar och får en utan klippet, och det gamla schemat går inte att låsa', async (t) => {
  const v = await varld(t);
  const { admin, studio } = v;
  const { schedule_id, schedule_version, table_design_id, background_id, shoe_id, discard_id } = await raden(admin, 'studio.scene_versions', `scene_id = '${SCEN}'`);
  const medKlippet = {
    sceneId: SCEN, version: 2, dealer: { id: DEALERN, version: 2, bakning: 1 }, schema: { id: String(schedule_id), version: Number(schedule_version) },
    bord: String(table_design_id), bakgrund: String(background_id), sko: String(shoe_id), slask: String(discard_id), stol: null, stillbild: null, skapadAv,
  };
  const [last, forst] = [await v.last(), await forbered(v)];
  const raderar = await osparad(studio, async (tx) => assert.deepEqual(await skriv(v, tx, forst), ['raderad', 'sparat']));
  const laser = utfor(studio, lasScen(ANNAN));
  const nekas = assert.rejects(utfor(studio, (tx) => frysDocka(tx, medKlippet)), { kod: 'ogiltigt', status: 422 });
  await Promise.race([iKo(admin, 2), laser, nekas]);
  raderar.slapp();
  await raderar.klar;
  assert.deepEqual(await laser, ['oforandrad', 1]);
  await nekas;
  assert.deepEqual(await v.last(), last);
});

test('ett avbrott före sista steget lämnar allt orört', async (t) => {
  const v = await varld(t);
  const laget = async () => [await v.valet(), await v.begarda(), await v.last()];
  const [fore, forst] = [await laget(), await forbered(v)];
  const avbrott = (): never => { throw new Error('med flit'); };
  await assert.rejects(utfor(v.studio, (tx) => skriv(v, tx, forst, avbrott)), /med flit/);
  assert.deepEqual(await laget(), fore);
  assert.deepEqual(await radera(v), ['raderad', 'sparat'], 'nästa försök går');
});

test('bakas en raderad rörelse om kommer den ändå aldrig med i en ny version', async (t) => {
  const v = await varld(t);
  const { admin, webb, studio } = v;
  assert.deepEqual(await radera(v), ['raderad', 'sparat']);
  await nyFil(admin, nyttId(2420), 'rorelser', 'prov/omgjord.glb', 'public');
  const dockans = `r.dealer_id = '${DEALERN}' AND r.dealer_version = 2 AND r.motion_id`;
  await kopiera(admin, 'studio.motion_bakes', `${dockans} <> '${EGEN.id}'`, { bake_version: 2 });
  await kopiera(admin, 'studio.motion_bakes', `${dockans} = '${EGEN.id}'`, { bake_version: 2, asset_id: nyttId(2420) });

  assert.deepEqual(await transaktion(studio, lasScen(SCEN)), ['ny', 2]);
  assert.equal((await raden(admin, 'studio.scene_versions', `scene_id = '${SCEN}' AND version = 2`)).bake_version, 2);
  const filer = (await lasPublikScen(webb, SCEN, 2, baraPublikt))?.rorelser.map(({ fil }) => fil) ?? [];
  assert.deepEqual([filer.length, filer.includes('/public/prov/omgjord.glb')], [5, false]);
  assert.deepEqual((await transaktion(studio, (tx) => lasKlippscener(tx, klippen)))[0]?.scener.map(({ sceneVersion }) => sceneVersion), [1]);
});
