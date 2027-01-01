// Dealerns val som ett låst schema, i PGlite: vilka versioner som skrivs, vad som står i dem och vad läsningen visar.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import type { Rad } from '@scout/grund-databas';
import { MATT } from '@scout/innehall-bord/matt';
import { taDealerlas } from '@scout/innehall-personer/lagring';
import { ID } from '@scout/prov-fixtur';
import { BORDETS_TIDER } from '../blackjack/standard-1.ts';
import type { Klippkort, Klippref, Schemarad, Schemasvar, Valrad } from '../format.ts';
import { frysDealernsSchema, frysSchema, lasDealernsRorelser, lasKlippval } from '../lagring.ts';
import {
  ANNAN_DOCKA, DOCKA, egen, gor, kortet, laggIn, nyttId, OGILTIGT, paketets, raden, SAKNAS, skrivDirektiv, start, valj, type Varld,
} from './klippval-hjalp.ts';

const LISTA = { id: nyttId(601), version: 1 };
const A1 = ({ fran, till }: Schemarad): boolean => fran.namn === 'A1' && till.namn === 'A1';
const handlingen = (handling: string, duger: (rad: Schemarad) => boolean = () => true): Schemarad =>
  raden((rad) => rad.handling === handling && rad.val === 'forval' && duger(rad));
const heltKort = (plats: number): Schemarad => handlingen('ge-kort', ({ mal, kedja }) => mal.plats === plats && mal.hand === 1 && mal.kort === 1 && kedja.length > 1);
/** En lista som går att spela: vilan, vägen till skon och hem, två kort och en handling som inte krävs. */
const RADERNA = {
  vila: handlingen('vila', A1), till: handlingen('till-skon', ({ fran }) => fran.namn === 'A1'), fran: handlingen('fran-skon'),
  ettan: heltKort(1), tvaan: heltKort(2), titta: handlingen('titta', A1),
};
type Namn = keyof typeof RADERNA;
type Varlden = Varld & { readonly lista: Readonly<Record<Namn, Klippref>> };

async function medLista(t: TestContext): Promise<Varlden> {
  const v = await start(t);
  const lista: Partial<Record<Namn, Klippref>> = {};
  for (const [nr, namn] of (Object.keys(RADERNA) as Namn[]).entries()) lista[namn] = await paketets(v, 401 + nr, RADERNA[namn]);
  const hel = lista as Varlden['lista'];
  await gor(v.studio, (tx) => frysSchema(tx, {
    ...LISTA, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
    rader: (Object.keys(RADERNA) as Namn[]).map((namn) => ({ rad: RADERNA[namn], rorelse: { id: hel[namn].id, version: 1 } })),
  }));
  return { ...v, lista: hel };
}

/** Som Lägg ut: dealerns lås ensamt och sedan schemat. */
const frys = ({ studio }: Varld, dealerId: string = DOCKA): Promise<Schemasvar> => gor(studio, async (tx) => {
  await taDealerlas(tx, dealerId, 'ensamt');
  return frysDealernsSchema(tx, { dealerId, lista: LISTA });
});
const klart = (schema: { id: string; version: number }, tomma: readonly string[] = []): unknown =>
  ({ utfall: 'klar', schema, tomma: tomma.map((handling) => ({ handling, mal: {} })) });
const egna = (version: number): { id: string; version: number } => ({ id: DOCKA, version });

/** Varje låst rad som den står i databasen, också schemats egen. */
async function schemana({ admin }: Varld): Promise<string[]> {
  const { rows } = await admin.query<{ rad: string }>(
    `SELECT to_jsonb(s)::text AS rad FROM studio.motion_schedules s UNION ALL SELECT to_jsonb(i)::text FROM studio.motion_schedule_items i ORDER BY 1`,
  );
  return rows.map(({ rad }) => rad);
}
/** Rörelserna och valen i en av dealerns versioner, i ordning. */
async function raderI({ admin }: Varld, version: number, falt = 'choice'): Promise<Rad[]> {
  const { rows } = await admin.query(
    `SELECT motion_id AS id, ${falt} FROM studio.motion_schedule_items WHERE schedule_id = $1 AND schedule_version = $2 ORDER BY position`, [DOCKA, version],
  );
  return rows;
}
/** Sparar ett val med den revision som raden har nu. */
async function satt(v: Varld, klipp: Klippref, val: Valrad['val'] | null, mer: { kort?: Klippkort } & Partial<Pick<Valrad, 'beskrivning' | 'hurOfta'>> = {}): Promise<void> {
  const rad = (await lasKlippval(v.studio, DOCKA)).val.find((ett) => ett.klipp.id === klipp.id);
  const svar = await valj(v, { klipp, revision: rad?.revision ?? null, val, ...mer });
  assert.notEqual(svar.utfall, 'passar_inte', inspect(svar));
}

