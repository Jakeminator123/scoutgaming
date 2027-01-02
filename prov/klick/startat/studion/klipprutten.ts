// Studions rutt som köar klippen ur en tagning, och det som tagningens sida läser om dem, till uppladdningen.test.ts: samma databas och
// inloggningar. Inga egna prov. Personerna, dealrarna och filmerna är påhittade, och leden heter inget som står i rörelselistan. Vad
// jobbet räknar ut prövas i dealerworkern.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import type { Rutt } from '@scout/grund-konton';
import { kapgeneration, KAPSATT } from '@scout/innehall-filmklipp/generation';
import { type Kaplage, tillTal } from '@scout/innehall-filmklipp/kapskal';
import { sparaSnitt, sparaTagning } from '@scout/innehall-filmklipp/lagring';
import type { Snitt, Snittled, Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import type { Studion } from './mottagningen.ts';

/** Det som uppladdningen.test.ts har öppet. `kapningen` är det som sidan läser för en tagning, utan något om ett jobb i adressen. */
export type Klippstudion = Omit<Studion, 'rutter'> & {
  rutter: Record<'KLIPPEN' | 'BORT', Rutt>;
  arbetarens: Databaspool;
  nyFilmdealer(person?: string | null): Promise<string>;
  kapningen(dealer: string, tagning: string): Promise<unknown>;
};
type Vem = Parameters<Studion['anropa']>[4];
type Utfall = [number, unknown];
type Tagning = { readonly id: string; readonly dealer: string; readonly film: string };

const NEKAD: Utfall = [403, 'nekad'];
const INAKTUELL: Utfall = [409, 'inaktuell'];
const KLART: Utfall = [200, { klart: true }];

const GAR: Tagningsuppgift = {
  metod: 'docka-filmad', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor: 90, bilderPerSekund: 30, bild: { bredd: 320, hojd: 180 },
  kort: 'syns-inte', gront: { form: 1, kolumner: 1, rader: 1, farger: [0, 177, 64] },
};
const ankaret = { namn: 'PROV', version: 'v1' };
const ledet = (forsta: number, sista: number): Snittled => ({
  handling: 'peka', plats: 3, hand: null, kort: null, riktning: null, forsta, sista, fran: ankaret, till: ankaret,
  rorelse: { avtryck: 'cd'.repeat(32), forsta: 0, sista: 40 }, knutar: [{ filmruta: forsta, rorelseruta: 0 }, { filmruta: sista, rorelseruta: 40 }],
});
/** Tre led, så att ett kan sakna klipp medan de andra har sina. */
const snittet = (skarv = 30): Snitt => ({ form: 1, led: [ledet(0, skarv), ledet(skarv, 60), ledet(60, 89)] });

const sparaVersion = (s: Klippstudion, { id }: Tagning, version: number, skarv?: number): Promise<unknown> =>
  transaktion(s.arbetarens, (tx) => sparaSnitt(tx, { tagningId: id, version, snitt: snittet(skarv), av: s.kontoId }));
/** En läst tagning, delad om inget annat sägs. */
async function nyTagning(s: Klippstudion, { person = null, dealer, uppgift = {}, delad = true }: {
  person?: string | null; dealer?: string; uppgift?: Partial<Tagningsuppgift>; delad?: boolean;
} = {}): Promise<Tagning> {
  const [hos, film] = [dealer ?? await s.nyFilmdealer(person), await s.registrera('filmklipp', person)];
  const { id } = await transaktion(s.arbetarens, (tx) =>
    sparaTagning(tx, { dealerId: hos, bestallningId: null, original: film, bearbetad: null, uppgift: { ...GAR, ...uppgift }, av: s.kontoId }));
  const tagning = { id, dealer: hos, film };
  if (delad) await sparaVersion(s, tagning, 1);
  return tagning;
}

const gor = (s: Klippstudion, vem: Vem, id: string, kropp: unknown): Promise<Response> => s.anropa(s.rutter.KLIPPEN, 'POST', `tagningar/${id}/klipp`, { id }, vem, kropp);
const trycket = async (s: Klippstudion, { id, dealer }: Tagning, sedd = 1, vem: Vem = 'scout'): Promise<Utfall> => s.svarade(await gor(s, vem, id, { dealer, sedd }));
/** Jobbets id, ur ett svar som inte bär något annat. */
async function jobbet(s: Klippstudion, tagning: Tagning, sedd = 1): Promise<string> {
  const [status, kropp] = await trycket(s, tagning, sedd);
  assert.equal(status, 200, JSON.stringify(kropp));
  const { jobb } = kropp as { jobb: string };
  assert.deepEqual(kropp, { jobb });
  return jobb;
}
const jobben = async (s: Klippstudion, { id }: Tagning): Promise<unknown[]> => (await s.admin.query(
  "SELECT id, kind AS typ, target_key AS mal, payload, person_id AS person, created_by AS av FROM studio.jobs WHERE target_key LIKE $1 ORDER BY created_at, id", [`%/tagning/${id}`])).rows;
const raden = (jobb: string, { id, dealer }: Tagning, andrat: object = {}) =>
  ({ id: jobb, typ: 'kapa-tagning', mal: `dealer/${dealer}/tagning/${id}`, payload: { dealer, tagning: id, version: 1 }, person: null, av: undefined, ...andrat });
/** Som dealerworkern när jobbet slutar. */
const avsluta = (s: Klippstudion, id: string, lage: 'succeeded' | 'failed', tal: Record<string, number> = {}): Promise<unknown> => s.admin.query(
  `UPDATE studio.jobs SET status = $2, last_error = $3, progress = $4, finished_at = now() WHERE id = $1`,
  [id, lage, lage === 'failed' ? 'tidsgrans' : null, { steg: 'klipper', tal }]);
/** Jobbets sista framsteg. Utan `satt` är det räknat med dagens räknesätt. */
const talen = (klara: number, alla: number, skal: Kaplage['skal'] = {}, satt = KAPSATT): Record<string, number> => tillTal({ satt, klara, alla, skal });
/** Ett klipp som jobbet har sparat, utan film i lagret. */
async function sparaKlipp(s: Klippstudion, { id, dealer, film }: Tagning, led: number, { version = 1, generation = kapgeneration(id) } = {}): Promise<void> {
  await s.admin.query(
    `INSERT INTO studio.film_clips (id, dealer_id, action, seat, start_anchor, start_anchor_version, end_anchor, end_anchor_version, original_asset_id,
       first_frame, last_frame, method, frames, fps, camera, table_shape, crop, transparency, generation, film_asset_id, take_id, cut_version, cut_position)
     VALUES ($1, $2, 'peka', 3, 'PROV', 'v1', 'PROV', 'v1', $3, 0, 30, 'docka-filmad', 31, 30, 'kamera-1', 'halvcirkel', '{}', 'mask', $4, $5, $6, $7, $8)`,
    [randomUUID(), dealer, film, generation, await s.registrera('filmklipp', null, 'public'), id, version, led]);
}
const INGET = { hinder: null, jobb: null, klart: false, rader: [] };
type Kapningen = { jobb: { id: string; lage: string } | null; klart: boolean; rader: unknown };
const pasidan = async (s: Klippstudion, { id, dealer }: Tagning): Promise<[jobb: string | undefined, lage: string | undefined, klart: boolean, rader: unknown]> => {
  const { jobb, klart, rader } = (await s.kapningen(dealer, id)) as Kapningen;
  return [jobb?.id, jobb?.lage, klart, rader];
};

/** Varje konto utan rätten får samma nej, för en känd och en okänd tagning, och inget ändras. */
export async function provaKlippkontona(s: Klippstudion): Promise<void> {
  const tagning = await nyTagning(s);
  const { id, dealer } = tagning;
  const fore = await s.sparat();
  for (const [vem, nej] of [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ] as [Vem, Utfall][]) {
    const svaret = await gor(s, vem, id, { dealer, sedd: 1 });
    assert.deepEqual(await s.svarade(svaret.clone()), nej, `${vem}`);
    const hela = await s.heltSvar(svaret);
    for (const [annat, kropp] of [[randomUUID(), { dealer, sedd: 1 }], ['x', { dealer, sedd: 1 }], [id, { dealer: randomUUID(), sedd: 1 }], [id, {}]] as const) {
      assert.deepEqual(await s.heltSvar(await gor(s, vem, annat, kropp)), hela, `${vem}`);
    }
  }
  assert.deepEqual(await s.sparat(), fore);
  // Samma fråga från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  const [status, kropp] = await trycket(s, tagning, 1, 'utvecklare');
  assert.equal(status, 200);
  const { rows: [konto] } = await s.admin.query<{ id: string }>("SELECT account_id AS id FROM identity.account_logins WHERE name_key = 'utvecklare-prov'");
  assert.deepEqual(await jobben(s, tagning), [raden((kropp as { jobb: string }).jobb, tagning, { av: konto!.id })], 'jobbet bär kontot');
}

/** En tagning som inte finns för dealern ger alltid samma svar, och en som inte går att göra klipp av köar inget. */
export async function provaKlipptagningen(s: Klippstudion): Promise<void> {
  const [egen, grannens, bort, urBruk] = [await nyTagning(s), await nyTagning(s), await nyTagning(s), await nyTagning(s)];
  assert.equal((await s.anropa(s.rutter.BORT, 'POST', `tagningar/${bort.id}/radera`, { id: bort.id }, 'scout', { dealer: bort.dealer })).status, 200);
  await s.admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [urBruk.dealer]);
  const hindren = {
    'inte-gron': await nyTagning(s, { uppgift: { gront: null } }), 'fel-form': await nyTagning(s, { uppgift: { bild: { bredd: 320, hojd: 240 } } }),
    'kort-syns': await nyTagning(s, { uppgift: { kort: 'syns' } }), 'inget-snitt': await nyTagning(s, { delad: false }),
  };
  const fore = await s.sparat();
  const okant = await s.heltSvar(await gor(s, 'scout', randomUUID(), { dealer: egen.dealer, sedd: 1 }));
  assert.equal(okant.status, 404);
  for (const [vad, id, dealer] of [
    ['en borttagen', bort.id, bort.dealer], ['en annan dealers', grannens.id, egen.dealer], ['min hos grannen', egen.id, grannens.dealer], ['en okänd dealer', egen.id, randomUUID()],
    ['en dealer ur bruk', urBruk.id, urBruk.dealer], ['fel form', 'x', egen.dealer],
  ] as const) assert.deepEqual(await s.heltSvar(await gor(s, 'scout', id, { dealer, sedd: 1 })), okant, vad);

  for (const [hinder, tagning] of Object.entries(hindren)) {
    assert.deepEqual(await trycket(s, tagning), [422, 'ogiltig_data'], hinder);
    assert.deepEqual(await s.kapningen(tagning.dealer, tagning.id), { ...INGET, hinder }, hinder);
  }
  for (const fel of [{}, { dealer: egen.dealer }, { dealer: egen.dealer, sedd: 0 }, { dealer: egen.dealer, sedd: 1, led: [1] }]) {
    assert.deepEqual(await s.svarade(await gor(s, 'scout', egen.id, fel)), [422, 'ogiltigt'], JSON.stringify(fel));
  }
  for (const sedd of [2, 7]) assert.deepEqual(await trycket(s, egen, sedd), INAKTUELL, `version ${sedd}`);
  assert.deepEqual(await s.sparat(), fore);

  // Strecken sparas i en annan flik medan klippen görs ur de gamla.
  const forsta = await jobbet(s, egen);
  await sparaVersion(s, egen, 2, 35);
  const innan = await s.sparat();
  assert.deepEqual([await trycket(s, egen, 1), await trycket(s, egen, 2)], [INAKTUELL, [409, 'pagar_redan']]);
  assert.deepEqual(await s.sparat(), innan);
  assert.deepEqual(await pasidan(s, egen), [forsta, 'queued', false, []], 'arbetet ur de gamla strecken syns så länge det pågår');
  await sparaKlipp(s, egen, 1);
  await avsluta(s, forsta, 'succeeded', talen(1, 1));
  assert.deepEqual(await s.kapningen(egen.dealer, egen.id), INGET, 'klipp ur gamla streck är inte den här versionens');
  const nasta = await jobbet(s, egen, 2);
  assert.deepEqual((await jobben(s, egen)).at(-1), raden(nasta, egen, { payload: { dealer: egen.dealer, tagning: egen.id, version: 2 }, av: s.kontoId }));
}

