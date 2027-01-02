// Ett bolag lägger ut en scen medan studion låser en ny version av den. Två anslutningar mot en riktig PostgreSQL. Bolaget får
// den gamla versionen hel eller den nya hel, aldrig en blandning, och aldrig den gamla när den nya redan är sparad.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { skapaSpel, type Spel, tilldelaScen } from '@scout/grund-publicering';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import type { Bordsscen, Scenunderlag } from '../format.ts';
import { frysDocka, frysStillbild, skapaScen } from '../lagring.ts';
import { dockscenen, fixturdocka, laggIn, laggInDelar, nyttId, publicera, publikDocka } from './hjalp.ts';
import { iKo, osparad, utfor } from './samtidigt.ts';

const SCEN = nyttId(1301);
const skapadAv = ID.konton.scout;
const EJ_GODKAND = { kod: 'scen_ej_godkand' };
type Val = 'stillbild' | readonly [docka: 1 | 2, version: number];

/**
 * Scenens version 1 är låst, och version 2 går att låsa med `lasNya`. Allt skiljer mellan dem: dockans filer, bakgrundens färg
 * och bordet. Bolag A och Scouts bolag har scenen och var sitt spel.
 */
async function varld(t: TestContext, val: { forsta?: Val; andra?: Val } = {}) {
  const { forsta = [1, 2], andra = [1, 3] } = val;
  const databas = await nyProvdatabas(t);
  const { admin } = databas;
  await laggInFixtur(admin);
  const [webb, studio] = [databas.som('webb'), databas.som('studio')];
  const gront = await laggInDelar(admin);
  const blatt = { ...gront, bakgrund: nyttId(1202) };
  await laggIn(admin, 'studio.backgrounds', { id: blatt.bakgrund, label: 'Blå', kind: 'farg', colour: '#0000ff' });

  /** Låser versionen. Dockan får sina egna filer, prov/2000 för den första versionen och prov/2010 för den andra. */
  const lasaren = async (version: number, delar: typeof gront, slag: Val) => {
    if (slag === 'stillbild') return (tx: Tx) => frysStillbild(tx, { sceneId: SCEN, version, ...delar, stol: null, stillbild: null, skapadAv });
    const dealer = await fixturdocka(admin, slag[0]);
    await publikDocka(admin, 1990 + version * 10, dealer, slag[1]);
    const scen = await dockscenen(admin, SCEN, version, delar, dealer, slag[1]);
    return (tx: Tx) => frysDocka(tx, scen);
  };
  const lasGamla = await lasaren(1, gront, forsta);
  await transaktion(studio, async (tx) => {
    await skapaScen(tx, { id: SCEN, namn: 'Scen 3', skapadAv });
    await lasGamla(tx);
  });
  const lasNya = await lasaren(2, blatt, andra);

  const inloggning = { som: () => webb };
  const { aktor: scout } = await provaktor(inloggning, 'scout', { vy: 'utvecklare' });
  const { aktor: bolagA } = await provaktor(inloggning, 'aAdmin');
  await transaktion(webb, (tx) => tilldelaScen(tx, scout, { operatorIds: [ID.bolag.a, ID.bolag.scout], sceneId: SCEN, requestId: randomUUID() }));
  const nyttSpel = async (aktor: typeof scout, operatorId: string): Promise<Spel> =>
    (await transaktion(webb, (tx) => skapaSpel(tx, aktor, { operatorId, spel: 'blackjack', namn: 'Provspelet', adress: null, requestId: randomUUID() }))).spel;
  const spel = await nyttSpel(bolagA, ID.bolag.a);
  const scouts = await nyttSpel(scout, ID.bolag.scout);

  /** Det som bolaget läste i varje försök, i ordning, också när det sedan nekades. */
  const sett: unknown[] = [];
  const lagg = (aktor: typeof scout, vilket: Spel) => (version: number) => (tx: Tx) =>
    publicera(tx, aktor, vilket, { sceneId: SCEN, version }, (underlag) => sett.push(sedd(underlag)));
  /** Scenversionerna i de utlagda spelen, som den som frågar ser dem nu. */
  const utlagda = async (db: Pick<Tx, 'query'> = admin): Promise<unknown[]> =>
    (await db.query('SELECT scene_version AS version FROM publish.game_versions WHERE scene_id = $1 ORDER BY 1', [SCEN])).rows.map(({ version }) => version);
  return {
    admin, webb, studio, gront, sett, utlagda, laggUt: lagg(bolagA, spel), laggUtHosScout: lagg(scout, scouts), lasNya,
  };
}

/** Det som skiljer versionerna åt, ur varje del av underlaget. */
function sedd({ version, slag, scen, docka, raderade, privata, nyare }: Scenunderlag) {
  const { version: scenens, dealer, bakgrund } = scen as Bordsscen;
  return {
    version: [version, scenens], slag, fil: dealer.slag === 'docka' ? dealer.fil : null, farg: 'farg' in bakgrund ? bakgrund.farg : null,
    klara: docka?.rorelser.filter(({ lage }) => lage === 'klar').length ?? null, brister: [...raderade, ...privata], nyare,
  };
}
const GAMLA = { version: [1, 1], slag: 'docka', fil: '/prov/2000-dator.glb', farg: GRONT, klara: 2, brister: [], nyare: null };
const NYA = { ...GAMLA, version: [2, 2], fil: '/prov/2010-dator.glb', farg: '#0000ff' };
const SOM_BILD = { slag: 'stillbild', fil: null, klara: null };