test('ett ändrat val ger en ny version, och den gamla är rad för rad lika', async (t) => {
  const v = await medLista(t);
  const listan = await schemana(v);
  assert.deepEqual(await frys(v), klart(LISTA), 'utan egna val gäller listan');
  const klipp = await egen(v, 201, RADERNA.ettan);
  assert.deepEqual(await frys(v), klart(LISTA), 'ett nytt klipp utan val ändrar inget');
  assert.deepEqual(await schemana(v), listan);

  await satt(v, klipp, 'forval');
  assert.deepEqual(await frys(v), klart(egna(1)));
  const efterEtt = await schemana(v);
  assert.deepEqual(await raderI(v, 1), [
    { id: v.lista.vila.id, choice: 'forval' }, { id: v.lista.till.id, choice: 'forval' }, { id: v.lista.fran.id, choice: 'forval' },
    { id: v.lista.ettan.id, choice: 'variant' }, { id: v.lista.tvaan.id, choice: 'forval' }, { id: v.lista.titta.id, choice: 'forval' },
    { id: klipp.id, choice: 'forval' },
  ]);
  assert.deepEqual(await frys(v), klart(egna(1)), 'oförändrade val ger ingen ny');
  assert.deepEqual(await schemana(v), efterEtt);

  await satt(v, v.lista.ettan, 'bortvald');
  assert.deepEqual(await frys(v), klart(egna(2)));
  const nu = new Set(await schemana(v));
  assert.deepEqual([...listan, ...efterEtt].filter((rad) => !nu.has(rad)), [], 'listan och version 1 är orörda');
  const { rows } = await v.admin.query('SELECT DISTINCT label FROM studio.motion_schedules WHERE id = $1', [DOCKA]);
  assert.deepEqual(rows, [{ label: 'Dealerns egna val' }]);
});

test('A, B och A igen använder den första versionen, och utan ändringar gäller listan igen', async (t) => {
  const v = await medLista(t);
  await satt(v, v.lista.titta, 'bortvald');
  assert.deepEqual(await frys(v), klart(egna(1), ['titta']));
  const klipp = await egen(v, 201, RADERNA.ettan);
  await satt(v, klipp, 'variant', { hurOfta: 'ofta' });
  assert.deepEqual(await frys(v), klart(egna(2), ['titta']));
  const bada = await schemana(v);
  await satt(v, klipp, null);
  assert.deepEqual(await frys(v), klart(egna(1), ['titta']));
  // Raderna finns kvar, men säger nu detsamma som listan.
  await satt(v, v.lista.titta, null);
  assert.deepEqual(await frys(v), klart(LISTA));
  assert.deepEqual(await schemana(v), bada);
});

test('ett klipp som är bortvalt, vilande, tillbakadraget eller raderat står aldrig i en låst rad', async (t) => {
  const v = await medLista(t);
  const [borta, kvar] = [await egen(v, 201, RADERNA.ettan), await egen(v, 202, RADERNA.tvaan)];
  await satt(v, kvar, 'variant');
  await satt(v, borta, 'forval');
  const iSchemat = async (): Promise<boolean> => {
    const svar = await frys(v);
    assert.ok(svar.utfall === 'klar', inspect(svar));
    const alla = (await raderI(v, svar.schema.version)).map(({ id }) => id);
    assert.ok(alla.includes(kvar.id));
    return alla.includes(borta.id);
  };
  assert.equal(await iSchemat(), true);
  const av = `now(), removed_by = '${ID.konton.scout}'`;
  for (const lage of ['resting = true', `resting = false, withdrawn_at = now(), withdrawn_by = '${ID.konton.scout}'`, `withdrawn_at = NULL, withdrawn_by = NULL, choice = 'bortvald'`, `removed_at = ${av}`]) {
    await v.admin.query(`UPDATE studio.clip_choices SET ${lage} WHERE motion_id = $1`, [borta.id]);
    assert.equal(await iSchemat(), false, lage);
  }
});

