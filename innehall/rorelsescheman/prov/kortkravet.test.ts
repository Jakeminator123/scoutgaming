// Kortets krav på kartan mot det som servern säger, i PGlite: ett kort som lyser är ett kort som servern tar emot, och inget annat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect, isDeepStrictEqual } from 'node:util';
import { ID } from '@scout/prov-fixtur';
import { BORDETS_TIDER } from '../blackjack/standard-1.ts';
import type { Besked, Kartklipp, Klippkort, Schemarad } from '../format.ts';
import { passar } from '../kontroll.ts';
import { kortkravet, lasDealernsRorelser, lasKlippval, sparaKlippval } from '../lagring.ts';
import { urvalet } from '../urval.ts';
import {
  ANNAN_DOCKA, DOCKA, egen, film, FILMDEALER, gor, INAKTUELL, KEDJAN, kortet, laggIn, laggInLista, lasFilmen, nyttId, paketets, PROVLISTAN, raden, start, valj, type Varld,
} from './klippval-hjalp.ts';

const LANGT = Math.ceil((BORDETS_TIDER.kortMs * 30) / 1000) + 1;
const nyVersion = (rad: Schemarad): Schemarad => ({ ...rad, fran: { ...rad.fran, version: 'en-annan' } });

/** Filmdealerns karta räknas som i innehall/filmklipp: ett klipp som aldrig kan spelas är som ett underkänt, men går att välja. */
const kartan = async (v: Varld, dealerId: string): Promise<readonly Kartklipp[]> => (dealerId === FILMDEALER
  ? urvalet([...v.filmer].map(([id, { uppgift, avtryck, kanSpelas }]) => ({
    klipp: { slag: 'film', id }, uppgift, avtryck, granskning: kanSpelas ? 'godkand' : 'underkand', niva: 1, listans: null,
  })), await lasKlippval(v.studio, dealerId)).klipp.map((ett) => ({ ...ett, garAttValja: ett.garAttValja && !v.filmer.get(ett.klipp.id)!.underkant }))
  : lasDealernsRorelser(v.studio, { dealerId, lista: PROVLISTAN }));

/** Serverns svar när klippet flyttas till kortet: beskeden, eller att klippet inte går att välja alls. Inget sparas. */
async function serverns(v: Varld, dealerId: string, { klipp, rad }: Kartklipp, kort: Klippkort): Promise<readonly Besked[] | 'inaktuell'> {
  const stopp = new Error('rulla tillbaka');
  let besked: readonly Besked[] | 'inaktuell' = 'inaktuell';
  await assert.rejects(gor(v.studio, async (tx) => {
    const svar = await sparaKlippval(tx, { dealerId, klipp, revision: rad?.revision ?? null, kort, val: 'variant' }, lasFilmen(v));
    besked = svar.utfall === 'passar_inte' ? svar.besked : [];
    throw stopp;
  }), (fel) => fel === stopp || INAKTUELL(fel));
  return besked;
}

/** Varje klipp mot varje kort. Ut kommer beskeden, och klippen som inte går att välja alls. */
async function lika(v: Varld, dealerId: string, korten: readonly Klippkort[], vad: string): Promise<{ sagda: Set<Besked>; fasta: string[] }> {
  const [karta, sagda] = [await kartan(v, dealerId), new Set<Besked>()];
  for (const ett of karta) {
    for (const kort of korten) {
      const pa = karta.filter((annat) => isDeepStrictEqual(annat.kort, kort));
      const besked = passar(ett.uppgift, kortkravet(kort, ett.klipp, pa));
      assert.deepEqual(ett.garAttValja ? besked : 'inaktuell', await serverns(v, dealerId, ett, kort), `${vad}: ${ett.klipp.id} på ${inspect(kort)}`);
      if (ett.garAttValja) for (const ord of besked) sagda.add(ord);
    }
  }
  return { sagda, fasta: karta.filter(({ garAttValja }) => !garAttValja).map(({ klipp }) => klipp.id) };
}

/** Det som gör att ett förval inte gäller, hur raden blir som den var, och om klippet ändå går att välja. */
const SOVER = {
  vilar: ['resting = true', 'resting = false', true],
  tillbakadraget: [`withdrawn_at = now(), withdrawn_by = '${ID.konton.scout}'`, 'withdrawn_at = NULL, withdrawn_by = NULL', false],
  'utbytt källa': [`sha256 = translate(sha256, '0123456789abcdef', '123456789abcdef0')`, `sha256 = translate(sha256, '123456789abcdef0', '0123456789abcdef')`, false],
} as const;

