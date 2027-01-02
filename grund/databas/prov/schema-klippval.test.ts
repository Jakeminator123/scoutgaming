// Klippkorten och klippvalen i schema/064-klippval.sql: reglerna, schemats rader och raderingens tömning, i PGlite. Funktionen
// äldre spelversioner i bruk provas i aldre-versioner.test.ts, och två anslutningar i radera-person-samtidigt.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad, Schemafil } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import {
  AVTRYCK, egetSchema, filmval, KORT, laggInKlippval, nyRorelseversion, nyttKort, RADERAT, rorelseval, schemarad, TOMMA_TEXTER, UTAN_PLATS, VILA,
} from './hjalp-klippval.ts';
import { A, B, type Bild, bild, borjaRadera, laggInPersoner, type Person, radera, skillnad, taBortFilerna } from './hjalp-person.ts';

const av = ID.konton.scout;
const FAST = nekas('append_only');
const FORVAL: Rad = { choice: 'forval', frequency: null, suffix: null };
const UPPTAGET = nekas('clip_choices_one_default', '23505');

async function medPersoner(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  await laggInPersoner(prov.pool);
  return prov;
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
const valet = async (fragare: Fragare, id: string): Promise<Rad> => (await las(fragare, 'SELECT * FROM studio.clip_choices WHERE id = $1', [id]))[0]!;
const andra = (fragare: Fragare, id: string, rad: Rad): Promise<unknown> => fragare.query(
  `UPDATE studio.clip_choices SET ${Object.keys(rad).map((falt, nr) => `${falt} = $${nr + 2}`).join(', ')} WHERE id = $1`, [id, ...Object.values(rad)]);

// Reglerna --------------------------------------------------------------------------------------------------------

test('ett kort har högst ett förval, också utan mål, vilande och tillbakadraget, tills förvalet raderas', async (t) => {
  const { pool } = await medPersoner(t);
  for (const version of [2, 3, 4]) await nyRorelseversion(pool, A, version);
  for (const [nr, kort] of [KORT, VILA].entries()) {
    const [forsta, nasta] = [901 + 10 * nr, 902 + 10 * nr];
    await rorelseval(pool, A, forsta, { ...FORVAL, ...kort, motion_version: 1 + 2 * nr });
    const ettTill = (): Promise<void> => rorelseval(pool, A, nasta, { ...FORVAL, ...kort, motion_version: 2 + 2 * nr });
    await assert.rejects(ettTill(), UPPTAGET, String(kort['action']));
    await andra(pool, A.id(forsta), { resting: true });
    await assert.rejects(ettTill(), UPPTAGET, 'vilande');
    await andra(pool, A.id(forsta), { resting: false, withdrawn_at: '2026-01-01', withdrawn_by: av });
    await assert.rejects(ettTill(), UPPTAGET, 'tillbakadraget');
    // En variant på samma kort går bra, men den blir inte förval så länge platsen är tagen.
    await rorelseval(pool, A, nasta, { ...kort, motion_version: 2 + 2 * nr });
    await assert.rejects(andra(pool, A.id(nasta), FORVAL), UPPTAGET, 'varianten');
    await andra(pool, A.id(forsta), { ...TOMMA_TEXTER, ...RADERAT });
    await andra(pool, A.id(nasta), FORVAL);
  }
  // Samma kort hos en annan dealer.
  await rorelseval(pool, B, 901, FORVAL);
  await filmval(pool, A, 903);
});

test('varje regel för korten och valen nekar för sig, och gränsvärdena går bra', async (t) => {
  const { pool } = await medPersoner(t);
  const UTANFOR: readonly (readonly [string, unknown])[] = [
    ['action', ''], ['action', 'x'.repeat(81)], ['seat', 0], ['seat', 8], ['hand', 0], ['hand', 5], ['card', 0], ['direction', 'upp'],
    ['start_anchor', ''], ['start_anchor', 'x'.repeat(41)], ['end_anchor', ''], ['end_anchor', 'x'.repeat(41)],
    ['description', ''], ['description', 'x'.repeat(501)], ['mood', ''], ['mood', 'x'.repeat(41)], ['revision', 0],
  ];
  const STORST: Rad = {
    action: 'x'.repeat(80), seat: 7, hand: 4, card: 60, direction: 'in', start_anchor: 'x'.repeat(40), end_anchor: 'x'.repeat(40),
    description: 'x'.repeat(500), mood: 'x'.repeat(40),
  };
  for (const [falt, varde] of UTANFOR) {
    await assert.rejects(nyttKort(pool, A, 901, { [falt]: varde }), nekas(`clip_cards_${falt}_check`), `${falt} ${String(varde).slice(0, 9)}`);
    await assert.rejects(rorelseval(pool, A, 901, { [falt]: varde }), nekas(`clip_choices_${falt}_check`), `${falt} ${String(varde).slice(0, 9)}`);
  }
  for (const [falt, varde] of [['sha256', 'c'.repeat(63)], ['choice', 'kanske'], ['frequency', 'jamt'], ['suffix', 'Tappa kort'], ['suffix', 'x'.repeat(41)]] as const) {
    await assert.rejects(rorelseval(pool, A, 901, { [falt]: varde }), nekas(`clip_choices_${falt}_check`), `${falt} ${varde.slice(0, 9)}`);
  }

  // Raden som varje fall utgår från är hel, så det är just ändringen som nekas.
  const [kalla, plats, variant] = ['one_source', 'place_whole', 'only_variant'].map((regel) => nekas(`clip_choices_${regel}`));
  const REGLER = [
    ['både rörelse och filmklipp', { clip_id: A.klipp }, kalla],
    ['varken rörelse eller filmklipp', { motion_id: null, motion_version: null }, kalla],
    ['en rörelse utan version', { motion_version: null }, kalla],
    ['en version som inte finns', { motion_version: 9 }, nekas('clip_choices_motion_version', '23503')],
    ['en annan dealers filmklipp', { motion_id: null, motion_version: null, dealer_id: A.filmdealer, clip_id: B.klipp }, nekas('clip_choices_clip', '23503')],
    ['en annan persons rörelse', { motion_id: B.rorelse }, nekas('motion_copy_follows_dealer')],
    ['utan plats men inte bortvald', { ...UTAN_PLATS }, plats],
    ['utan plats men med ett mål', { ...UTAN_PLATS, ...FORVAL, choice: 'bortvald', seat: 1 }, plats],
    ['utan handling men med ankare', { action: null }, plats],
    ['handling utan ankare', { end_anchor: null }, plats],
    ['hur ofta på ett förval', { choice: 'forval', suffix: null }, variant],
    ['slutord på ett bortvalt', { choice: 'bortvald', frequency: null }, variant],
    ['tillbakadraget utan konto', { withdrawn_at: '2026-01-01' }, nekas('clip_choices_withdrawn_whole')],
    ['raderat utan tid', { ...TOMMA_TEXTER, removed_by: av }, nekas('clip_choices_removed_whole')],
    ['raderat med beskrivning', { ...TOMMA_TEXTER, ...RADERAT, description: 'x' }, nekas('clip_choices_removed_is_empty')],
    ['raderat med stämning', { ...TOMMA_TEXTER, ...RADERAT, mood: 'x' }, nekas('clip_choices_removed_is_empty')],
    ['raderat med slutord', { ...TOMMA_TEXTER, ...RADERAT, suffix: 'x' }, nekas('clip_choices_removed_is_empty')],
  ] satisfies [string, Rad, unknown][];
  for (const [vad, andrat, fel] of REGLER) await assert.rejects(rorelseval(pool, A, 901, andrat), fel!, vad);

  await rorelseval(pool, A, 901, { ...STORST, suffix: 'x'.repeat(40) });
  await assert.rejects(rorelseval(pool, A, 902), nekas('clip_choices_one_per_motion', '23505'));
  // Ett klipp utan plats går in när det är bortvalt, och samma klipp går inte in två gånger.
  await filmval(pool, A, 903, { ...UTAN_PLATS, choice: 'bortvald' });
  await assert.rejects(filmval(pool, A, 904), nekas('clip_choices_one_per_clip', '23505'));

  await nyttKort(pool, A, 901, STORST);
  for (const [nr, kort] of [KORT, VILA].entries()) {
    await nyttKort(pool, A, 902 + nr, kort);
    await assert.rejects(nyttKort(pool, A, 910, kort), nekas('clip_cards_one_per_card', '23505'), String(kort['action']));
    await nyttKort(pool, B, 902 + nr, kort);
  }
});

test('ett raderat val går inte att väcka eller ändra i någon kolumn, och avtrycket står kvar', async (t) => {
  const { pool } = await medPersoner(t);
  await rorelseval(pool, A, 901);
  await assert.rejects(andra(pool, A.id(901), RADERAT), nekas('clip_choices_removed_is_empty'), 'texterna är kvar');
  await andra(pool, A.id(901), { ...TOMMA_TEXTER, ...RADERAT });
  const raderat = await valet(pool, A.id(901));
  assert.equal(raderat['sha256'], AVTRYCK);

  const annat: Rad = {
    id: A.id(902), dealer_id: A.filmdealer, motion_id: B.rorelse, motion_version: 2, clip_id: A.klipp, sha256: 'd'.repeat(64), ...VILA, seat: 2, hand: 2,
    card: 2, direction: 'ut', source_hand: 1, start_anchor: 'A1', end_anchor: 'A1', choice: 'bortvald', frequency: 'ofta', steerable: true, suffix: 'x', description: 'x',
    mood: 'x', resting: true, withdrawn_at: '2026-01-01', withdrawn_by: av, removed_at: null, removed_by: null, revision: 2,
  };
  assert.deepEqual(Object.keys(annat).sort(), Object.keys(raderat).sort(), 'Varje kolumn i tabellen prövas.');
  for (const [falt, varde] of Object.entries(annat)) await assert.rejects(andra(pool, A.id(901), { [falt]: varde }), FAST, falt);
  await assert.rejects(andra(pool, A.id(901), { removed_at: null, removed_by: null }), FAST, 'väcka');
  assert.deepEqual(await valet(pool, A.id(901)), raderat);
});

// Schemats rader --------------------------------------------------------------------------------------------------

test('nivåerna är öppna uppåt, och bara de tre texterna går att tömma i schemats rader, av ägaren', async (t) => {
  const { pool, som } = await medPersoner(t);
  await laggInKlippval(pool, A);
  await schemarad(pool, A, 2, { level: 5 });
  await assert.rejects(schemarad(pool, A, 3, { level: 0 }), nekas('motion_schedule_items_level_check'));

  const urval = `WHERE schedule_id = '${A.dealer}' AND position = 1`;
  const raden = async (): Promise<Rad> => (await las(pool, `SELECT * FROM studio.motion_schedule_items ${urval}`))[0]!;
  const fore = await raden();
  assert.equal(fore['calm'], false, 'En rad utan calm är inte lugn.');
  const annat: Rad = {
    schedule_id: A.schema, schedule_version: 2, position: 9, level: 2, action: 'vila', required: true, motion_id: B.rorelse, motion_version: 2, seat: 1,
    hand: 1, card: 1, direction: 'ut', source_hand: 1, choice: 'bortvald', frequency: 'ofta', description: 'Något annat', mood: 'glad', steerable: true, suffix: 'x', calm: true,
  };
  assert.deepEqual(Object.keys(annat).sort(), Object.keys(fore).sort(), 'Varje kolumn i tabellen prövas.');
  const migrator = som('migrator');
  const TEXTER = Object.keys(TOMMA_TEXTER);
  for (const [falt, varde] of Object.entries(annat)) {
    await assert.rejects(migrator.query(`UPDATE studio.motion_schedule_items SET ${falt} = $1 ${urval}`, [varde]), FAST, falt);
    const tomda = TEXTER.filter((text) => text !== falt).map((text) => `${text} = NULL`).join(', ');
    await assert.rejects(migrator.query(`UPDATE studio.motion_schedule_items SET ${tomda}, ${falt} = $1 ${urval}`, [varde]), FAST, `${falt} med tömningen`);
  }
  await assert.rejects(migrator.query(`DELETE FROM studio.motion_schedule_items ${urval}`), FAST);
  const tom = (text: string): string => `UPDATE studio.motion_schedule_items SET ${text} = NULL ${urval}`;
  for (const roll of ['studio', 'dealerworker'] as const) await assert.rejects(som(roll).query(tom('mood')), { code: '42501' }, roll);
  assert.deepEqual(await raden(), fore);
  for (const text of TEXTER) await migrator.query(tom(text));
  assert.deepEqual(await raden(), { ...fore, ...TOMMA_TEXTER });
  await assert.rejects(migrator.query(tom('mood')), FAST, 'Det finns inget kvar att tömma.');
});

test('filen går in i en databas som har rader sedan tidigare: de är inte lugna och är annars lika', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Som i molnet, där 067 redan är körd. Rättigheterna i dag nämner det som filen skapar, så de läggs först i nästa körning. 077 ändrar
  // filens tabeller, så den kommer alltid efter.
  await assert.rejects(kor(filer.filter(({ version }) => version !== 64 && version !== 77)), /Rättigheterna/);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  const rader = (): Promise<Rad[]> => las(pool, 'SELECT * FROM studio.motion_schedule_items ORDER BY schedule_id, schedule_version, position');
  const fore = await rader();
  assert.ok(fore.length >= 5 && !('calm' in fore[0]!));
  assert.equal((await kor(filer)).klar, true);
  assert.deepEqual(await rader(), fore.map((rad) => ({ ...rad, calm: false, source_hand: null })));
});

