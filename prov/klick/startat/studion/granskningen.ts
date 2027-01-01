// Studions rutt för bockarna, Godkänn dealern och Godkänn inte, till uppladdningen.test.ts: samma databas och inloggningar. Inga
// egna prov. Dockorna, rörelserna och personen är påhittade: raderna finns, men ingen fil. Lagringens egna regler prövas i
// tjanster/dealerworker/jobb/granskningen.test.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { transaktion } from '@scout/grund-databas';
import type { Rutt } from '@scout/grund-konton';
import { MATT } from '@scout/innehall-bord/matt';
import { DOCKDELAR, RORELSEPROVET } from '@scout/innehall-dockor/format';
import { sparaDockversion, sparaProvbakning } from '@scout/innehall-dockor/lagring';
import { sparaRorelse } from '@scout/innehall-rorelser/lagring';
import type { Studion } from './mottagningen.ts';

type Vem = Parameters<Studion['anropa']>[4];
type Utfall = [number, unknown];
/** Det som mottagningen har öppet, och rutten som prövas. */
export type Granskningen = Studion & { granska: Rutt };

const NEKAD: Utfall = [403, 'nekad'];
const SAKNAS: Utfall = [404, 'saknas'];
const INAKTUELL: Utfall = [409, 'inaktuell'];
const OGILTIGT: Utfall = [422, 'ogiltigt'];
const MATTEN = { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };
const bocken = (version: number, del: string) => ({ version, gor: 'bocka', del });
const GODKANN = (version: number) => ({ version, gor: 'godkann' });
const GODKANN_INTE = (version: number) => ({ version, gor: 'godkann-inte' });

const granska = (s: Granskningen, vem: Vem, id: string, kropp: unknown): Promise<Response> =>
  s.anropa(s.granska, 'POST', `dockor/${id}/granska`, { id }, vem, kropp);
const fraga = async (s: Granskningen, id: string, kropp: unknown, vem: Vem = 'scout'): Promise<Utfall> => s.svarade(await granska(s, vem, id, kropp));
/** Hela svaret: inget konto, ingen person och inget namn. */
const ja = (id: string, version: number): Utfall => [200, { dealer: { id }, version }];

/** Provets fem rörelser, som alla dockor delar. De läggs in en gång. */
let rorelserna: Promise<string[]> | undefined;
async function laggInRorelserna(s: Granskningen): Promise<string[]> {
  const spar = await s.registrera('rorelser', null);
  const ankaret = (namn: string) => ({ namn, version: `${namn}-1` });
  return transaktion(s.studions, async (tx) => {
    const idn: string[] = [];
    for (const [nr, { handling, plats, hand, kort, fran, till }] of RORELSEPROVET.entries()) {
      const id = randomUUID();
      await sparaRorelse(tx, {
        id, handling, fran: ankaret(fran), till: ankaret(till), mal: plats === null || hand === null || kort === null ? {} : { plats, hand, kort },
        slug: `prov-granskning-${nr}`, namn: `Provrörelse ${nr}`, version: 1, filId: spar, bilderPerSekund: 30, rutor: 30, handbyte: null,
        bordsform: MATT.form, kalla: 'drawn', rattighet: 'cleared',
      });
      idn.push(id);
    }
    return idn;
  });
}