/** Dubbla tryck ger ett jobb. Ett till görs bara när det finns något kvar att göra. */
export async function provaKlipptrycken(s: Klippstudion): Promise<void> {
  const tagning = await nyTagning(s);
  assert.deepEqual(await s.kapningen(tagning.dealer, tagning.id), INGET);
  const [forsta, andra] = await Promise.all([jobbet(s, tagning), jobbet(s, tagning)]);
  assert.equal(andra, forsta);
  const ettTryck = await s.sparat();
  assert.deepEqual(await trycket(s, tagning, 1, 'utvecklare'), [200, { jobb: forsta }], 'en annan flik och ett annat konto får samma jobb');
  assert.deepEqual(await s.sparat(), ettTryck);
  assert.deepEqual(await jobben(s, tagning), [raden(forsta, tagning, { av: s.kontoId })]);
  // Adressen säger inget om jobbet, så det står kvar efter en omladdning.
  assert.deepEqual(await pasidan(s, tagning), [forsta, 'queued', false, []]);

  const rad = (led: number, granskning: string | null, skal: string | null = null) => ({ led, granskning, skal });
  // Misslyckades det är inget klart, hur många klipp det än hann med.
  await sparaKlipp(s, tagning, 1);
  await avsluta(s, forsta, 'failed', talen(1, 3));
  assert.deepEqual(await pasidan(s, tagning), [forsta, 'failed', false, [rad(1, 'ny')]]);

  // Ett spår kan komma senare, så det som saknar sitt går att göra igen.
  const medHal = await jobbet(s, tagning);
  assert.notEqual(medHal, forsta);
  await sparaKlipp(s, tagning, 2);
  await avsluta(s, medHal, 'succeeded', talen(2, 3, { 3: 'utan-spar' }));
  assert.deepEqual(await pasidan(s, tagning), [medHal, 'succeeded', false, [rad(1, 'ny'), rad(2, 'ny'), rad(3, null, 'utan-spar')]]);

  // Jobbet räknade tre klipp, men ett hör till ett äldre räknesätt.
  const sist = await jobbet(s, tagning);
  await sparaKlipp(s, tagning, 3, { generation: 'kapad-0-prov' });
  await avsluta(s, sist, 'succeeded', talen(3, 3));
  assert.deepEqual(await pasidan(s, tagning), [sist, 'succeeded', false, [rad(1, 'ny'), rad(2, 'ny')]]);
  const igen = await jobbet(s, tagning);
  assert.notEqual(igen, sist);

  await sparaKlipp(s, tagning, 3);
  await avsluta(s, igen, 'succeeded', talen(3, 3));
  await s.admin.query("UPDATE studio.film_clips SET review = 'rejected', reviewed_by = $2, reviewed_at = now() WHERE take_id = $1 AND cut_position = 2", [tagning.id, s.kontoId]);
  const klart = await s.sparat();
  for (const vem of ['scout', 'utvecklare'] as const) assert.deepEqual(await trycket(s, tagning, 1, vem), KLART, 'ett tryck efter klart gör inget nytt');
  assert.deepEqual(await s.sparat(), klart);
  assert.deepEqual(await pasidan(s, tagning), [igen, 'succeeded', true, [rad(1, 'ny'), rad(2, 'underkand'), rad(3, 'ny')]]);

  // Ett led som aldrig går är inget att vänta på.
  const annan = await nyTagning(s);
  const ingetGick = { 1: 'utan-handling', 2: 'hal', 3: 'nekat' } as const;
  const forst = await jobbet(s, annan);
  await avsluta(s, forst, 'succeeded', talen(0, 3, ingetGick));
  assert.deepEqual(await pasidan(s, annan), [forst, 'succeeded', true, [rad(1, null, 'utan-handling'), rad(2, null, 'hal'), rad(3, null, 'nekat')]]);
  assert.deepEqual(await trycket(s, annan), KLART);
  // Med ett annat räknesätt kan samma delar gå, så varken klart eller de gamla skälen gäller.
  await avsluta(s, forst, 'succeeded', talen(0, 3, ingetGick, KAPSATT - 1));
  assert.deepEqual(await pasidan(s, annan), [undefined, undefined, false, []]);

  // Ett klipp vars fil saknas är inte gjort, fast raden finns. Hann någon annan före ligger hennes klipp där.
  const utanFil = await jobbet(s, annan);
  assert.notEqual(utanFil, forst);
  for (const led of [1, 2, 3]) await sparaKlipp(s, annan, led);
  await avsluta(s, utanFil, 'succeeded', talen(2, 3, { 2: 'saknar-fil' }));
  assert.deepEqual(await pasidan(s, annan), [utanFil, 'succeeded', false, [rad(1, 'ny'), rad(2, 'ny', 'saknar-fil'), rad(3, 'ny')]]);
  await avsluta(s, await jobbet(s, annan), 'succeeded', talen(2, 3, { 2: 'annan-fil' }));
  assert.deepEqual(await trycket(s, annan), KLART);
}