// Raderingen av en person -----------------------------------------------------------------------------------------

test('raderingen tömmer de frysta raderna hos filmdealern och i det egna schemat, vilka av texterna de än har', async (t) => {
  const { pool, som } = await medPersoner(t);
  const FALL = [[], ['description'], ['mood'], ['suffix'], ['description', 'mood'], ['mood', 'suffix'], ['description', 'mood', 'suffix']];
  for (const p of [A, B]) {
    await egetSchema(pool, p, 1);
    for (const [nr, falt] of FALL.entries()) {
      const texter: Rad = { choice: 'variant', ...Object.fromEntries(falt.map((text) => [text, p.adress])) };
      await schemarad(pool, p, nr, texter);
      // Ett klipp ligger en gång i en version, så varje fall har en egen.
      await kopiera(pool, 'studio.film_dealer_versions', `r.dealer_id = '${p.filmdealer}' AND r.version = 1`, { version: nr + 2 });
      await laggIn(pool, 'studio.film_dealer_clips', { dealer_id: p.filmdealer, dealer_version: nr + 2, position: 1, clip_id: p.klipp, ...texter });
    }
  }
  const frysta = async (p: Person): Promise<Rad[]> => [
    ...await las(pool, 'SELECT * FROM studio.film_dealer_clips WHERE dealer_id = $1 ORDER BY dealer_version, position', [p.filmdealer]),
    ...await las(pool, 'SELECT * FROM studio.motion_schedule_items WHERE schedule_id = $1 ORDER BY position', [p.dealer]),
  ];
  const [mina, grannens] = [await frysta(A), await frysta(B)];
  assert.equal(mina.length, 1 + 2 * FALL.length);
  await borjaRadera(pool, A);
  await taBortFilerna(pool, A);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  assert.deepEqual(await frysta(A), mina.map((rad) => ({ ...rad, ...TOMMA_TEXTER })), 'Bara texterna är borta.');
  assert.deepEqual(await frysta(B), grannens);
});