/** En mottagen version med hela provet bakat. Nummer ett skapar dealern. */
async function mottagen(s: Granskningen, val: { id?: string; version?: number; person?: string; namn?: string } = {}): Promise<string> {
  const { id = randomUUID(), version = 1, person = null, namn = 'Provdocka' } = val;
  if (version === 1) {
    await s.admin.query("INSERT INTO studio.dealers (id, kind, slug, label, person_id) VALUES ($1, 'docka', $2, $3, $4)", [id, `dealer-${id.slice(-12)}`, namn, person]);
  }
  const { rows: [rigg] } = await s.admin.query<{ id: string }>('SELECT id FROM studio.rigs LIMIT 1');
  const [kalla, dator, telefon] = [await s.registrera('dockor', person), await s.registrera('dockor', person), await s.registrera('dockor', person)];
  const bakade = await Promise.all((await (rorelserna ??= laggInRorelserna(s)))
    .map(async (rorelse) => ({ id: rorelse, version: 1, filId: await s.registrera('rorelser', person), rad: MATTEN })));
  await transaktion(s.studions, async (tx) => {
    await sparaDockversion(tx, { dealerId: id, version, riggId: rigg!.id, kalla, dator, telefon, kallhojdMm: 1750, rad: MATTEN });
    await sparaProvbakning(tx, { dealerId: id, version, rorelser: bakade });
  });
  return id;
}
/** Svaret på den senaste versionen, och dealerns läge. */
const laget = async (s: Granskningen, id: string): Promise<unknown> => (await s.admin.query(
  `SELECT v.version, v.review AS svar, v.reviewed_by AS av, d.status AS lage FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id
  WHERE d.id = $1 ORDER BY v.version DESC LIMIT 1`, [id])).rows[0];
const bockarna = async (s: Granskningen, id: string): Promise<unknown[]> => (await s.admin.query(
  'SELECT version, part AS del FROM studio.dealer_version_checks WHERE dealer_id = $1 ORDER BY checked_at, part', [id])).rows;