test('ett tömt kort som krävs och varianter utan förval är brister, och då skrivs inget', async (t) => {
  const v = await medLista(t);
  const fore = await schemana(v);
  const brist = (slag: string, { handling, mal }: Schemarad): unknown => ({ utfall: 'brister', brister: [{ slag, uppgift: { handling, mal } }] });
  await satt(v, v.lista.tvaan, 'bortvald');
  assert.deepEqual(await frys(v), brist('utan-klipp', RADERNA.tvaan));
  await satt(v, v.lista.tvaan, 'variant');
  assert.deepEqual(await frys(v), brist('utan-forval', RADERNA.tvaan));
  await satt(v, v.lista.tvaan, null);
  await satt(v, v.lista.fran, 'bortvald');
  assert.deepEqual(await frys(v), brist('utan-klipp', RADERNA.fran), 'utan vägen hem stannar varje kort');
  assert.deepEqual(await schemana(v), fore);
});

test('en annan dealers val och rörelser är aldrig med', async (t) => {
  const v = await medLista(t);
  const annans = await egen(v, 201, RADERNA.ettan, { dealerId: ANNAN_DOCKA });
  await valj(v, { dealerId: ANNAN_DOCKA, klipp: annans, revision: null, val: 'forval' });
  await skrivDirektiv(v, { dealerId: ANNAN_DOCKA, kort: kortet(RADERNA.vila), lugn: true });
  assert.deepEqual(await frys(v), klart(LISTA));
  // En rad som har gått förbi dörren: dockan har valt den andra dealerns rörelse.
  const { rows: [rad] } = await v.admin.query('SELECT to_jsonb(c) AS rad FROM studio.clip_choices c');
  const { id: _id, ...resten } = (rad as { rad: Rad }).rad;
  await laggIn(v.admin, 'studio.clip_choices', { ...resten, dealer_id: DOCKA });
  assert.deepEqual(await frys(v), klart(LISTA));
  const klippen = async (dealerId: string): Promise<string[]> => (await lasDealernsRorelser(v.studio, { dealerId, lista: LISTA })).map(({ klipp }) => klipp.id);
  assert.deepEqual(await klippen(DOCKA), Object.values(v.lista).map(({ id }) => id));
  assert.ok((await klippen(ANNAN_DOCKA)).includes(annans.id));
  const svar = await frys(v, ANNAN_DOCKA);
  assert.deepEqual(svar, klart({ id: ANNAN_DOCKA, version: 1 }));
});

test('läsningen visar det som låses, och om en egen rörelse är ny, godkänd eller underkänd', async (t) => {
  const v = await medLista(t);
  const [ny, godkand, underkand] = [await egen(v, 201, RADERNA.ettan), await egen(v, 202, RADERNA.ettan), await egen(v, 203, RADERNA.ettan)];
  await satt(v, godkand, 'forval');
  await satt(v, underkand, 'bortvald');
  await satt(v, v.lista.titta, 'bortvald');
  const alla = await lasDealernsRorelser(v.studio, { dealerId: DOCKA, lista: LISTA });
  const visas = new Map(alla.map(({ klipp, granskning, val, listans, rad, foljerMed }) => [klipp.id, [granskning, val, listans, rad?.revision ?? null, foljerMed]]));
  assert.deepEqual(visas.get(ny.id), ['ny', 'bortvald', null, null, false]);
  assert.deepEqual(visas.get(godkand.id), ['godkand', 'forval', null, 1, true]);
  assert.deepEqual(visas.get(underkand.id), ['underkand', 'bortvald', null, 1, false]);
  assert.deepEqual(visas.get(v.lista.ettan.id), ['godkand', 'variant', 'forval', null, true]);
  assert.deepEqual(visas.get(v.lista.titta.id), ['godkand', 'bortvald', 'forval', 1, false]);

  assert.deepEqual(await frys(v), klart(egna(1), ['titta']));
  assert.deepEqual(await raderI(v, 1), alla.filter(({ foljerMed }) => foljerMed).map(({ klipp, val }) => ({ id: klipp.id, choice: val })));
  assert.deepEqual(visas.size, Object.keys(RADERNA).length + 3);
});