test('raderingen tömmer texterna i korten, valen och det egna schemat, och sedan är de fasta', async (t) => {
  const { pool, som } = await medPersoner(t);
  for (const p of [A, B]) await laggInKlippval(pool, p);
  await borjaRadera(pool, A);
  await taBortFilerna(pool, A);
  const mina = async (): Promise<Bild> =>
    new Map([...await bild(pool)].filter(([namn]) => /^studio\.(clip_cards|clip_choices|motion_schedule_items) /.test(namn)));
  const fore = await mina();
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  const efter = await mina();
  // Allt annat är orört: grannens rader, personens raderade val och schemat som en scen har låst.
  const kort = `studio.clip_cards ${A.id(401)}`;
  const [docka, film] = [402, 403].map((nr) => `studio.clip_choices ${A.id(nr)}`) as [string, string];
  const egen = `studio.motion_schedule_items ${A.dealer} 1 1`;
  assert.deepEqual(skillnad(fore, efter), {
    [kort]: 'description mood revision', [docka]: 'description mood revision suffix', [film]: 'description mood revision', [egen]: 'description mood suffix',
  });
  for (const namn of [kort, docka, film, egen]) {
    const { description, mood, suffix } = efter.get(namn)!;
    assert.deepEqual([description, mood, suffix ?? null], [null, null, null], namn);
  }

  // Studion kan varken skriva tillbaka något eller lägga till. Hos grannen går båda.
  const studio = som('studio');
  const TOMD = nekas('erased_is_final');
  const skriv = (tabell: string, id: string): Promise<unknown> => studio.query(`UPDATE studio.${tabell} SET description = 'Ny' WHERE id = $1`, [id]);
  await nyRorelseversion(pool, B, 3);
  for (const [tabell, nr] of [['clip_cards', 401], ['clip_choices', 402], ['clip_choices', 403]] as const) {
    await assert.rejects(skriv(tabell, A.id(nr)), TOMD, `${tabell} ${nr}`);
    await skriv(tabell, B.id(nr));
  }
  const INTE_AKTIV = nekas('only_active_person');
  await assert.rejects(nyttKort(studio, A, 901, VILA), INTE_AKTIV);
  await assert.rejects(rorelseval(studio, A, 901, { motion_version: 3 }), INTE_AKTIV);
  await assert.rejects(egetSchema(studio, A, 2), INTE_AKTIV);
  await assert.rejects(schemarad(studio, A, 2), INTE_AKTIV);
  await nyttKort(studio, B, 901, VILA);
  await rorelseval(studio, B, 901, { motion_version: 3 });
  await egetSchema(studio, B, 2);
  await schemarad(studio, B, 2);
});
