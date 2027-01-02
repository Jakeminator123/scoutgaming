// Scenversionerna som har ett klipp, och filerna som är klippets egna hos dealern: lasKlippscener och taKlippfiler, som rollen studio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { RADERAD_DEALER } from '@scout/innehall-personer/kontroll';
import type { Klippref } from '@scout/innehall-rorelsescheman/format';
import { ID, NU } from '@scout/prov-fixtur';
import type { Klippscen } from '../format.ts';
import { lasBolagsval, lasKlippscener, sattScenlage, taKlippfiler } from '../lagring.ts';
import {
  adress, aterkalla, FILMDEALER, fixturdocka, granska, KLIPP, kopiera, laggIn, laggInFilm, medScener, nyDockversion, nyFil, nyFilmversion, nyScen, nyScenversion, nyttId,
  publikDocka, raden, rorelsensRatt, somFilm, tilldela,
} from './hjalp.ts';

const { a, scout } = ID.bolag;
const { scen1, scen2 } = ID.scener;
const SCHEMAT = { schedule_version: 2 };

const rorelsen = async (pool: Databaspool, slug: string): Promise<Klippref> =>
  ({ slag: 'rorelse', id: String((await raden(pool, 'studio.motions', `slug = '${slug}'`)).id), version: 1 });
const filmen = (id: string): Klippref => ({ slag: 'film', id });

/** Klippet är raderat hos dealern. */
const radera = (pool: Databaspool, dealer: string, klipp: Klippref): Promise<void> => laggIn(pool, 'studio.clip_choices', {
  dealer_id: dealer, ...(klipp.slag === 'film' ? { clip_id: klipp.id } : { motion_id: klipp.id, motion_version: klipp.version }), sha256: 'a'.repeat(64),
  choice: 'bortvald', removed_at: NU, removed_by: ID.konton.scout,
});

/** Scenversionerna som har klippet, som "scen version", och de av dem som går att välja. */
async function har(studio: Databaspool, dealerId: string, klipp: Klippref): Promise<{ alla: string[]; valbara: string[] }> {
  const [svar] = await lasKlippscener(studio, { dealerId, klipp: [klipp] });
  const text = (scener: NonNullable<typeof svar>['scener']): string[] => scener.map(({ sceneId, sceneVersion }) => `${sceneId} ${sceneVersion}`);
  return { alla: text(svar!.scener), valbara: text(svar!.scener.filter(({ valbar }) => valbar)) };
}

/** Det som bolagen får välja mellan, som "scen version". */
async function valen(webb: Databaspool): Promise<string[]> {
  const svar = await Promise.all(Object.values(ID.bolag).map((bolag) => lasBolagsval(webb, bolag, adress)));
  return [...new Set(svar.flatMap(({ dealers }) => dealers).flatMap(({ perScen }) => perScen.map(({ sceneId, version }) => `${sceneId} ${version}`)))].toSorted();
}