test('en ny version av en egen rörelse är ny, och den valda följer med tills den byts', async (t) => {
  const v = await medLista(t);
  const klipp = await egen(v, 201, RADERNA.ettan);
  await satt(v, klipp, 'forval');
  await v.admin.query('INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(m, \'{"version": 2}\')).* FROM studio.motion_versions m WHERE motion_id = $1', [klipp.id]);
  const egnaKlipp = (await lasDealernsRorelser(v.studio, { dealerId: DOCKA, lista: LISTA })).filter((ett) => ett.klipp.id === klipp.id);
  assert.deepEqual(egnaKlipp.map(({ klipp: ett, granskning, foljerMed }) => [ett, granskning, foljerMed]), [
    [{ ...klipp, version: 1 }, 'godkand', true], [{ ...klipp, version: 2 }, 'ny', false],
  ]);
  await frys(v);
  assert.deepEqual((await raderI(v, 1, 'motion_version')).filter(({ id }) => id === klipp.id), [{ id: klipp.id, motion_version: 1 }]);
});

test('en flyttad rörelse låses med kortets handling, men aldrig i en lista', async (t) => {
  const v = await medLista(t);
  await satt(v, v.lista.titta, 'variant', { kort: kortet(RADERNA.vila) });
  assert.deepEqual(await frys(v), klart(egna(1), ['titta']));
  const flyttad = (await raderI(v, 1, 'action, required, choice')).find(({ id }) => id === v.lista.titta.id);
  assert.deepEqual(flyttad, { id: v.lista.titta.id, action: 'vila', required: true, choice: 'variant' });
  const rad: Schemarad = { ...RADERNA.titta, handling: 'vila', kravs: true };
  await assert.rejects(gor(v.studio, (tx) => frysSchema(tx, {
    id: nyttId(602), version: 1, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER, rader: [{ rad, rorelse: { id: v.lista.titta.id, version: 1 } }],
  })), OGILTIGT);
});

test('klippets och kortets texter och lugn låses, och ett ändrat direktiv är en ny version', async (t) => {
  const v = await medLista(t);
  await skrivDirektiv(v, { kort: kortet(RADERNA.ettan), beskrivning: 'Kortets', stamning: 'glad', lugn: true });
  await satt(v, v.lista.ettan, 'forval', { beskrivning: 'Klippets' });
  const texterna = async (version: number): Promise<Rad | undefined> =>
    (await raderI(v, version, 'description, mood, calm')).find(({ id }) => id === v.lista.ettan.id);
  assert.deepEqual(await frys(v), klart(egna(1)));
  assert.deepEqual(await texterna(1), { id: v.lista.ettan.id, description: 'Klippets', mood: 'glad', calm: true });
  await skrivDirektiv(v, { kort: kortet(RADERNA.ettan), revision: 1, stamning: 'trött' });
  assert.deepEqual(await frys(v), klart(egna(2)));
  assert.deepEqual(await texterna(2), { id: v.lista.ettan.id, description: 'Klippets', mood: 'trött', calm: false });
});

test('en okänd lista och fel form nekas', async (t) => {
  const v = await medLista(t);
  await satt(v, v.lista.titta, 'bortvald');
  const med = (andrat: Partial<Parameters<typeof frysDealernsSchema>[1]>): Promise<Schemasvar> =>
    gor(v.studio, (tx) => frysDealernsSchema(tx, { dealerId: DOCKA, lista: LISTA, ...andrat }));
  const okand = { ...LISTA, version: 9 };
  await assert.rejects(med({ lista: okand }), SAKNAS);
  await assert.rejects(lasDealernsRorelser(v.studio, { dealerId: DOCKA, lista: okand }), SAKNAS);
  for (const andrat of [{ dealerId: 'x' }, { lista: { id: 'x', version: 1 } }, { lista: { ...LISTA, version: 0 } }]) {
    await assert.rejects(med(andrat), OGILTIGT);
    await assert.rejects(lasDealernsRorelser(v.studio, { dealerId: DOCKA, lista: LISTA, ...andrat }), OGILTIGT);
  }
});
