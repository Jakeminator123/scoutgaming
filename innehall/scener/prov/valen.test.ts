// Dealerns egna klippval i en låst version: sparaScenversion som rollen studio. Hur valen läggs över listan provas i
// innehall/rorelsescheman.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { BORDETS_TIDER } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Kortbrist, Uppgift } from '@scout/innehall-rorelsescheman/format';
import { lasDealernsRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { ID, NU } from '@scout/prov-fixtur';
import type { Scenutkast } from '../format.ts';
import { kortbrister, provaScen, tommaKort } from '../kontroll.ts';
import { frysDocka, lasDockansLista, lasPublikScen, skapaScen, skapaUtkast, sparaScenversion, sparaUtkast } from '../lagring.ts';
import { EGEN, laggInSpelbar, LISTAN, listraden, nyLista, OBAKAD, RORELSER, valj } from './hjalp-klippval.ts';
import { DEALERN, nyBild, VALEN } from './hjalp-utlagt.ts';
import { baraPublikt, laggInDelar, medScener, nyttId } from './hjalp.ts';

const [SCEN, UTAN_UTKAST] = [nyttId(2301), nyttId(2302)];
/** Listan nedan har ett enda kort, så given krävs inte till varje plats här. */
const KRAV = { handlingar: ['vila', 'till-skon'], tider: { insatsMs: 20_000, beslutMs: 15_000, ...BORDETS_TIDER } };
const skapadAv = ID.konton.scout;
const TOMT = 'Inget klipp är valt på kortet';

// Världen ------------------------------------------------------------------------------------------------------------------

/** Standarddealern med en spelbar lista och två egna rörelser, och en sparad scen som inte är låst än. */
async function medVal(t: TestContext, utkast: Scenutkast = VALEN) {
  const { pool, webb, studio } = await medScener(t);
  await laggInSpelbar(pool, studio);
  await transaktion(studio, (tx) => skapaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast, skapadAv, nu: NU }));
  return { pool, webb, studio };
}

/** Som Lägg ut: låser och prövar i en transaktion, och en brist rullar tillbaka allt. */
async function lagg(pool: Databaspool, scen = SCEN, revision = 1) {
  const gor = async (tx: Tx) => {
    const svar = await sparaScenversion(tx, { sceneId: scen, expectedRevision: revision, skapadAv, nu: NU });
    assert.ok(svar.utfall !== 'krock');
    if (svar.utfall === 'brister') throw new Brist(svar.brister);
    const { brister } = provaScen(svar.underlag, KRAV);
    if (brister.length > 0) throw new Brist(brister);
    return { utfall: svar.utfall, version: svar.version, anmarkningar: svar.anmarkningar };
  };
  return transaktion(pool, gor).catch((fel: unknown) => {
    if (fel instanceof Brist) return { utfall: 'brister', brister: fel.brister };
    throw fel;
  });
}
class Brist extends Error {
  readonly brister: readonly string[];
  constructor(brister: readonly string[]) {
    super('brister');
    this.brister = brister;
  }
}

const versionerna = async (pool: Databaspool, scen = SCEN) =>
  (await pool.query('SELECT * FROM studio.scene_versions WHERE scene_id = $1 ORDER BY version', [scen])).rows;
const antalScheman = async (pool: Databaspool): Promise<number> => (await pool.query('SELECT FROM studio.motion_schedules')).rows.length;
/** Varje rad som Lägg ut kan skriva. */
const allt = async (pool: Databaspool): Promise<unknown> => {
  const tabeller = ['scenes', 'scene_versions', 'table_designs', 'backgrounds', 'table_props', 'motion_schedules', 'motion_schedule_items', 'clip_choices'];
  return Promise.all(tabeller.map(async (tabell) => (await pool.query(`SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY to_jsonb(r)::text`)).rows));
};
/** Filen och valet för vilans rörelser, som spelaren får dem. */
const vilorna = async (webb: Databaspool, version: number) =>
  (await lasPublikScen(webb, SCEN, version, baraPublikt))?.rorelser.filter(({ handling }) => handling === 'vila').map(({ val, fil }) => [val, fil]).toSorted();

// Proven -------------------------------------------------------------------------------------------------------------------

