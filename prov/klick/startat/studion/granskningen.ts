// Studions rutt för bockarna, Godkänn dealern och Godkänn inte, till uppladdningen.test.ts: samma databas och inloggningar. Inga
// egna prov. Dockorna, rörelserna och personen är påhittade: raderna finns, men ingen fil. Provlistan läggs in här, så proven i
// gor-klara.ts som vill ha en tom lista går före. Lagringens egna regler prövas i tjanster/dealerworker/jobb/granskningen.test.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { transaktion } from '@scout/grund-databas';
import type { Rutt } from '@scout/grund-konton';
import { MATT } from '@scout/innehall-bord/matt';
import { DOCKDELAR, RORELSEPROVET } from '@scout/innehall-dockor/format';
import { laggTillBakad, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { sparaRorelse } from '@scout/innehall-rorelser/lagring';
import type { Studion } from './mottagningen.ts';
import { laggInProvlistan } from './provlistan.ts';

type Vem = Parameters<Studion['anropa']>[4];
type Utfall = [number, unknown];
/** Det som mottagningen har öppet, och rutten som prövas. */
export type Granskningen = Studion & { granska: Rutt };

const NEKAD: Utfall = [403, 'nekad'];
const SAKNAS: Utfall = [404, 'saknas'];
const INAKTUELL: Utfall = [409, 'inaktuell'];
const OGILTIGT: Utfall = [422, 'ogiltigt'];
const MATTEN = { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };
/** Filerna som provet spelar för dockans senaste version, i spelordning. En docka som inte finns här får påhittade. */
const filerna = new Map<string, readonly string[]>();
const PAHITTADE = RORELSEPROVET.map(() => randomUUID());
const bocken = (id: string, del: string, version = 1) => ({ version, gor: 'bocka', del, filer: filerna.get(id) ?? PAHITTADE });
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

/** En mottagen version med hela provet bakat. Nummer ett skapar dealern. tung är falskt när den tunga filen saknas. */
async function mottagen(s: Granskningen, val: { id?: string; version?: number; person?: string; namn?: string; tung?: boolean } = {}): Promise<string> {
  const { id = randomUUID(), version = 1, person = null, namn = 'Provdocka', tung = true } = val;
  if (version === 1) {
    await s.admin.query("INSERT INTO studio.dealers (id, kind, slug, label, person_id) VALUES ($1, 'docka', $2, $3, $4)", [id, `dealer-${id.slice(-12)}`, namn, person]);
  }
  const { rows: [rigg] } = await s.admin.query<{ id: string }>('SELECT id FROM studio.rigs LIMIT 1');
  const [kalla, dator, telefon] = [await s.registrera('dockor', person), await s.registrera('dockor', person), await s.registrera('dockor', person)];
  const bakade = await Promise.all((await (rorelserna ??= laggInRorelserna(s)))
    .map(async (rorelse) => ({ id: rorelse, version: 1, filId: await s.registrera('rorelser', person), rad: MATTEN })));
  await transaktion(s.studions, async (tx) => {
    await sparaDockversion(tx, { dealerId: id, version, riggId: rigg!.id, kalla: tung ? kalla : null, dator, telefon, kallhojdMm: 1750, rad: MATTEN });
    await laggTillBakad(tx, { dealerId: id, version, rorelser: bakade });
  });
  filerna.set(id, bakade.map(({ filId }) => filId));
  return id;
}
/** Svaret på den senaste versionen, och dealerns läge. */
const laget = async (s: Granskningen, id: string): Promise<unknown> => (await s.admin.query(
  `SELECT v.version, v.review AS svar, v.reviewed_by AS av, d.status AS lage FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id
  WHERE d.id = $1 ORDER BY v.version DESC LIMIT 1`, [id])).rows[0];
/** Delen utan avtrycket av provets filer, som står efter den i databasen. */
const bockarna = async (s: Granskningen, id: string): Promise<unknown[]> => (await s.admin.query(
  "SELECT version, split_part(part, '-', 1) AS del FROM studio.dealer_version_checks WHERE dealer_id = $1 ORDER BY checked_at, part", [id])).rows;
/** Jobben som gör dockans rörelser klara, och hur raden ser ut när ett godkännande köade det. */
const jobben = async (s: Granskningen, id: string): Promise<unknown[]> => (await s.admin.query(
  'SELECT kind, target_key AS mal, payload, person_id AS person, created_by AS vem, status FROM studio.jobs WHERE starts_with(target_key, $1) ORDER BY created_at, id', [`dealer/${id}/`])).rows;
const jobbet = (id: string, vem: string, andrat: object = {}) =>
  ({ kind: 'baka-rorelser', mal: `dealer/${id}/version/1`, payload: { dealer: id, version: 1, rorelser: [] }, person: null, vem, status: 'queued', ...andrat });

/** Varje konto utan rätten får samma nej, vad som än står i frågan och i adressen, och inget ändras. */
export async function provaGranskarna(s: Granskningen): Promise<void> {
  await laggInProvlistan(s.studions);
  const [id, klar] = [await mottagen(s), await mottagen(s)];
  for (const del of DOCKDELAR) assert.deepEqual(await fraga(s, klar, bocken(klar, del)), ja(klar, 1));
  const fall: [Vem, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await s.sparat();
  for (const [vem, nej] of fall) {
    const svaret = await granska(s, vem, id, bocken(id, 'ansikte'));
    assert.deepEqual(await s.svarade(svaret.clone()), nej, `${vem}`);
    const nejet = await s.heltSvar(svaret);
    // Dockan med alla bockar går att godkänna, så bara rätten står i vägen.
    for (const vilken of [id, klar, randomUUID(), 'inget-id']) {
      for (const kropp of [bocken(vilken, 'ogon'), GODKANN(1), GODKANN_INTE(1), GODKANN(9), {}]) {
        assert.deepEqual(await s.heltSvar(await granska(s, vem, vilken, kropp)), nejet, `${vem} ${JSON.stringify(kropp)}`);
      }
    }
  }
  // En trasig fråga och en okänd docka från den som har rätten. Kontot kommer ur sessionen, aldrig ur kroppen.
  for (const fel of [{}, bocken(klar, 'fotter'), { ...bocken(klar, 'ogon'), filer: [] }, { ...GODKANN(1), av: s.kontoId }, { ...GODKANN(1), personfilerOppna: true }, GODKANN(2 ** 31)]) {
    assert.deepEqual(await fraga(s, klar, fel, 'utvecklare'), OGILTIGT, JSON.stringify(fel));
  }
  for (const kropp of [bocken(klar, 'ansikte'), GODKANN(1), GODKANN_INTE(1)]) {
    for (const okand of [randomUUID(), 'inget-id']) assert.deepEqual(await fraga(s, okand, kropp, 'utvecklare'), SAKNAS);
  }
  assert.deepEqual(await s.sparat(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  assert.deepEqual(await fraga(s, id, bocken(id, 'ansikte'), 'utvecklare'), ja(id, 1));
  assert.deepEqual(await fraga(s, klar, GODKANN(1), 'utvecklare'), ja(klar, 1));
  const { rows: [konto] } = await s.admin.query<{ id: string }>("SELECT account_id AS id FROM identity.account_logins WHERE name_key = 'utvecklare-prov'");
  assert.deepEqual([await jobben(s, klar), await jobben(s, id)], [[jobbet(klar, konto!.id)], []], 'bara godkännandet köar jobbet, och det bär kontot');
}

/** Dubbla tryck, två flikar och ett omförsök: en rad per bock, ett godkännande och ett jobb. En äldre version går inte att svara på. */
export async function provaBockarna(s: Granskningen): Promise<void> {
  await laggInProvlistan(s.studions);
  const namn = 'Provdocka Dolsk Granskning';
  const id = await mottagen(s, { namn });
  const bada = (kropp: unknown): Promise<Utfall[]> => Promise.all([fraga(s, id, kropp), fraga(s, id, kropp, 'utvecklare')]);
  const tva = [ja(id, 1), ja(id, 1)];

  assert.deepEqual(await bada(bocken(id, 'ansikte')), tva);
  assert.deepEqual(await bockarna(s, id), [{ version: 1, del: 'ansikte' }]);
  assert.deepEqual(await fraga(s, id, bocken(id, 'ogon')), ja(id, 1));
  const tvaBockar = await s.sparat();
  assert.deepEqual(await fraga(s, id, bocken(id, 'ogon')), ja(id, 1), 'ett omförsök');
  assert.deepEqual(await fraga(s, id, GODKANN(1)), INAKTUELL, 'två bockar räcker inte');
  assert.deepEqual(await s.sparat(), tvaBockar);

  assert.deepEqual(await fraga(s, id, bocken(id, 'hander')), ja(id, 1));
  assert.deepEqual(await s.journalen(id, 'dealer'), [], 'en bock står inte i journalen');
  assert.deepEqual(await bada(GODKANN(1)), tva);
  const godkand = (await laget(s, id)) as { av: string };
  assert.deepEqual(godkand, { version: 1, svar: 'approved', av: godkand.av, lage: 'ready' });
  // En rad, med den som hann först.
  assert.deepEqual(await s.journalen(id, 'dealer'), [{ action: 'dealer.approved', bolag: null, vem: godkand.av, detalj: { version: 1 } }]);
  assert.deepEqual(await jobben(s, id), [jobbet(id, godkand.av)]);
  // Jobbet slutar. Ett omförsök av godkännandet köar inte ett till.
  await s.admin.query("UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE target_key = $1", [`dealer/${id}/version/1`]);
  const klart = await s.sparat();
  assert.deepEqual(await bada(GODKANN(1)), tva);
  assert.deepEqual(await fraga(s, id, GODKANN_INTE(1)), INAKTUELL, 'en godkänd');
  assert.deepEqual(await s.sparat(), klart);

  // En ny version kom i en annan flik. Den här fliken visar den äldre.
  const gammal = bocken(id, 'ansikte');
  await mottagen(s, { id, version: 2 });
  const nyVersion = await s.sparat();
  for (const kropp of [gammal, GODKANN(1), GODKANN_INTE(1)]) assert.deepEqual(await fraga(s, id, kropp), INAKTUELL, JSON.stringify(kropp));
  assert.deepEqual(await fraga(s, id, GODKANN(2)), INAKTUELL, 'bockarna gäller den äldre');
  assert.deepEqual(await s.sparat(), nyVersion);
  assert.deepEqual(await bada(GODKANN_INTE(2)), [ja(id, 2), ja(id, 2)]);
  const nekad = (await laget(s, id)) as { av: string };
  assert.deepEqual(nekad, { version: 2, svar: 'rejected', av: nekad.av, lage: 'ready' }, 'den äldre godkända gäller');
  assert.equal((await s.journalen(id, 'dealer')).length, 1);
  assert.deepEqual(await jobben(s, id), [jobbet(id, godkand.av, { status: 'succeeded' })], 'Godkänn inte köar inget');

  // Utan den tunga filen går rörelserna inte att göra. Det fäller inte godkännandet.
  const utanTung = await mottagen(s, { tung: false });
  for (const kropp of [...DOCKDELAR.map((del) => bocken(utanTung, del)), GODKANN(1)]) assert.deepEqual(await fraga(s, utanTung, kropp), ja(utanTung, 1));
  assert.deepEqual([await laget(s, utanTung), await jobben(s, utanTung)], [{ version: 1, svar: 'approved', av: s.kontoId, lage: 'ready' }, []]);
  assert.deepEqual((await s.admin.query('SELECT FROM identity.journal t WHERE t::text LIKE $1', [`%${namn}%`])).rows, []);
}

/** Görs en rörelse i provet om sparas ingen bock för den gamla, och bockarna som fanns räcker inte. Filerna ska stå i spelordning. */
export async function provaBockensFiler(s: Granskningen): Promise<void> {
  const [id, annan] = [await mottagen(s), await mottagen(s)];
  const sedda = filerna.get(id)!;
  for (const del of ['ansikte', 'ogon']) assert.deepEqual(await fraga(s, id, bocken(id, del)), ja(id, 1));
  const hander = (filer: readonly string[]) => ({ ...bocken(id, 'hander'), filer });
  const fore = await s.sparat();
  for (const fel of [filerna.get(annan)!, sedda.toReversed(), [...sedda.slice(0, -1), randomUUID()]]) assert.deepEqual(await fraga(s, id, hander(fel)), INAKTUELL);
  // En bock som redan finns är heller inget ja till andra filer.
  assert.deepEqual(await fraga(s, id, { ...bocken(id, 'ogon'), filer: PAHITTADE }), INAKTUELL);
  assert.deepEqual(await s.sparat(), fore);

  // Fliken visar provet som det var innan den sista rörelsen gjordes om.
  const ny = { id: (await rorelserna!).at(-1)!, version: 1, filId: await s.registrera('rorelser', null), rad: MATTEN };
  await transaktion(s.studions, (tx) => laggTillBakad(tx, { dealerId: id, version: 1, rorelser: [ny] }));
  filerna.set(id, [...sedda.slice(0, -1), ny.filId]);
  const omgjord = await s.sparat();
  for (const del of DOCKDELAR) assert.deepEqual(await fraga(s, id, { ...bocken(id, del), filer: sedda }), INAKTUELL, `${del} för den gamla`);
  assert.deepEqual(await s.sparat(), omgjord);
  assert.deepEqual(await fraga(s, id, bocken(id, 'hander')), ja(id, 1));
  assert.deepEqual(await fraga(s, id, GODKANN(1)), INAKTUELL, 'de två första bockarna gäller den gamla rörelsen');
  for (const kropp of [bocken(id, 'ansikte'), bocken(id, 'ogon'), GODKANN(1)]) assert.deepEqual(await fraga(s, id, kropp), ja(id, 1));
}

/** En docka av en person: grinden och personens ja prövas vid varje bock och vid godkännandet. Ett nej öppnar inget och går alltid. */
export async function provaGranskningensGrind(s: Granskningen): Promise<void> {
  await laggInProvlistan(s.studions);
  const person = await s.nyPerson();
  const [id, med] = [await mottagen(s, { person: person.id }), await mottagen(s, { person: person.id })];
  await s.medOppenGrind(async () => {
    for (const dealer of [id, med]) for (const del of DOCKDELAR) assert.deepEqual(await fraga(s, dealer, bocken(dealer, del)), ja(dealer, 1));
    assert.deepEqual(await fraga(s, med, GODKANN(1)), ja(med, 1));
  });
  assert.deepEqual(await jobben(s, med), [jobbet(med, s.kontoId, { person: person.id })], 'jobbet bär personen');
  const oppnar = [bocken(id, 'ansikte'), GODKANN(1)];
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
  assert.deepEqual([await laget(s, id), await jobben(s, id)], [{ version: 1, svar: 'rejected', av: s.kontoId, lage: 'draft' }, []]);
}
