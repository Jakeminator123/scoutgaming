// schema/077-kallhanden.sql: källhanden är tom för allt som finns, står bara på en delning från en annan hand än den närmaste,
// och räknas i kortens och valens nycklar. PGlite. Varje roll mot varje kolumn prövas i roller-nekas.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad, Schemafil } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import { egetSchema, laggInKlippval, nyRorelseversion, nyttKort, RADERAT, rorelseval, schemarad, TOMMA_TEXTER } from './hjalp-klippval.ts';
import { A, B, type Bild, bild, laggInPersoner, skillnad } from './hjalp-person.ts';

/** Delningen till hand 4 på plats 2. */
const DELNING: Rad = { action: 'dela', seat: 2, hand: 4, card: null, direction: null, start_anchor: 'A2.3', end_anchor: 'A2.3' };
const TABELLERNA = ['motions', 'motion_schedule_items', 'film_clips', 'clip_cards', 'clip_choices'] as const;

test('filen går in i en databas med rader, och ingen rad ändras: källhanden är tom i alla', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  await assert.rejects(kor(filer.filter(({ version }) => version !== 77)), /Rättigheterna/);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  for (const p of [A, B]) await laggInKlippval(pool, p);
  // Två likadana delningar hos var sin dealer: också en delning som redan finns är tom, alltså från handen närmast före.
  for (const p of [A, B]) await nyttKort(pool, p, 901, DELNING);
  await schemarad(pool, A, 2, { action: 'dela', seat: 2, hand: 4 });
  const fore = await bild(pool);

  assert.equal((await kor(filer)).klar, true);
  const efter = await bild(pool);
  const medKolumnen = (namn: string): boolean => TABELLERNA.some((tabell) => namn.startsWith(`studio.${tabell} `));
  const utan: Bild = new Map([...efter].map(([namn, rad]) => {
    if (!medKolumnen(namn)) return [namn, rad];
    const { source_hand, ...resten } = rad;
    assert.equal(source_hand, null, namn);
    return [namn, resten];
  }));
  for (const tabell of TABELLERNA) assert.ok([...efter.keys()].some((namn) => namn.startsWith(`studio.${tabell} `)), `${tabell} har en rad att pröva`);
  assert.deepEqual(skillnad(fore, utan), { 'ops.schema_migrations 77': 'ny' });
});

test('källhanden nekas av databasen på allt annat än en delning från en annan hand än den närmaste', async (t) => {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  await egetSchema(pool, A, 1);
  for (const version of [2, 3, 4, 5]) await nyRorelseversion(pool, A, version);
  let nr = 910;
  const { start_anchor: _start, end_anchor: _slut, ...malet } = DELNING;
  const LAGG: Readonly<Record<(typeof TABELLERNA)[number], (rad: Rad) => Promise<unknown>>> = {
    motions: (rad) => laggIn(pool, 'studio.motions', { id: A.id(nr += 1), slug: `delning-${nr}`, label: 'Delning', ...malet, ...rad }),
    motion_schedule_items: (rad) => schemarad(pool, A, nr += 1, { ...malet, ...rad }),
    film_clips: (rad) => kopiera(pool, 'studio.film_clips', `r.id = '${A.klipp}'`, { id: A.id(nr += 1), ...DELNING, ...rad }),
    clip_cards: (rad) => nyttKort(pool, A, nr += 1, { ...DELNING, ...rad }),
    clip_choices: (rad) => rorelseval(pool, A, nr += 1, { ...DELNING, ...rad }),
  };
  const FEL = [
    ['handen närmast före', { source_hand: 3 }],
    ['närmast före hand 2', { hand: 2, source_hand: 1 }],
    ['samma hand', { hand: 3, source_hand: 3 }],
    ['en senare hand', { hand: 2, source_hand: 3 }],
    ['utan målhand', { hand: null, source_hand: 1 }],
    ['ett kort', { action: 'ge-kort', card: 2, source_hand: 1 }],
    ['en annan handling', { action: 'peka', source_hand: 1 }],
  ] satisfies [string, Rad][];
  for (const tabell of TABELLERNA) {
    for (const [vad, rad] of FEL) await assert.rejects(LAGG[tabell](rad), nekas(`${tabell}_source_hand_on_split`), `${tabell}: ${vad}`);
    for (const source_hand of [0, 4]) {
      await assert.rejects(LAGG[tabell]({ source_hand }), ({ code, constraint }) => code === '23514' && String(constraint).startsWith(`${tabell}_source_hand`), `${tabell}: ${source_hand}`);
    }
  }
  // Ett val utan plats har ingen handling, och då ingen källhand.
  await assert.rejects(
    LAGG.clip_choices({ ...TOMMA_TEXTER, action: null, seat: null, hand: null, start_anchor: null, end_anchor: null, choice: 'bortvald', frequency: null, source_hand: 1 }),
    nekas('clip_choices_source_hand_on_split'));

  const RATT: readonly Rad[] = [{ source_hand: 1 }, { source_hand: 2 }, { hand: 3, source_hand: 1 }, {}];
  for (const tabell of TABELLERNA) {
    for (const [i, rad] of RATT.entries()) await LAGG[tabell]({ ...rad, ...(tabell === 'clip_choices' && { motion_version: i + 1 }) });
  }
});

test('samma delning med och utan källhand är två kort, med var sitt förval, och ingen av dem finns två gånger', async (t) => {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  for (const version of [2, 3]) await nyRorelseversion(pool, A, version);
  const FORVAL: Rad = { ...DELNING, choice: 'forval', frequency: null, suffix: null };
  for (const [nr, source_hand] of [null, 1].entries()) {
    await nyttKort(pool, A, 901 + nr, { ...DELNING, source_hand });
    await assert.rejects(nyttKort(pool, A, 909, { ...DELNING, source_hand }), nekas('clip_cards_one_per_card', '23505'), String(source_hand));
    await rorelseval(pool, A, 901 + nr, { ...FORVAL, source_hand, motion_version: nr + 1 });
    await assert.rejects(rorelseval(pool, A, 909, { ...FORVAL, source_hand, motion_version: 3 }), nekas('clip_choices_one_default', '23505'), String(source_hand));
  }
  // Platsen blir ledig när förvalet raderas, som för andra kort.
  await pool.query('UPDATE studio.clip_choices SET description = NULL, mood = NULL, removed_at = $2, removed_by = $3 WHERE id = $1',
    [A.id(902), RADERAT['removed_at'], RADERAT['removed_by']] satisfies unknown[] as Parameters<Fragare['query']>[1]);
  await rorelseval(pool, A, 909, { ...FORVAL, source_hand: 1, motion_version: 3 });
});