test('ett ändrat val ger nästa version, och den förra och det spelaren ser av den är orörda', async (t) => {
  const { pool, webb, studio } = await medVal(t);
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 1, anmarkningar: [] });
  const [forsta] = await versionerna(pool);
  const visad = await lasPublikScen(webb, SCEN, 1, baraPublikt);
  assert.deepEqual([forsta?.schedule_id, visad?.rorelser.length], [LISTAN.id, 5]);

  assert.equal(await valj(studio, EGEN, 'forval'), 'sparat');
  assert.equal((await versionerna(pool)).length, 1, 'ett val låser inget');
  assert.deepEqual(await lasPublikScen(webb, SCEN, 1, baraPublikt), visad);
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 2, anmarkningar: [] });

  const [ett, tva] = await versionerna(pool);
  assert.deepEqual(ett, forsta);
  assert.deepEqual(await lasPublikScen(webb, SCEN, 1, baraPublikt), visad);
  assert.notEqual(tva?.schedule_id, LISTAN.id);
  assert.deepEqual(await vilorna(webb, 1), [['forval', '/public/prov/3000.glb']]);
  assert.deepEqual(await vilorna(webb, 2), [['forval', '/public/prov/3100.glb'], ['variant', '/public/prov/3000.glb']]);

  // Tas valet bort gäller listan igen, i en ny version.
  assert.equal(await valj(studio, EGEN, null, 1), 'sparat');
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 3, anmarkningar: [] });
  assert.deepEqual([(await versionerna(pool))[2]?.schedule_id, await vilorna(webb, 3)], [LISTAN.id, await vilorna(webb, 1)]);
});

test('samma val en gång till ger varken en ny version eller ett nytt schema', async (t) => {
  const { pool, studio } = await medVal(t);
  await valj(studio, EGEN, 'forval');
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 1, anmarkningar: [] });
  assert.equal(await antalScheman(pool), 3, 'fixturens, standardlistan och dealerns');
  assert.equal((await versionerna(pool))[0]?.schedule_id, DEALERN);
  assert.equal(await valj(studio, EGEN, 'forval', 1), 'oforandrat');
  const fore = await allt(pool);
  assert.deepEqual(await lagg(studio), { utfall: 'oforandrad', version: 1, anmarkningar: [] });
  assert.deepEqual(await allt(pool), fore);
});

test('en version har både dealerns val och sparningens bild, och bara valet är en ändring', async (t) => {
  const { pool, studio } = await medVal(t);
  const delarna = async () => (await versionerna(pool)).map(({ schedule_id: schema, still_asset_id: bild }) => [schema, bild]);
  await valj(studio, EGEN, 'forval');
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 1, anmarkningar: [] });
  const { id: bild } = await nyBild(studio, 1, 'a', {}, SCEN);
  assert.deepEqual(await lagg(studio), { utfall: 'oforandrad', version: 1, anmarkningar: [] });
  assert.deepEqual(await delarna(), [[DEALERN, null]]);

  assert.equal(await valj(studio, EGEN, null, 1), 'sparat');
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 2, anmarkningar: [] });
  assert.equal(await valj(studio, EGEN, 'forval', 2), 'sparat');
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 3, anmarkningar: [] });
  assert.deepEqual(await lagg(studio), { utfall: 'oforandrad', version: 3, anmarkningar: [] });
  assert.deepEqual(await delarna(), [[DEALERN, null], [LISTAN.id, bild], [DEALERN, bild]]);
});

test('det som hindrar valen sägs i ord med resten, och inget är skrivet efteråt', async (t) => {
  const { pool, studio } = await medVal(t);
  await lagg(studio);
  // Rörelsen är inte gjord för dockan. Det syns först när schemat och versionen är skrivna, och sägs en gång.
  await valj(studio, OBAKAD, 'forval');
  const fore = await allt(pool);
  assert.deepEqual(await lagg(studio), { utfall: 'brister', brister: ['En rörelse är inte gjord för dockan än.'] });
  assert.deepEqual(await allt(pool), fore);

  await valj(studio, OBAKAD, null, 1);
  await valj(studio, RORELSER['ge-kort'], 'bortvald');
  await transaktion(studio, (tx) => sparaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast: { ...VALEN, bord: 'gammalt' }, expectedRevision: 1, nu: NU }));
  const efter = await allt(pool);
  assert.deepEqual(await lagg(studio, SCEN, 2), {
    utfall: 'brister', brister: [`${TOMT} ge kort 1 till plats 1. Välj ett förval på kartan.`, 'Bordet går inte att välja längre.'],
  });
  assert.deepEqual(await allt(pool), efter);
});

test('ett frivilligt kort utan klipp är en anmärkning och stoppar inte', async (t) => {
  const { webb, studio } = await medVal(t);
  await valj(studio, RORELSER.titta, 'bortvald');
  const anmarkningar = [`${TOMT} titta. Välj ett förval på kartan.`];
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 1, anmarkningar });
  assert.deepEqual(await lagg(studio), { utfall: 'oforandrad', version: 1, anmarkningar });
  const handlingar = (await lasPublikScen(webb, SCEN, 1, baraPublikt))?.rorelser.map(({ handling }) => handling).toSorted();
  assert.deepEqual(handlingar, ['fran-skon', 'ge-kort', 'till-skon', 'vila']);
});