test('en version är valbar precis när lasBolagsval ger den, vad som än hindrar', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const [dealerId, klipp] = [await fixturdocka(pool, 1), await rorelsen(pool, 'kort-1')];
  assert.deepEqual(await lasKlippscener(studio, { dealerId, klipp: [klipp] }), [
    { klipp, scener: [{ sceneId: scen1, sceneVersion: 1, valbar: false }, { sceneId: scen1, sceneVersion: 2, valbar: true }] },
  ]);

  const lika = async (vad: string, version: number | null): Promise<void> => {
    const vantat = version === null ? [] : [`${scen1} ${version}`];
    assert.deepEqual((await valen(webb)).filter((en) => en.startsWith(scen1)), vantat, `${vad}: bolagets val`);
    assert.deepEqual((await har(studio, dealerId, klipp)).valbara, vantat, `${vad}: klippets scener`);
  };
  await nyDockversion(pool, dealerId, 2);
  await nyScenversion(pool, scen1, 3, { dealer_version: 2 });
  await lika('den nyaste väntar på granskning', 2);
  await granska(pool, 'dealer_versions', dealerId, 2, 'rejected');
  await lika('den nyaste är underkänd', 2);
  await granska(pool, 'dealer_versions', dealerId, 2, 'approved');
  await lika('den nyaste är godkänd', 3);

  // Ännu en version, med en rörelse till som spärras.
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`);
  await nyFil(pool, nyttId(4001), 'rorelser', 'prov/kort-2.json');
  await kopiera(pool, 'studio.motions', "r.slug = 'vila'", { id: nyttId(4000), slug: 'kort-2' });
  await kopiera(pool, 'studio.motion_versions', `r.motion_id = '${klipp.id}'`, { motion_id: nyttId(4000), asset_id: nyttId(4001) });
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}'`, { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `r.schedule_id = '${String(schedule_id)}' AND r.schedule_version = 1`, SCHEMAT);
  await kopiera(pool, 'studio.motion_schedule_items', `r.schedule_id = '${String(schedule_id)}' AND r.schedule_version = 2 AND r.position = 1`, { position: 9, motion_id: nyttId(4000) });
  await nyScenversion(pool, scen1, 4, SCHEMAT);
  await lika('en till', 4);
  await rorelsensRatt(pool, 'kort-2', 'blocked');
  await lika('den nyaste är spärrad', 3);

  await pool.query("UPDATE studio.dealers SET status = 'draft' WHERE id = $1", [dealerId]);
  await lika('dealern är inte klar', null);
  await pool.query("UPDATE studio.dealers SET status = 'ready' WHERE id = $1", [dealerId]);
  await transaktion(studio, (tx) => sattScenlage(tx, { sceneId: scen1, undanlagd: true }));
  await lika('scenen är undanlagd', null);
  await transaktion(studio, (tx) => sattScenlage(tx, { sceneId: scen1, undanlagd: false }));
  await aterkalla(pool, a, scen1);
  await lika('ett av två bolag har scenen kvar', 3);
  await aterkalla(pool, scout, scen1);
  await lika('inget bolag har scenen', null);
  assert.deepEqual((await har(studio, dealerId, klipp)).alla, [1, 2, 3, 4].map((version) => `${scen1} ${version}`), 'versionerna är med också när ingen kan välja dem');

  // Är alla versioner spärrade visar listorna den senaste, utan dealern. Den räknas ändå, så att klippet inte raderas.
  await tilldela(pool, a, scen2, 1);
  await rorelsensRatt(pool, 'kort-1', 'blocked');
  assert.deepEqual([await valen(webb), (await har(studio, await fixturdocka(pool, 2), klipp)).valbara], [[], [`${scen2} 2`]]);
});

test('versionerna är de som vyn över låsta filer har: det bortvalda räknas inte, och en annan dealers scen är aldrig med', async (t) => {
  const { pool, studio } = await medScener(t);
  const [d1, d2] = [await fixturdocka(pool, 1), await fixturdocka(pool, 2)];
  const [kort, vila] = [await rorelsen(pool, 'kort-1'), await rorelsen(pool, 'vila')];
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`);
  const iSchemat = `r.schedule_id = '${String(schedule_id)}' AND r.schedule_version = 1 AND r.motion_id`;
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}'`, { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `${iSchemat} <> '${kort.id}'`, SCHEMAT);
  await kopiera(pool, 'studio.motion_schedule_items', `${iSchemat} = '${kort.id}'`, { ...SCHEMAT, choice: 'bortvald' });
  await nyScenversion(pool, scen1, 3, SCHEMAT);

  for (const [dealer, klipp, vantat] of [[d1, kort, [1, 2]], [d1, vila, [1, 2, 3]], [d2, kort, [1, 2]]] as const) {
    const scen = dealer === d1 ? scen1 : scen2;
    const { rows } = await pool.query(
      `SELECT DISTINCT l.scene_id || ' ' || l.scene_version AS en FROM studio.locked_scene_assets l JOIN studio.motion_bakes k ON k.asset_id = l.asset_id
      WHERE k.dealer_id = $1 AND k.motion_id = $2 ORDER BY 1`,
      [dealer, klipp.id],
    );
    const { alla } = await har(studio, dealer, klipp);
    assert.deepEqual([alla, rows.map(({ en }) => en)], [vantat.map((version) => `${scen} ${version}`), alla]);
  }

  // Ett svar per klipp, i frågans ordning. Ett okänt klipp finns ingenstans.
  const okant: Klippref = { ...kort, version: 9 } as Klippref;
  const svar = await lasKlippscener(studio, { dealerId: d1, klipp: [okant, vila, kort, vila] });
  assert.deepEqual(svar.map(({ klipp, scener }) => [klipp, scener.length]), [[okant, 0], [vila, 3], [kort, 2], [vila, 3]]);
  assert.deepEqual(await lasKlippscener(studio, { dealerId: d1, klipp: [] }), []);
  for (const fel of [{ dealerId: 'dealer-1', klipp: [kort] }, { dealerId: d1, klipp: [{ ...kort, id: 'kort-1' }] }, { dealerId: d1, klipp: [{ ...kort, version: 0 } as Klippref] }]) {
    await assert.rejects(lasKlippscener(studio, fel), { kod: 'ogiltigt', status: 422 });
  }
});