// Dealern är densamma i båda versionerna, eller en annan i den nya. Då finns två lås, och den som skriver tar båda. En stillbild
// har ingen egen dealer, men den som låser den tar den förra versionens.
for (const [vad, andra, nya] of [
  ['samma dealer', [1, 3], NYA], ['en annan dealer i den nya versionen', [2, 2], NYA],
  ['en stillbild i den nya versionen', 'stillbild', { ...NYA, ...SOM_BILD }],
] as const) {
  test(`bolaget först, ${vad}: det får den gamla versionen hel, och den som låser den nya väntar och ser sedan spelet`, async (t) => {
    const { admin, webb, studio, sett, utlagda, laggUt, lasNya } = await varld(t, { andra });
    const bolaget = await osparad(webb, laggUt(1));
    const studion = utfor(studio, async (tx) => {
      assert.equal(await lasNya(tx), 'ny');
      return utlagda(tx);
    });
    await Promise.race([iKo(admin, 1), studion]);
    bolaget.slapp();
    await bolaget.klar;
    assert.deepEqual(await studion, [1], 'den som låser den nya versionen ser spelet som väntade in den');
    assert.deepEqual(sett, [GAMLA]);
  });

  test(`studion först, ${vad}: bolaget väntar, får nej på den gamla versionen och sedan den nya hel`, async (t) => {
    const { admin, webb, studio, sett, utlagda, laggUt, lasNya } = await varld(t, { andra });
    const studion = await osparad(studio, lasNya);
    const nekas = assert.rejects(utfor(webb, laggUt(1)), EJ_GODKAND);
    await Promise.race([iKo(admin, 1), nekas]);
    assert.deepEqual(sett, [], 'inget är läst före väntan');
    studion.slapp();
    await studion.klar;
    await nekas;
    assert.deepEqual(await utlagda(), []);
    await utfor(webb, laggUt(2));
    assert.deepEqual(sett, [{ ...GAMLA, nyare: 2 }, nya]);
    assert.deepEqual(await utlagda(), [2]);
  });
}

test('rullas den nya versionen tillbaka får bolaget som väntade den gamla hel', async (t) => {
  const { admin, webb, studio, sett, utlagda, laggUt, lasNya } = await varld(t);
  const [last, slut] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const studion = assert.rejects(utfor(studio, async (tx) => {
    await lasNya(tx);
    last.resolve();
    await slut.promise;
    throw new Error('med flit');
  }), /med flit/);
  await Promise.race([last.promise, studion]);
  const bolaget = utfor(webb, laggUt(1));
  await Promise.race([iKo(admin, 1), bolaget]);
  slut.resolve();
  await studion;
  await bolaget;
  assert.deepEqual([sett, await utlagda()], [[GAMLA], [1]]);
});

test('två bolag som lägger ut samma scen väntar inte på varandra', async (t) => {
  const { webb, sett, utlagda, laggUt, laggUtHosScout } = await varld(t);
  const bolaget = await osparad(webb, laggUt(1));
  // Blir klar medan det första bolaget är osparat. Hade den väntat hade tiden för låset gått ut.
  await utfor(webb, laggUtHosScout(1));
  assert.deepEqual(await utlagda(), [1]);
  bolaget.slapp();
  await bolaget.klar;
  assert.deepEqual([sett, await utlagda()], [[GAMLA, GAMLA], [1, 1]]);
});

test('en scen med bara stillbilder har inget lås: bolaget väntar inte på den nya versionen, och får den gamla hel', async (t) => {
  const { webb, studio, sett, utlagda, laggUt, laggUtHosScout, lasNya } = await varld(t, { forsta: 'stillbild', andra: [1, 2] });
  const studion = await osparad(studio, lasNya);
  await utfor(webb, laggUt(1));
  studion.slapp();
  await studion.klar;
  assert.deepEqual([sett, await utlagda()], [[{ ...GAMLA, ...SOM_BILD }], [1]]);
  // Nästa bolag ser den nya, och den gamla går inte att välja.
  await assert.rejects(utfor(webb, laggUtHosScout(1)), EJ_GODKAND);
});

test('två nya versioner samtidigt: den som inte låste den nya dealern nekas i stället för att spara', async (t) => {
  const { admin, studio, gront, lasNya } = await varld(t, { andra: [2, 2] });
  const dealer = await fixturdocka(admin, 1);
  await publikDocka(admin, 2030, dealer, 4);
  const tredje = await dockscenen(admin, SCEN, 3, gront, dealer, 4);
  const forst = await osparad(studio, lasNya);
  const nekas = assert.rejects(utfor(studio, (tx) => frysDocka(tx, tredje)), { kod: 'inaktuell', status: 409 });
  await Promise.race([iKo(admin, 1), nekas]);
  forst.slapp();
  await forst.klar;
  await nekas;
  assert.equal(await utfor(studio, (tx) => frysDocka(tx, tredje)), 'ny', 'nästa försök låser båda dealrarna');
});