test('ett flyttat klipp lämnar sitt kort tomt, och meningen säger inte att något är bortvalt', async (t) => {
  const { studio } = await medVal(t);
  const { handling, mal, fran, till } = listraden('vila');
  await valj(studio, RORELSER.titta, 'variant', null, { kort: { handling, mal, fran: fran.namn, till: till.namn } });
  assert.deepEqual(await lagg(studio), { utfall: 'ny', version: 1, anmarkningar: [`${TOMT} titta. Välj ett förval på kartan.`] });
});

test('dockans lista är den som Lägg ut låser, också när en ny är inlagd', async (t) => {
  const { pool, studio } = await medVal(t);
  const klippen = async (): Promise<readonly string[]> => {
    const listan = await lasDockansLista(studio);
    assert.ok(listan);
    await lagg(studio);
    const { schedule_id: id, schedule_version: version } = (await versionerna(pool)).at(-1)!;
    assert.deepEqual(listan, { dealerId: DEALERN, lista: { id, version } });
    return (await lasDealernsRorelser(studio, listan)).filter(({ foljerMed }) => foljerMed).map(({ klipp }) => klipp.id);
  };
  assert.deepEqual(await klippen(), Object.values(RORELSER).map(({ id }) => id));
  await nyLista(studio, 2, ['titta']);
  assert.deepEqual(await klippen(), Object.values(RORELSER).map(({ id }) => id).filter((id) => id !== RORELSER.titta.id));
});

test('en scen utan utkast behåller sin version och sitt schema när valen ändras, och webben nekas', async (t) => {
  const { pool, webb, studio } = await medVal(t);
  const delar = await laggInDelar(pool);
  await transaktion(studio, async (tx) => {
    await skapaScen(tx, { id: UTAN_UTKAST, namn: 'Startscen', skapadAv });
    await frysDocka(tx, { sceneId: UTAN_UTKAST, version: 1, ...delar, dealer: { id: DEALERN, version: 2, bakning: 1 }, schema: LISTAN, stol: null, stillbild: null, skapadAv });
  });
  await valj(studio, EGEN, 'forval');
  await valj(studio, RORELSER['ge-kort'], 'bortvald');
  const fore = await allt(pool);
  assert.deepEqual(await lagg(studio, UTAN_UTKAST), { utfall: 'oforandrad', version: 1, anmarkningar: [] });
  await assert.rejects(lagg(webb), { code: '42501' });
  assert.deepEqual(await allt(pool), fore);
});

test('korten sägs i ord: en mening per fel och handling, det första kortet och hur många till', () => {
  const kort = (plats: number | undefined, nr: number, hand?: number): Uppgift => ({ handling: 'ge-kort', mal: { ...(plats && { plats }), ...(hand && { hand }), kort: nr } });
  const brist = (slag: Kortbrist['slag'], uppgift: Uppgift): Kortbrist => ({ slag, uppgift });
  assert.deepEqual(kortbrister([
    brist('utan-klipp', kort(2, 5)), brist('utan-forval', kort(3, 1, 2)), brist('utan-klipp', kort(undefined, 3)), brist('utan-klipp', kort(2, 5, 1)),
    brist('gar-inte-hem', { handling: 'samla-in', mal: { plats: 4 } }), brist('utan-klipp', { handling: 'vila', mal: {} }), brist('for-langt', { handling: 'till-skon', mal: {} }),
  ]), [
    'Inget klipp är valt på 2 kort: ge kort 5 till plats 2, och 1 till. Välj ett förval på kartan.',
    'Det finns varianter men inget förval på kortet ge kort 1 till plats 3, hand 2. Välj ett förval på kartan.',
    'Handen kommer inte från vilan och tillbaka på kortet samla in, plats 4. Välj ett annat förval på kartan.',
    `${TOMT} vila. Välj ett förval på kartan.`,
    'Ett klipp är för långt på kortet till skon. Välj ett kortare på kartan.',
  ]);
  // Har uppgiften en annan väg kvar säger meningen vilken det gäller.
  const vila = (till: string): Kortbrist => ({ slag: 'utan-forval', uppgift: { handling: 'vila', mal: {} }, vag: { fran: 'A1', till } });
  assert.deepEqual([kortbrister([vila('A1.2')]), kortbrister([vila('A1.2'), vila('A1.3')])], [
    ['Det finns varianter men inget förval på kortet vila, från A1 till A1.2. Välj ett förval på kartan.'],
    ['Det finns varianter men inget förval på 2 kort: vila, från A1 till A1.2, och 1 till. Välj ett förval på kartan.'],
  ]);
  assert.deepEqual([kortbrister([]), tommaKort([kort(2, 5)])], [[], [`${TOMT} ge kort 5 till plats 2. Välj ett förval på kartan.`]]);
});