test('dockans klipp får samma besked på kartan som av servern, på listans kort, i ett hål och på ett eget kort', async (t) => {
  const v = await start(t);
  await laggInLista(v, []);
  const vinka: Schemarad = nyVersion({ ...KEDJAN, handling: 'vinka' });
  const halet: Schemarad = { ...KEDJAN, mal: { ...KEDJAN.mal, hand: 3 } };
  const forval = await egen(v, 201, vinka);
  await valj(v, { klipp: forval, revision: null, val: 'forval' });
  await valj(v, { klipp: await paketets(v, 202, KEDJAN), revision: null, val: 'forval', beskrivning: 'Ler' });
  for (const [nr, gjord, andrat] of [
    [203, KEDJAN, {}], [204, KEDJAN, { rutor: LANGT }], [205, nyVersion(KEDJAN), {}], [206, KEDJAN, { rattighet: 'blocked' }], [207, halet, {}],
    [208, raden(({ handling }) => handling === 'vila'), {}],
  ] as const) await egen(v, nr, gjord, andrat);
  // Grannens klipp är aldrig med på kartan.
  const grannens = await egen(v, 209, KEDJAN, { dealerId: ANNAN_DOCKA });
  assert.ok(!(await kartan(v, DOCKA)).some(({ klipp }) => klipp.id === grannens.id));

  const korten = [kortet(KEDJAN), kortet(vinka), kortet(halet)];
  assert.deepEqual(await lika(v, DOCKA, korten, 'förvalet gäller'), { sagda: new Set<Besked>(['fel_mal', 'fel_ankare', 'fel_ankarversion', 'for_langt', 'sparrad']), fasta: [] });
  const eget = async (): Promise<readonly Besked[]> => {
    const karta = await kartan(v, DOCKA);
    return passar(karta.find(({ klipp }) => klipp.id === nyttId(203))!.uppgift, kortkravet(korten[1]!, { slag: 'rorelse', id: nyttId(203), version: 1 }, karta.filter(({ kort }) => isDeepStrictEqual(kort, korten[1]))));
  };
  assert.deepEqual(await eget(), ['fel_ankarversion'], 'utanför listan kommer kravet ur förvalet');
  for (const [lage, [satt, igen, garAttValja]] of Object.entries(SOVER)) {
    await v.admin.query(`UPDATE studio.clip_choices SET ${satt} WHERE motion_id = $1`, [forval.id]);
    assert.deepEqual((await lika(v, DOCKA, korten, lage)).fasta, garAttValja ? [] : [forval.id], lage);
    assert.deepEqual(await eget(), [], lage);
    await v.admin.query(`UPDATE studio.clip_choices SET ${igen} WHERE motion_id = $1`, [forval.id]);
  }
  assert.deepEqual(await eget(), ['fel_ankarversion']);
});

test('listans förval som paketet har bytt ut ställer inga krav och går inte att välja, vad dess rad än säger', async (t) => {
  const v = await start(t);
  const utbytt: Schemarad = { ...KEDJAN, handling: 'vinka', rutor: KEDJAN.rutor + 1 };
  const [gammalt, nytt] = [await paketets(v, 201, utbytt), await egen(v, 202, nyVersion(utbytt))];
  await laggInLista(v, [[gammalt, utbytt]]);
  await laggIn(v.admin, 'studio.clip_choices', {
    dealer_id: DOCKA, motion_id: gammalt.id, motion_version: 1, sha256: 'a'.repeat(64), choice: 'forval', action: utbytt.handling, seat: utbytt.mal.plats, hand: utbytt.mal.hand,
    card: utbytt.mal.kort, start_anchor: utbytt.fran.namn, end_anchor: utbytt.till.namn,
  });
  assert.deepEqual((await kartan(v, DOCKA)).map(({ klipp, val, rad }) => [klipp.id, val, rad?.val]), [[gammalt.id, 'forval', 'forval'], [nytt.id, 'bortvald', undefined]]);
  assert.deepEqual(await lika(v, DOCKA, [kortet(utbytt)], 'utbytt i paketet'), { sagda: new Set(), fasta: [gammalt.id] });
});

test('filmens klipp får samma besked på kartan som av servern, och ett förval som inte spelas ställer inga krav', async (t) => {
  const v = await start(t);
  const forval = await film(v, 201, KEDJAN);
  await valj(v, { klipp: forval, revision: null, val: 'forval' });
  const annanKamera = await film(v, 202, KEDJAN, { kamera: 'kamera-2' });
  await film(v, 203, nyVersion(KEDJAN));
  await film(v, 204, KEDJAN, { rutor: LANGT });
  await film(v, 205, KEDJAN, { bordsform: 'ett annat bord' });
  await film(v, 206, KEDJAN, { rattighet: 'blocked' });
  await film(v, 207, { ...KEDJAN, handling: 'vinka' });
  const korten = [kortet(KEDJAN), kortet({ ...KEDJAN, mal: { ...KEDJAN.mal, hand: 3 } })];
  const ALLA = new Set<Besked>(['fel_handling', 'fel_mal', 'fel_ankarversion', 'for_langt', 'fel_bordsform', 'fel_kamera', 'sparrad']);
  assert.deepEqual(await lika(v, FILMDEALER, korten, 'förvalet gäller'), { sagda: ALLA, fasta: [] });
  const krav = async (): Promise<string | null> =>
    kortkravet(korten[0]!, annanKamera, (await kartan(v, FILMDEALER)).filter(({ kort }) => isDeepStrictEqual(kort, korten[0]))).kamera;
  assert.equal(await krav(), 'kamera-1');
  for (const [lage, [satt, igen, garAttValja]] of Object.entries(SOVER)) {
    await v.admin.query(`UPDATE studio.clip_choices SET ${satt} WHERE clip_id = $1`, [forval.id]);
    const { sagda, fasta } = await lika(v, FILMDEALER, korten, lage);
    assert.deepEqual(fasta, garAttValja ? [] : [forval.id], lage);
    assert.ok(!sagda.has('fel_kamera') && !sagda.has('fel_ankarversion'), lage);
    assert.equal(await krav(), null, lage);
    await v.admin.query(`UPDATE studio.clip_choices SET ${igen} WHERE clip_id = $1`, [forval.id]);
  }
  // Underkänt, och spärrat eller gjort för en annan kamera än versionens.
  for (const underkant of [true, false]) {
    v.filmer.set(forval.id, { ...v.filmer.get(forval.id)!, underkant, kanSpelas: false });
    assert.deepEqual((await lika(v, FILMDEALER, korten, `kan inte spelas, underkänt: ${underkant}`)).fasta, underkant ? [forval.id] : []);
    assert.equal(await krav(), null);
  }
});