test('ett filmklipp räknas som dockans, och ett raderat klipp med samma fil tar med sina versioner', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const [SCEN, ANNAN] = [nyttId(4101), nyttId(4102)];
  await laggInFilm(pool, 1);
  await nyFilmversion(pool, 2, [{ clip_id: KLIPP.iVersionen }, { clip_id: KLIPP.utanfor }]);
  await nyScen(pool, SCEN, 'Filmscen', somFilm(1));
  await tilldela(pool, a, SCEN, 1);
  const [forsta, bortvalt, utanfor] = [filmen(KLIPP.iVersionen), filmen(KLIPP.bortvalt), filmen(KLIPP.utanfor)];
  assert.deepEqual(await har(studio, FILMDEALER, forsta), { alla: [`${SCEN} 1`], valbara: [`${SCEN} 1`] });
  assert.ok((await valen(webb)).includes(`${SCEN} 1`));
  for (const klipp of [bortvalt, utanfor]) assert.deepEqual((await har(studio, FILMDEALER, klipp)).alla, [], 'ett klipp som inte är raderat svarar för sig');
  assert.deepEqual((await har(studio, await fixturdocka(pool, 1), forsta)).alla, [], 'en annan dealers klipp finns ingenstans');

  // Alla tre klippen har samma film. Den blir fri först när ingen använder det raderade klippets versioner.
  await radera(pool, FILMDEALER, forsta);
  await nyScen(pool, ANNAN, 'Filmscen 2', somFilm(2));
  assert.deepEqual(await har(studio, FILMDEALER, bortvalt), { alla: [`${SCEN} 1`, `${ANNAN} 1`], valbara: [`${SCEN} 1`] });
});

// Filerna --------------------------------------------------------------------------------------------------------------

