// Det sparade utkastet som en låst version: sparaScenversion, som rollen studio. Att lägga ut till bolag och spel, och låsen med två
// anslutningar, provas med rutten i prov/klick/startat/studion.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { ID, NU } from '@scout/prov-fixtur';
import type { Scenutkast } from '../format.ts';
import { FILMBRIST, provaScen } from '../kontroll.ts';
import { lasBordsformer, lasPublikScen, lasScenunderlag, skapaUtkast, sparaScenversion, sparaUtkast, type Versionssvar } from '../lagring.ts';
import { fastId } from '../rader.ts';
import {
  baraPublikt, FILMDEALER, fixturdocka, granska, kopiera, laggIn, laggInFilm, medScener, nyFil, nyScen, nyttBord, nyttId, nyttRum, publikDocka, raden,
  rorelsensRatt, SOM_STILLBILD, somFilm, taBortFil,
} from './hjalp.ts';

const { scen1 } = ID.scener;
const SCEN = '00000000-0000-4000-8000-0000000021ab';
const DEALERN = fastId('dealer', 'standard');
const LISTAN = fastId('schema', 'standard-1');
const VALEN: Scenutkast = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'klar', slask: 'klar' };
const TIDER = { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 };
const ETT_ID = /[0-9a-f]{8}-[0-9a-f]{4}/;

/** En godkänd version av Standarddealern med egna publika filer, se publikDocka. */
const nyDocka = async (pool: Databaspool, nr: number, version: number, bakade?: readonly string[]): Promise<void> =>
  publikDocka(pool, nr, DEALERN, version, { fran: await fixturdocka(pool, 1), ...(bakade && { bakade }) });

/** Standarddealern i version 2 med publika filer, standardlistan med fixturens två rörelser, och en sparad scen. */
async function medUtkast(t: TestContext, utkast: Scenutkast = VALEN) {
  const { pool, webb, studio } = await medScener(t);
  await laggIn(pool, 'studio.dealers', { id: DEALERN, kind: 'docka', slug: 'standard', label: 'Standarddealern', status: 'ready' });
  await nyDocka(pool, 2000, 2);
  const { id } = await raden(pool, 'studio.motion_schedules', 'version = 1');
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(id)}'`, { id: LISTAN });
  await kopiera(pool, 'studio.motion_schedule_items', `r.schedule_id = '${String(id)}'`, { schedule_id: LISTAN });
  await transaktion(studio, (tx) => skapaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast, skapadAv: ID.konton.scout, nu: NU }));
  return { pool, webb, studio };
}

const spara = async (studio: Databaspool, expectedRevision: number, utkast: Scenutkast, namn = 'Provscen'): Promise<void> => {
  const { utfall } = await transaktion(studio, (tx) => sparaUtkast(tx, { sceneId: SCEN, namn, utkast, expectedRevision, nu: NU }));
  assert.equal(utfall, 'sparat');
};

class Tillbaka extends Error {}
/** Som Lägg ut: sparaScenversion och provaScen i en transaktion, och en brist rullar tillbaka allt. */
async function lagg(
  studio: Databaspool, revision = 1, { scen = SCEN, handlingar = ['vila'] }: { scen?: string; handlingar?: readonly string[] } = {},
): Promise<{ svar: Versionssvar; brister: readonly string[] }> {
  let ut: { svar: Versionssvar; brister: readonly string[] } | undefined;
  await transaktion(studio, async (tx) => {
    const svar = await sparaScenversion(tx, { sceneId: scen, expectedRevision: revision, skapadAv: ID.konton.scout, nu: NU });
    const brister = svar.utfall === 'krock' ? [] : svar.utfall === 'brister' ? svar.brister : provaScen(svar.underlag, { handlingar, tider: TIDER }).brister;
    ut = { svar, brister };
    if (brister.length > 0) throw new Tillbaka();
  }).catch((fel: unknown) => {
    if (!(fel instanceof Tillbaka)) throw fel;
  });
  return ut!;
}
/** Kräver att det gick, och ger det som är låst. */
async function utlagd(studio: Databaspool, revision?: number, scen?: string) {
  const { svar, brister } = await lagg(studio, revision, scen === undefined ? {} : { scen });
  assert.deepEqual(brister, []);
  assert.ok(svar.utfall === 'ny' || svar.utfall === 'oforandrad', svar.utfall);
  return svar;
}