/** En tagning av en person kräver grinden och hennes ja, och jobbet bär henne. Namnet står aldrig i ett svar eller ett jobb. */
export async function provaKlippersonen(s: Klippstudion): Promise<void> {
  const person = await s.nyPerson();
  await s.admin.query('UPDATE studio.persons SET label = $2 WHERE id = $1', [person.id, 'Provperson Dolsk klipp']);
  const tagning = await nyTagning(s, { person: person.id });
  const fore = await s.sparat();
  for (const id of [tagning.id, randomUUID()]) assert.deepEqual(await trycket(s, { ...tagning, id }), NEKAD, 'stängd grind säger inte om tagningen finns');
  assert.deepEqual(await s.sparat(), fore);
  await s.medOppenGrind(async () => {
    const svaret = await gor(s, 'scout', tagning.id, { dealer: tagning.dealer, sedd: 1 });
    const [status, kropp] = await s.svarade(svaret.clone());
    assert.equal(status, 200);
    const { jobb } = kropp as { jobb: string };
    assert.deepEqual(await jobben(s, tagning), [raden(jobb, tagning, { person: person.id, av: s.kontoId })]);
    assert.doesNotMatch(JSON.stringify(await s.heltSvar(svaret)), /Dolsk/);
    await s.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [person.id]);
    const innan = await s.sparat();
    assert.deepEqual(await trycket(s, tagning), [409, 'samtycke_saknas']);
    assert.deepEqual(await s.sparat(), innan);
  });
  assert.deepEqual((await s.admin.query("SELECT FROM studio.jobs t WHERE t::text LIKE '%Dolsk%'")).rows, []);
}