test('dockans filer är de bakade i varje dockversion och bakning, aldrig paketets egen, en annan dealers eller en som något annat har', async (t) => {
  const { pool, studio } = await medScener(t);
  const [dealerId, annan] = [await fixturdocka(pool, 1), await fixturdocka(pool, 2)];
  const [kort, vila] = [await rorelsen(pool, 'kort-1'), await rorelsen(pool, 'vila')];
  await publikDocka(pool, 2000, dealerId, 2);
  const bakad = (klipp: Klippref, version: number, andrat: Rad): Promise<void> =>
    kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealerId}' AND r.dealer_version = ${version} AND r.bake_version = 1 AND r.motion_id = '${klipp.id}'`, andrat);
  const nya = [4201, 4202, 4203, 4204].map(nyttId);
  for (const [nr, id] of nya.entries()) await nyFil(pool, id, 'rorelser', `prov/fil-${nr}.glb`);
  const [omgjord, medVilan, hosAnnan, medFilm] = nya as [string, string, string, string];
  await bakad(kort, 2, { bake_version: 2, asset_id: omgjord });
  const [{ asset_id: forsta }, { asset_id: paketets }] = [
    await raden(pool, 'studio.motion_bakes', `dealer_id = '${dealerId}' AND dealer_version = 1 AND motion_id = '${kort.id}'`),
    await raden(pool, 'studio.motion_versions', `motion_id = '${kort.id}'`),
  ];
  const filerna = (...klipp: Klippref[]): Promise<readonly string[]> => transaktion(studio, (tx) => taKlippfiler(tx, { dealerId, klipp }));
  const egna = [String(forsta), nyttId(2003), omgjord];
  assert.deepEqual(await filerna(kort), egna);

  // Filer som något annat också har: vilan, den andra dealern, ett filmklipp och paketet självt.
  for (const [bake_version, asset_id] of [[3, medVilan], [4, hosAnnan], [5, medFilm], [6, paketets]] as const) await bakad(kort, 2, { bake_version, asset_id });
  await bakad(vila, 2, { bake_version: 3, asset_id: medVilan });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${annan}' AND r.motion_id = '${kort.id}'`, { bake_version: 2, asset_id: hosAnnan });
  await laggInFilm(pool, 1);
  await kopiera(pool, 'studio.film_clips', `r.id = '${KLIPP.utanfor}'`, { id: nyttId(4205), reference_asset_id: medFilm });
  assert.deepEqual(await filerna(kort), egna);
  assert.deepEqual(await filerna(kort, vila), [String(forsta), nyttId(2003), omgjord, medVilan, ...await filerna(vila)].toSorted(), 'klipp som raderas tillsammans håller inte varandras');
  await radera(pool, dealerId, vila);
  await pool.query("UPDATE studio.dealers SET status = 'retired', label = $2 WHERE id = $1", [annan, RADERAD_DEALER]);
  assert.deepEqual(await filerna(kort), [...egna, medVilan, hosAnnan], 'det raderade håller inget');

  // Det som redan är begärt bort är inte med, och ett andra anrop i samma transaktion går.
  const { rows: lasta } = await pool.query('SELECT scene_id AS "sceneId", scene_version AS "sceneVersion" FROM studio.locked_scene_assets');
  await transaktion(studio, async (tx) => {
    const forst = await taKlippfiler(tx, { dealerId, klipp: [kort] });
    assert.deepEqual(await taKlippfiler(tx, { dealerId, klipp: [kort] }), forst);
    await begarRadering(tx, { ids: forst.slice(1), friaVersioner: lasta as { sceneId: string; sceneVersion: number }[] });
    assert.deepEqual(await taKlippfiler(tx, { dealerId, klipp: [kort] }), forst.slice(0, 1));
  });
});

test('en fil som två dealrar delar följer med det sista klippet, och blir fri först när också den andra dealerns scener är fria', async (t) => {
  const { pool, studio } = await medScener(t);
  const [dealerId, annan, kort] = [await fixturdocka(pool, 1), await fixturdocka(pool, 2), await rorelsen(pool, 'kort-1')];
  const bakad = (dealer: string): string => `r.dealer_id = '${dealer}' AND r.dealer_version = 1 AND r.bake_version = 1 AND r.motion_id = '${kort.id}'`;
  const delad = String((await raden(pool, 'studio.motion_bakes r', bakad(annan))).asset_id);
  await kopiera(pool, 'studio.motion_bakes', bakad(dealerId), { bake_version: 2, asset_id: delad });
  const filerna = (): Promise<readonly string[]> => transaktion(studio, (tx) => taKlippfiler(tx, { dealerId, klipp: [kort] }));
  const egna = [`${scen1} 1`, `${scen1} 2`];
  assert.deepEqual([(await filerna()).includes(delad), (await har(studio, dealerId, kort)).alla], [false, egna], 'den andra dealern har klippet kvar');

  await radera(pool, annan, kort);
  assert.ok((await filerna()).includes(delad));
  assert.deepEqual((await har(studio, dealerId, kort)).alla, [...egna, `${scen2} 1`, `${scen2} 2`]);
  const [svar] = await lasKlippscener(studio, { dealerId, klipp: [kort] });
  const begar = (friaVersioner: readonly Klippscen[]) => transaktion(studio, async (tx) => begarRadering(tx, { ids: await taKlippfiler(tx, { dealerId, klipp: [kort] }), friaVersioner }));
  await assert.rejects(begar(svar!.scener.filter(({ sceneId }) => sceneId === scen1)), { kod: 'anvands' });
  await begar(svar!.scener);
  assert.deepEqual(await filerna(), []);

  // Filmen på samma sätt: den andra dealerns klipp har samma film som det som står i den låsta scenen.
  const [SCEN, ANDRA, KLIPPET] = [nyttId(4401), nyttId(4402), nyttId(4403)];
  await laggInFilm(pool, 1);
  await nyScen(pool, SCEN, 'Filmscen', somFilm(1));
  await tilldela(pool, a, SCEN, 1);
  await kopiera(pool, 'studio.dealers', `r.id = '${FILMDEALER}'`, { id: ANDRA, slug: 'filmdealer-2' });
  await kopiera(pool, 'studio.film_clips', `r.id = '${KLIPP.iVersionen}'`, { id: KLIPPET, dealer_id: ANDRA });
  assert.deepEqual((await har(studio, ANDRA, filmen(KLIPPET))).alla, []);
  await radera(pool, FILMDEALER, filmen(KLIPP.iVersionen));
  assert.deepEqual(await har(studio, ANDRA, filmen(KLIPPET)), { alla: [`${SCEN} 1`], valbara: [`${SCEN} 1`] });
});