const versionerna = async (pool: Databaspool) => (await pool.query('SELECT * FROM studio.scene_versions WHERE scene_id = $1 ORDER BY version', [SCEN])).rows;
/** Varje rad som en låst version skriver eller pekar på. */
const allt = async (pool: Databaspool): Promise<unknown> => {
  const tabeller = ['scenes', 'scene_versions', 'table_designs', 'backgrounds', 'table_props'];
  return Promise.all(tabeller.map(async (tabell) => (await pool.query(`SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY to_jsonb(r)::text`)).rows));
};

test('utkastet låses med dockans senaste godkända version, och samma innehåll en gång till ger ingen ny', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  // En version som väntar på granskning och en bakning till: den godkända gäller, med sin högsta bakning.
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${DEALERN}' AND r.version = 2`, { version: 3, review: 'pending', reviewed_by: null, reviewed_at: null });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${DEALERN}' AND r.dealer_version = 2`, { bake_version: 2 });

  const { underlag, ...svar } = await utlagd(studio);
  const scen = { id: SCEN, namn: 'Provscen', utkast: VALEN, revision: 1 };
  assert.deepEqual(svar, { utfall: 'ny', scen, version: 1, dealerId: DEALERN, harBordsfil: false, nyttNamn: false, anmarkningar: [] });
  assert.deepEqual([underlag.sceneId, underlag.version, underlag.slag, underlag.nyare], [SCEN, 1, 'docka', null]);
  const [rad] = await versionerna(pool);
  const { created_at: _, ...resten } = rad!;
  assert.deepEqual(resten, {
    scene_id: SCEN, version: 1, dealer_kind: 'docka', dealer_id: DEALERN, dealer_version: 2, bake_version: 2, film_dealer_id: null,
    film_dealer_version: null, schedule_id: LISTAN, schedule_version: 1, table_design_id: fastId('bord', 'grafit'),
    background_id: fastId('bakgrund', 'gron'), shoe_id: fastId('tillbehor', 'sko'), shoe_kind: 'sko', discard_id: fastId('tillbehor', 'slask'),
    discard_kind: 'slask', chair_asset_id: null, still_asset_id: null, created_by: ID.konton.scout,
    placement: { mattversion: MATT.version, platsversion: PLATSVERSION, riggversion: 'rigg-1' },
  });
  assert.equal((await lasPublikScen(webb, SCEN, 1, baraPublikt))?.bord.namn, 'Grafit');

  const fore = await allt(pool);
  const igen = await utlagd(studio);
  assert.deepEqual([igen.utfall, igen.version, igen.underlag], ['oforandrad', 1, underlag]);
  assert.deepEqual(await allt(pool), fore);
});

test('ett ändrat val eller en ny godkänd docka ger nästa version, och den förra är orörd', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  await utlagd(studio);
  const [forsta] = await versionerna(pool);
  const visad = await lasPublikScen(webb, SCEN, 1, baraPublikt);
  await spara(studio, 1, { ...VALEN, bord: 'vinrod' });
  assert.deepEqual((await versionerna(pool)).length, 1, 'att spara låser inget');
  const svar = await utlagd(studio, 2);
  assert.deepEqual([svar.utfall, svar.version, svar.underlag.nyare], ['ny', 2, null]);

  await nyDocka(pool, 2010, 3);
  assert.deepEqual([(await utlagd(studio, 2)).version, (await utlagd(studio, 2)).utfall], [3, 'oforandrad']);
  const [ett, tva, tre] = await versionerna(pool);
  assert.deepEqual([tva?.table_design_id, tva?.dealer_version, tre?.dealer_version], [fastId('bord', 'vinrod'), 2, 3]);
  assert.deepEqual(ett, forsta);
  assert.deepEqual(await lasPublikScen(webb, SCEN, 1, baraPublikt), visad);
  // Tillbaka till det första valet är också en ny version, aldrig den gamla.
  await spara(studio, 2, VALEN);
  assert.equal((await utlagd(studio, 3)).version, 4);
});

test('har någon annan sparat blir det krock med det sparade, och inget skrivs', async (t) => {
  const { pool, studio } = await medUtkast(t);
  const nytt = { ...VALEN, bord: 'nattbla' };
  await spara(studio, 1, nytt, 'Nytt namn');
  const fore = await allt(pool);
  for (const revision of [1, 3]) {
    assert.deepEqual((await lagg(studio, revision)).svar, { utfall: 'krock', scen: { id: SCEN, namn: 'Nytt namn', utkast: nytt, revision: 2 } });
  }
  assert.deepEqual(await allt(pool), fore);
});

test('namnet som väntar blir scenens, utlagt är det som låstes, och revisionen och tiden för sparningen står kvar', async (t) => {
  const { pool, studio } = await medUtkast(t);
  const scenen = async () => {
    const { label, draft, revision } = await raden(pool, 'studio.scenes', `id = '${SCEN}'`);
    return { label, draft, revision };
  };
  await utlagd(studio);
  assert.deepEqual(await scenen(), { label: 'Provscen', draft: { ...VALEN, utlagt: VALEN }, revision: 1 });
  // Bara namnet är nytt. Då är versionen densamma.
  await spara(studio, 1, VALEN, 'Nytt namn');
  assert.deepEqual(await scenen(), { label: 'Provscen', draft: { ...VALEN, utlagt: VALEN, namn: 'Nytt namn' }, revision: 2 });
  // Att lägga ut är ingen sparning, varken en ny version eller ett namn. Tiden ligger långt tillbaka, så att en som flyttas syns.
  const gammal = new Date('2020-01-01T12:00:00Z');
  const sparad = async () => (await raden(pool, 'studio.scenes', `id = '${SCEN}'`)).saved_at;
  await pool.query('UPDATE studio.scenes SET saved_at = $2 WHERE id = $1', [SCEN, gammal]);
  const namnbytet = await utlagd(studio, 2);
  assert.deepEqual([namnbytet.utfall, namnbytet.nyttNamn, (await utlagd(studio, 2)).nyttNamn], ['oforandrad', true, false]);
  assert.deepEqual(await scenen(), { label: 'Nytt namn', draft: { ...VALEN, utlagt: VALEN }, revision: 2 });
  await nyDocka(pool, 2010, 3);
  assert.equal((await utlagd(studio, 2)).utfall, 'ny');
  assert.deepEqual(await sparad(), gammal);

  // En person som lades till efter sparningen heter som scenen.
  await laggIn(pool, 'studio.persons', { id: nyttId(2101), slug: 'person-2101', label: 'nytt  NAMN', created_by: ID.konton.scout });
  const fore = await allt(pool);
  await assert.rejects(lagg(studio, 2), (fel: unknown) => fel instanceof SakertFel && fel.kod === 'personens_namn' && fel.status === 409 && !/nytt/i.test(String(fel.stack).split('\n')[0]!));
  assert.deepEqual(await allt(pool), fore);
});

test('varje kod blir sin egen rad, och två scener med samma val delar den', async (t) => {
  const { pool, studio } = await medUtkast(t);
  const utkast: Scenutkast[] = [
    ...BORDEN.map(({ id }) => ({ ...VALEN, bord: id })), { ...VALEN, bakgrund: 'studio' }, { ...VALEN, bakgrund: 'farg-1a2b3c' },
    { ...VALEN, sko: 'rokig' }, { ...VALEN, slask: 'rokig' },
  ];
  const sett = new Set<string>();
  for (const [nr, ett] of utkast.entries()) {
    if (nr > 0) await spara(studio, nr, ett);
    const { version } = await utlagd(studio, nr + 1);
    const rad = (await versionerna(pool)).find((en) => en.version === version)!;
    sett.add([rad.table_design_id, rad.background_id, rad.shoe_id, rad.discard_id].join());
  }
  assert.equal(sett.size, utkast.length);
  // Skon är inte slasken, och de klara är startinnehållets rader med samma innehåll.
  const { rows: tillbehoren } = await pool.query("SELECT id, kind, label, cameras, asset_id FROM studio.table_props WHERE label !~ '1' ORDER BY kind, label");
  assert.deepEqual(tillbehoren.map(({ kind, label, cameras, asset_id }) => [kind, label, cameras, asset_id]), [
    ['sko', 'Rökig sko', ['kamera-1'], null], ['sko', 'Sko', ['kamera-1'], null],
    ['slask', 'Rökig slask', ['kamera-1'], null], ['slask', 'Slask', ['kamera-1'], null],
  ]);
  const fargen = await raden(pool, 'studio.backgrounds', `id = '${fastId('bakgrund', 'farg-1a2b3c')}'`);
  assert.deepEqual([fargen.kind, fargen.colour, fargen.label], ['farg', '#1a2b3c', 'Egen färg']);

  const antal = async (): Promise<number[]> => Promise.all(['table_designs', 'backgrounds', 'table_props'].map(
    async (tabell) => (await pool.query(`SELECT FROM studio.${tabell}`)).rows.length));
  const fore = await antal();
  const andra = nyttId(2102);
  await transaktion(studio, (tx) => skapaUtkast(tx, { sceneId: andra, namn: 'Scen B', utkast: utkast.at(-1)!, skapadAv: ID.konton.scout, nu: NU }));
  assert.equal((await utlagd(studio, 1, andra)).version, 1);
  assert.deepEqual(await antal(), fore);
});

test('bordet får filen ur det senast sparade bordet med samma form, om spelaren kan hämta den', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const medFil = async (nr: number, minuter: number, andrat: { store?: string; form?: string } = {}): Promise<string> => {
    await nyFil(pool, nyttId(nr + 1), 'bord', `prov/${nr}.glb`, andrat.store ?? 'public');
    return nyttBord(pool, nr, { asset_id: nyttId(nr + 1), created_at: new Date(NU.getTime() + minuter * 60_000), ...(andrat.form && { table_shape: andrat.form }) });
  };
  await utlagd(studio);
  await medFil(2110, 2);
  await medFil(2120, 1);
  await medFil(2130, 3, { store: 'blob' });
  const rakt = await medFil(2140, 4, { form: 'rak' });
  await medFil(2150, 5);
  await taBortFil(pool, 'prov/2150.glb');

  const svar = await utlagd(studio);
  assert.deepEqual([svar.utfall, svar.version, svar.harBordsfil], ['ny', 2, true]);
  const scen = await lasPublikScen(webb, SCEN, 2, baraPublikt);
  assert.deepEqual([scen?.filer.bord, scen?.bord.namn, scen?.bord.filt], ['/public/prov/2110.glb', 'Grafit', BORDEN[0].filt]);
  // Bordet som nyss sparades är nu det senaste, med samma fil.
  assert.deepEqual([(await utlagd(studio)).utfall, (await utlagd(studio)).harBordsfil], ['oforandrad', true]);

  const [, { table_design_id: bordet }] = (await versionerna(pool)) as [unknown, { table_design_id: string }];
  assert.deepEqual(await lasBordsformer(webb, [bordet.toUpperCase(), rakt, nyttId(2199)]), { [bordet]: MATT.form, [rakt]: 'rak' });
  assert.deepEqual(await lasBordsformer(webb, []), {});
});

/** Det som går sönder, bristen i ord, och det som i så fall är annat i utkastet eller i kravet. */
type Fall = { brist: string | RegExp; utkast?: Partial<Scenutkast>; handlingar?: readonly string[]; gor?: (pool: Databaspool) => Promise<unknown> };
const rummet = (bild: string, telefon: string | null) => async (pool: Databaspool): Promise<void> => {
  const forlaga = await nyttRum(pool, 2160);
  await kopiera(pool, 'studio.backgrounds', `r.id = '${forlaga}'`, { id: fastId('bakgrund', 'venedig'), label: 'Venedig', ...(telefon === null && { mobile_asset_id: null }) });
  await taBortFil(pool, bild);
};
const FALL: Readonly<Record<string, Fall>> = {
  'en raderad fil': { brist: 'Filen till dockan för telefon är borta.', gor: (pool) => taBortFil(pool, 'prov/2000-telefon.glb') },
  'en raderad rörelse': { brist: 'Filen till en rörelse är borta.', gor: (pool) => taBortFil(pool, 'prov/2000-kort-1.glb') },
  'en rörelse utan bakning': { brist: 'En rörelse är inte gjord för dockan än.', gor: (pool) => nyDocka(pool, 2010, 3, ['vila']) },
  'en krävd handling utan klipp': { brist: /^Dockan saknar \d+ rörelser: ge kort \d till plats \d, och \d+ till\.$/, handlingar: ['vila', 'ge-kort'] },
  'en spärrad rättighet': { brist: 'En av dealerns rörelser får inte visas.', gor: (pool) => rorelsensRatt(pool, 'kort-1', 'blocked') },
  'ett rum som inte är inlagt': { brist: 'Rummet Venedig är inte inlagt än.', utkast: { bakgrund: 'venedig' } },
  'ett rum utan bild': { brist: 'Bilden till rummet Venedig är borta.', utkast: { bakgrund: 'venedig' }, gor: rummet('prov/2160-dator.webp', null) },
  'ett rum utan telefonens bild': { brist: 'Bilden till rummet Venedig är borta.', utkast: { bakgrund: 'venedig' }, gor: rummet('prov/2160-telefon.webp', 'med') },
  'en pensionerad dealer': { brist: 'Dealern går inte att välja längre.', gor: (pool) => pool.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [DEALERN]) },
  'en dealer som inte är klar': { brist: 'Dealern är inte godkänd än.', gor: (pool) => pool.query("UPDATE studio.dealers SET status = 'draft' WHERE id = $1", [DEALERN]) },
  'en dealer vars person raderas': {
    brist: 'Dealern går inte att välja längre.',
    gor: async (pool) => {
      await laggIn(pool, 'studio.persons', { id: nyttId(2170), slug: 'person-2170', label: 'Provperson A', created_by: ID.konton.scout });
      await pool.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [DEALERN, nyttId(2170)]);
      await pool.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [nyttId(2170)]);
    },
  },
  'en underkänd docka': {
    brist: 'Dockan är inte godkänd.', gor: (pool) => granska(pool, 'dealer_versions', DEALERN, 2, 'rejected'),
  },
  'slaget film': { brist: FILMBRIST, utkast: { dealer: 'film' } },
  'en filmdealer': {
    brist: FILMBRIST, gor: async (pool) => {
      await laggInFilm(pool, 1);
      await pool.query("UPDATE studio.scenes SET draft = draft || jsonb_build_object('dealer', $2::text) WHERE id = $1", [SCEN, FILMDEALER]);
    },
  },
  'ett bord som har tagits bort ur listan': { brist: 'Bordet går inte att välja längre.', utkast: { bord: 'gammalt' } },
  'en bakgrund som har tagits bort': { brist: 'Bakgrunden går inte att välja längre.', utkast: { bakgrund: 'farg-gammal' } },
  'en sko som har tagits bort': { brist: 'Skon går inte att välja längre.', utkast: { sko: 'constructor' } },
  'en slask som har tagits bort': { brist: 'Slasken går inte att välja längre.', utkast: { slask: 'gammal' } },
  'en undanlagd scen': { brist: 'Scenen är undanlagd. Ta tillbaka den först.', gor: (pool) => pool.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [SCEN]) },
  'en tom scen': { brist: 'Scenen är tom. Välj dealer, bakgrund och bord, och spara.', gor: (pool) => pool.query("UPDATE studio.scenes SET draft = '{}' WHERE id = $1", [SCEN]) },
};

test('det som saknas sägs i ord, ett fall i taget, aldrig med ett id, och inget är skrivet efteråt', async (t) => {
  for (const [vad, { brist, utkast, handlingar, gor }] of Object.entries(FALL)) {
    const { pool, studio } = await medUtkast(t, { ...VALEN, ...utkast });
    await gor?.(pool);
    const fore = await allt(pool);
    const { brister } = await lagg(studio, 1, handlingar && { handlingar });
    assert.equal(brister.length, 1, `${vad}: ${brister.join(' ')}`);
    if (typeof brist === 'string') assert.equal(brister[0], brist, vad);
    else assert.match(brister[0]!, brist, vad);
    assert.doesNotMatch(brister[0]!, ETT_ID, vad);
    assert.deepEqual(await allt(pool), fore, vad);
  }
});

test('alla brister i valen sägs på en gång', async (t) => {
  const { pool, studio } = await medUtkast(t, { ...VALEN, bakgrund: 'venedig', bord: 'gammalt' });
  await pool.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [DEALERN]);
  await pool.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [SCEN]);
  assert.deepEqual((await lagg(studio)).brister, [
    'Scenen är undanlagd. Ta tillbaka den först.', 'Dealern går inte att välja längre.', 'Rummet Venedig är inte inlagt än.', 'Bordet går inte att välja längre.',
  ]);
});

test('en scen utan utkast lämnar sin senaste version, om dealern går att välja', async (t) => {
  const { pool, studio } = await medUtkast(t);
  const fore = await allt(pool);
  const dealer = await fixturdocka(pool, 1);
  const svar = async (scen: string) => transaktion(studio, (tx) => sparaScenversion(tx, { sceneId: scen, expectedRevision: 1, skapadAv: ID.konton.scout, nu: NU }));
  assert.deepEqual(await svar(scen1), {
    utfall: 'oforandrad', scen: { id: scen1, namn: 'scen-1', utkast: null, revision: 1 }, version: 2, dealerId: dealer, harBordsfil: false, nyttNamn: false,
    anmarkningar: [], underlag: await transaktion(studio, (tx) => lasScenunderlag(tx, scen1, 2, null), { lage: 'las' }),
  });
  assert.deepEqual(await allt(pool), fore);

  await laggInFilm(pool, 1);
  const [stilla, filmad] = [nyttId(2181), nyttId(2182)];
  await nyScen(pool, stilla, 'Stilla', SOM_STILLBILD);
  await nyScen(pool, filmad, 'Filmad', somFilm(1));
  const bilden = await svar(stilla);
  assert.ok(bilden.utfall === 'oforandrad' && bilden.version === 1 && bilden.dealerId === null);
  const brister = async (scen: string) => {
    const ett = await svar(scen);
    return ett.utfall === 'brister' ? ett.brister : ett.utfall;
  };
  assert.deepEqual(await brister(filmad), [FILMBRIST]);
  await pool.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [dealer]);
  assert.deepEqual(await brister(scen1), ['Dealern går inte att välja längre.']);
});

test('webben nekas, och en okänd eller raderad scen finns inte', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const fore = await allt(pool);
  await assert.rejects(lagg(webb), { code: '42501' });
  await assert.rejects(transaktion(studio, (tx) => sparaScenversion(tx, { sceneId: SCEN, expectedRevision: 1, skapadAv: ID.konton.scout, nu: NU }), { lage: 'las' }), { kod: 'ogiltig_transaktion' });
  for (const scen of ['', 'x', nyttId(2190)]) await assert.rejects(lagg(studio, 1, { scen }), { kod: 'saknas', status: 404 }, scen);
  assert.deepEqual(await allt(pool), fore);
  await pool.query("UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now(), revision = 2 WHERE id = $1", [SCEN]);
  await assert.rejects(lagg(studio, 2), { kod: 'saknas', status: 404 });
});