/** Varje konto utan rätten får samma nej, vad som än står i frågan och i adressen, och inget ändras. */
export async function provaGranskarna(s: Granskningen): Promise<void> {
  const [id, klar] = [await mottagen(s), await mottagen(s)];
  for (const del of DOCKDELAR) assert.deepEqual(await fraga(s, klar, bocken(1, del)), ja(klar, 1));
  const fall: [Vem, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await s.sparat();
  for (const [vem, nej] of fall) {
    const svaret = await granska(s, vem, id, bocken(1, 'ansikte'));
    assert.deepEqual(await s.svarade(svaret.clone()), nej, `${vem}`);
    const nejet = await s.heltSvar(svaret);
    // Dockan med alla bockar går att godkänna, så bara rätten står i vägen.
    for (const vilken of [id, klar, randomUUID(), 'inget-id']) {
      for (const kropp of [bocken(1, 'ogon'), GODKANN(1), GODKANN_INTE(1), GODKANN(9), {}]) {
        assert.deepEqual(await s.heltSvar(await granska(s, vem, vilken, kropp)), nejet, `${vem} ${JSON.stringify(kropp)}`);
      }
    }
  }
  // En trasig fråga och en okänd docka från den som har rätten. Kontot kommer ur sessionen, aldrig ur kroppen.
  for (const fel of [{}, bocken(1, 'fotter'), { ...GODKANN(1), av: s.kontoId }, { ...GODKANN(1), personfilerOppna: true }, GODKANN(2 ** 31)]) {
    assert.deepEqual(await fraga(s, klar, fel, 'utvecklare'), OGILTIGT, JSON.stringify(fel));
  }
  for (const kropp of [bocken(1, 'ansikte'), GODKANN(1), GODKANN_INTE(1)]) {
    for (const okand of [randomUUID(), 'inget-id']) assert.deepEqual(await fraga(s, okand, kropp, 'utvecklare'), SAKNAS);
  }
  assert.deepEqual(await s.sparat(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  assert.deepEqual(await fraga(s, id, bocken(1, 'ansikte'), 'utvecklare'), ja(id, 1));
  assert.deepEqual(await fraga(s, klar, GODKANN(1), 'utvecklare'), ja(klar, 1));
}

/** Dubbla tryck, två flikar och ett omförsök: en rad per bock och ett godkännande. En äldre version går inte att svara på. */
export async function provaBockarna(s: Granskningen): Promise<void> {
  const namn = 'Provdocka Dolsk Granskning';
  const id = await mottagen(s, { namn });
  const bada = (kropp: unknown): Promise<Utfall[]> => Promise.all([fraga(s, id, kropp), fraga(s, id, kropp, 'utvecklare')]);
  const tva = [ja(id, 1), ja(id, 1)];

  assert.deepEqual(await bada(bocken(1, 'ansikte')), tva);
  assert.deepEqual(await bockarna(s, id), [{ version: 1, del: 'ansikte' }]);
  assert.deepEqual(await fraga(s, id, bocken(1, 'ogon')), ja(id, 1));
  const tvaBockar = await s.sparat();
  assert.deepEqual(await fraga(s, id, bocken(1, 'ogon')), ja(id, 1), 'ett omförsök');
  assert.deepEqual(await fraga(s, id, GODKANN(1)), INAKTUELL, 'två bockar räcker inte');
  assert.deepEqual(await s.sparat(), tvaBockar);

  assert.deepEqual(await fraga(s, id, bocken(1, 'hander')), ja(id, 1));
  assert.deepEqual(await s.journalen(id, 'dealer'), [], 'en bock står inte i journalen');
  assert.deepEqual(await bada(GODKANN(1)), tva);
  const godkand = (await laget(s, id)) as { av: string };
  assert.deepEqual(godkand, { version: 1, svar: 'approved', av: godkand.av, lage: 'ready' });
  // En rad, med den som hann först.
  assert.deepEqual(await s.journalen(id, 'dealer'), [{ action: 'dealer.approved', bolag: null, vem: godkand.av, detalj: { version: 1 } }]);
  const klart = await s.sparat();
  assert.deepEqual(await bada(GODKANN(1)), tva);
  assert.deepEqual(await fraga(s, id, GODKANN_INTE(1)), INAKTUELL, 'en godkänd');
  assert.deepEqual(await s.sparat(), klart);

  // En ny version kom i en annan flik. Den här fliken visar den äldre.
  await mottagen(s, { id, version: 2 });
  const nyVersion = await s.sparat();
  for (const kropp of [bocken(1, 'ansikte'), GODKANN(1), GODKANN_INTE(1)]) assert.deepEqual(await fraga(s, id, kropp), INAKTUELL, JSON.stringify(kropp));
  assert.deepEqual(await fraga(s, id, GODKANN(2)), INAKTUELL, 'bockarna gäller den äldre');
  assert.deepEqual(await s.sparat(), nyVersion);
  assert.deepEqual(await bada(GODKANN_INTE(2)), [ja(id, 2), ja(id, 2)]);
  const nekad = (await laget(s, id)) as { av: string };
  assert.deepEqual(nekad, { version: 2, svar: 'rejected', av: nekad.av, lage: 'ready' }, 'den äldre godkända gäller');
  assert.equal((await s.journalen(id, 'dealer')).length, 1);
  assert.deepEqual((await s.admin.query('SELECT FROM identity.journal t WHERE t::text LIKE $1', [`%${namn}%`])).rows, []);
}

/** En docka av en person: grinden och personens ja prövas vid varje bock och vid godkännandet. Ett nej öppnar inget och går alltid. */
export async function provaGranskningensGrind(s: Granskningen): Promise<void> {
  const person = await s.nyPerson();
  const id = await mottagen(s, { person: person.id });
  await s.medOppenGrind(async () => {
    for (const del of DOCKDELAR) assert.deepEqual(await fraga(s, id, bocken(1, del)), ja(id, 1));
  });
  const oppnar = [bocken(1, 'ansikte'), GODKANN(1)];
  const stangd = await s.sparat();
  for (const kropp of oppnar) assert.deepEqual(await fraga(s, id, kropp), NEKAD, 'stängd grind');
  assert.deepEqual(await s.sparat(), stangd);
  await s.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [person.id]);
  const utanJa = await s.sparat();
  await s.medOppenGrind(async () => {
    for (const kropp of oppnar) assert.deepEqual(await fraga(s, id, kropp), [409, 'samtycke_saknas']);
  });
  assert.deepEqual(await s.sparat(), utanJa);
  assert.deepEqual([await laget(s, id), await s.journalen(id, 'dealer')], [{ version: 1, svar: 'pending', av: null, lage: 'draft' }, []]);
  assert.deepEqual(await fraga(s, id, GODKANN_INTE(1)), ja(id, 1));
  assert.deepEqual(await laget(s, id), { version: 1, svar: 'rejected', av: s.kontoId, lage: 'draft' });
}