test('en egen rörelse följer med sitt sista klipp, och referensen och den som en annan rörelse är gjord ur står kvar', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const [dealerId, annan] = [await fixturdocka(pool, 1), await fixturdocka(pool, 2)];
  const vila = await rorelsen(pool, 'vila');
  const [delad, referens, justerads, bakads, annansFil] = [4301, 4302, 4303, 4304, 4305].map(nyttId) as [string, string, string, string, string];
  for (const [nr, id] of [delad, referens, justerads, bakads, annansFil].entries()) await nyFil(pool, id, 'rorelser', `prov/egen-${nr}.json`);
  const egen = async (nr: number, asset_id: string, andrat: Rad = {}, dealer_id = dealerId): Promise<Klippref> => {
    const id = nyttId(nr);
    await kopiera(pool, 'studio.motions', "r.slug = 'vila'", { id, slug: `egen-${nr}`, dealer_id });
    await kopiera(pool, 'studio.motion_versions', `r.motion_id = '${vila.id}'`, { motion_id: id, asset_id, ...andrat });
    return { slag: 'rorelse', id, version: 1 };
  };
  const forsta = await egen(4311, delad, { reference_asset_id: referens });
  const andra = await egen(4312, delad);
  const justerad = await egen(4313, justerads, { derived_motion_id: andra.id, derived_motion_version: 1, derived_by: 'justerad' });
  const tagningen = await egen(4314, referens);
  const annans = await egen(4315, annansFil, {}, annan);
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealerId}' AND r.motion_id = '${vila.id}'`, { bake_version: 2, motion_id: justerad.id, asset_id: bakads });

  const filerna = (...klipp: Klippref[]): Promise<readonly string[]> => transaktion(studio, (tx) => taKlippfiler(tx, { dealerId, klipp }));
  assert.deepEqual(await filerna(forsta), [], 'den andra rörelsen har filen');
  await radera(pool, dealerId, forsta);
  assert.deepEqual(await filerna(andra), [], 'den justerade är gjord ur den');
  assert.deepEqual(await filerna(justerad), [justerads, bakads]);
  assert.deepEqual(await filerna(andra, justerad), [delad, justerads, bakads]);
  await radera(pool, dealerId, andra);
  assert.deepEqual(await filerna(justerad), [delad, justerads, bakads], 'den sista tar med filen som hölls kvar för dess skull');
  assert.deepEqual(await filerna(tagningen), [], 'en referens är en originaltagning');

  const nekas = async (kod: string, status: number, val: { dealerId?: string; klipp: readonly Klippref[] }): Promise<void> =>
    assert.rejects(transaktion(studio, (tx) => taKlippfiler(tx, { dealerId, ...val })), { kod, status });
  await nekas('saknas', 404, { klipp: [justerad, annans] });
  await nekas('saknas', 404, { klipp: [{ ...justerad, version: 2 } as Klippref] });
  await nekas('saknas', 404, { dealerId: nyttId(4399), klipp: [vila] });
  await nekas('ogiltigt', 422, { klipp: [filmen(KLIPP.iVersionen)] });
  await nekas('ogiltigt', 422, { klipp: [{ ...vila, id: 'vila' }] });
  await assert.rejects(transaktion(webb, (tx) => taKlippfiler(tx, { dealerId, klipp: [vila] })), { cause: '42501' });
});
