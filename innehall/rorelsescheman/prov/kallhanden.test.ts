// Källhanden i lagringen, i PGlite: två delningar till samma hand är två kort, två förval och två rader i schemat, och ett schema utan
// dem är som förut. Databasens egna regler prövas i grund/databas/prov/schema-kallhand.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { MATT } from '@scout/innehall-bord/matt';
import { BORDETS_TIDER } from '../blackjack/standard-1.ts';
import type { Klippmal, Klippref, Schemarad } from '../format.ts';
import { frysSchema, lasDealernsRorelser, lasKlippval, lasListansRorelser } from '../lagring.ts';
import {
  andrade, DOCKA, egen, frys, gor, kortet, laggInSpelbarLista, paketets, PROVLISTAN, raden, skrivDirektiv, SPELBARA, start, valen, valj, type Varld,
} from './klippval-hjalp.ts';

const delningen = (franHand?: number): Schemarad =>
  raden(({ handling, val, mal }) => handling === 'dela' && val === 'forval' && mal.plats === 3 && mal.hand === 3 && mal.franHand === franHand);
/** Hand 3 på plats 3: kortet tas från hand 2, som alltid, och från hand 1. */
const [NARMAST, ETTAN] = [delningen(), delningen(1)];

const kallorna = async ({ admin }: Varld, tabell: string): Promise<unknown[]> =>
  (await admin.query<{ source_hand: number | null }>(`SELECT source_hand FROM studio.${tabell} WHERE action = 'dela' ORDER BY source_hand NULLS FIRST`)).rows.map((rad) => rad.source_hand);

test('direktiv, förval och rörelse: samma kort med och utan källhand är två, och inget av dem rör det andra', async (t) => {
  const v = await start(t);
  for (const [nr, rad] of [NARMAST, ETTAN].entries()) {
    await skrivDirektiv(v, { kort: kortet(rad), beskrivning: `Direktiv ${nr}` });
    await valj(v, { klipp: await egen(v, 201 + nr, rad), revision: null, val: 'forval' });
  }
  const { kort, val } = await lasKlippval(v.studio, DOCKA);
  const malen: Klippmal[] = [{ plats: 3, hand: 3 }, { plats: 3, hand: 3, franHand: 1 }];
  const efterKalla = <T extends { readonly kort: { readonly mal: Klippmal } | null }>(rader: readonly T[]): T[] =>
    rader.toSorted((a, b) => (a.kort?.mal.franHand ?? 0) - (b.kort?.mal.franHand ?? 0));
  assert.deepEqual(efterKalla(kort).map((rad) => [rad.kort.mal, rad.beskrivning]), [[malen[0], 'Direktiv 0'], [malen[1], 'Direktiv 1']]);
  assert.deepEqual(efterKalla(val).map((rad) => [rad.kort?.mal, rad.val]), [[malen[0], 'forval'], [malen[1], 'forval']]);
  for (const tabell of ['motions', 'clip_cards', 'clip_choices']) assert.deepEqual(await kallorna(v, tabell), [null, 1], tabell);

  // Ett ändrat direktiv träffar bara sin egen rad.
  await skrivDirektiv(v, { kort: kortet(ETTAN), beskrivning: 'Nytt', revision: 1 });
  assert.deepEqual(efterKalla((await lasKlippval(v.studio, DOCKA)).kort).map(({ beskrivning, revision }) => [beskrivning, revision]), [['Direktiv 0', 1], ['Nytt', 2]]);
});

test('handen närmast före sparas alltid tom, också när någon skriver ut den', async (t) => {
  const v = await start(t);
  const utskriven = { ...kortet(NARMAST), mal: { ...NARMAST.mal, franHand: 2 } };
  const { andrad } = await skrivDirektiv(v, { kort: utskriven, beskrivning: 'Direktiv' });
  assert.deepEqual(andrad.efter.kort, kortet(NARMAST));
  assert.equal((await skrivDirektiv(v, { kort: kortet(NARMAST), beskrivning: 'Direktiv' })).utfall, 'oforandrat', 'det är samma kort');
  const klipp = await egen(v, 201, NARMAST);
  assert.deepEqual(andrade(await valj(v, { klipp, revision: null, val: 'forval', kort: utskriven })).map(({ efter }) => efter.kort), [kortet(NARMAST)]);
  for (const tabell of ['clip_cards', 'clip_choices']) assert.deepEqual(await kallorna(v, tabell), [null], tabell);
});

test('ett låst schema utan källhand är oförändrat, och med den är delningarna två rader som läses tillbaka hela', async (t) => {
  const v = await start(t);
  const lista = await laggInSpelbarLista(v);
  const utan = (Object.keys(SPELBARA) as (keyof typeof SPELBARA)[]).map((namn) => ({ rad: SPELBARA[namn], rorelse: { id: lista[namn].id, version: 1 } }));
  const schemat = (version: number, rader: typeof utan) => gor(v.studio, (tx) => frysSchema(tx, {
    ...PROVLISTAN, version, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER, rader,
  }));
  assert.equal(await schemat(1, utan), 'fanns', 'samma rader en gång till är samma version');

  const nya: { rad: Schemarad; rorelse: Klippref & { slag: 'rorelse' } }[] = [];
  for (const [nr, rad] of [NARMAST, ETTAN].entries()) {
    const rorelse = await paketets(v, 501 + nr, rad);
    assert.ok(rorelse.slag === 'rorelse');
    nya.push({ rad, rorelse });
  }
  assert.notEqual(nya[0]!.rorelse.id, nya[1]!.rorelse.id);
  const med = [...utan, ...nya.map(({ rad, rorelse: { id, version } }) => ({ rad, rorelse: { id, version } }))];
  assert.deepEqual([await schemat(2, med), await schemat(2, med)], ['ny', 'fanns']);
  assert.deepEqual(await kallorna(v, 'motion_schedule_items'), [null, 1]);
  assert.deepEqual((await lasListansRorelser(v.studio, PROVLISTAN.id)).map(({ rad }) => rad), med.map(({ rad }) => rad));
  await assert.rejects(schemat(2, med.map((ett) => (ett.rad === ETTAN ? { ...ett, rad: { ...ETTAN, mal: NARMAST.mal } } : ett))), 'en rad som säger fel källhand är inte samma schema');
});

test('dealerns eget schema bär källhanden, och ett bortval på den ena delningen lämnar den andra', async (t) => {
  const v = await start(t);
  await laggInSpelbarLista(v);
  const [narmast, ettan] = [await egen(v, 201, NARMAST), await egen(v, 202, ETTAN)];
  for (const klipp of [narmast, ettan]) await valj(v, { klipp, revision: null, val: 'forval' });
  const svar = await frys(v);
  assert.ok(svar.utfall === 'klar', inspect(svar));
  assert.deepEqual([svar.schema, await frys(v)], [{ id: DOCKA, version: 1 }, svar], 'samma val ger samma version');
  assert.deepEqual(await kallorna(v, 'motion_schedule_items'), [null, 1]);

  await valj(v, { klipp: narmast, revision: 1, val: 'bortvald' });
  assert.deepEqual(await valen(v), { [narmast.id]: 'bortvald', [ettan.id]: 'forval' });
  const kartan = await lasDealernsRorelser(v.studio, { dealerId: DOCKA, lista: PROVLISTAN });
  assert.deepEqual(kartan.filter(({ uppgift }) => uppgift.handling === 'dela').map(({ kort, val }) => [kort?.mal.franHand ?? null, val]), [[null, 'bortvald'], [1, 'forval']]);
});
