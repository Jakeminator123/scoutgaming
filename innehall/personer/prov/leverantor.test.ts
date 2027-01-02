// Personens ja till en leverantör, från köpet till anropet, i en riktig PostgreSQL. Leverantören är påhittad och räknar bara.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Rad, Tx } from '@scout/grund-databas';
import { kvarAttRadera, markeraRaderad } from '@scout/grund-filer';
import { bestall, hamta, type Hamtat, klart, koa, type Leverantorssvar, type Personbevis, skickaKop } from '@scout/grund-jobb';
import { RADERAD_DEALER } from '../kontroll.ts';
import { dealerbevis, draTillbaka, knytPerson, korRadering, raderingsfoljd, type SkrivDealerperson } from '../lagring.ts';
import {
  A, B, efter, felkod, gor, iKo, KONTO, laggIn, ledigt, medan, medDealrar, NU, nyDealer, nyttId, type Person, personFel, radera, sagJa, vantar, type Varld,
} from './hjalp.ts';

const FRI = { dealer: nyttId(325), docka: nyttId(335), dator: nyttId(345) };
const JA_LEVERANTOR = { samtycke: 'leverantor' } as const;

/** Personerna, deras dealrar och taket hos leverantören, som ryms med god marginal. */
async function medTak(t: TestContext): Promise<Varld> {
  const v = await medDealrar(t);
  await laggIn(v.admin, 'studio.purchase_limits', { provider: 'leverantor-1', per_purchase: 30, per_day: 1_000, approver_id: KONTO });
  return v;
}

const bevisFor = (tx: Tx, dealerId: string, andamal: 'bygga' | 'leverantor' = 'leverantor'): Promise<Personbevis | null> =>
  dealerbevis(tx, { dealerId, andamal, nu: NU });

/**
 * Det som studions rutt gör i en transaktion: båda bevisen, beställningen, jobbet och köpet. Listan över priser är tom, så
 * raden för köpet skrivs direkt, av samma roll.
 */
const kop = (studio: Databaspool, dealerId: string, nr: number): Promise<string> =>
  gor(studio, async (tx) => {
    const [bygga, leverantor] = [await bevisFor(tx, dealerId, 'bygga'), await bevisFor(tx, dealerId)];
    assert.equal(leverantor === null, bygga === null);
    const gemensamt = { person: bygga, skapadAv: KONTO, nu: NU };
    const { bestallning } = await bestall(tx, { ...gemensamt, nyckel: nyttId(nr), dealerId, metod: 'gor-klar', recept: {}, notering: null });
    const { jobb } = await koa(tx, { ...gemensamt, typ: 'baka-rorelser', payload: {}, bestallning: bestallning.id, mal: `dealer/${dealerId}/${nr}`, efter: null });
    await laggIn(tx, 'studio.purchases', {
      job_id: jobb.id, step: 'kop', dealer_id: dealerId, person_id: bestallning.personId, provider: 'leverantor-1', credits_max: 30, approved_by: KONTO, approved_at: NU,
    });
    return jobb.id;
  });
const kopen = async ({ admin }: Varld): Promise<Rad[]> =>
  (await admin.query('SELECT job_id AS jobb, state AS lage, provider_task_id AS uppgift FROM studio.purchases ORDER BY approved_at, job_id')).rows;

async function ta(arbetare: Databaspool): Promise<Hamtat> {
  const hamtat = await hamta(arbetare, { typer: ['baka-rorelser'], arbetare: 'arbetare-1', nu: NU });
  assert.ok(hamtat, 'inget jobb gick att hämta');
  return hamtat;
}
/** Skickar jobbets köp som dealerworkern gör det. Med medan händer något när beviset är prövat men inte sparat. */
function sandare(
  arbetare: Databaspool, hamtat: Hamtat, medanBeviset: () => Promise<void> = async () => {},
  svara = (nr: number): Leverantorssvar => ({ svar: 'mottagen', uppgift: `uppgift-${nr}` }),
) {
  const sett = { anrop: 0 };
  const skicka = (): ReturnType<typeof skickaKop> => skickaKop(arbetare, hamtat, {
    async prova(tx, { dealerId }) {
      const bevis = await bevisFor(tx, dealerId);
      await medanBeviset();
      return bevis;
    },
    skicka: async (): Promise<Leverantorssvar> => svara((sett.anrop += 1)),
    avbryt: new AbortController().signal,
    nu: () => NU,
  });
  return { sett, skicka };
}

test('utan ja till leverantören, eller utan bevisfil, blir det inget köp', async (t) => {
  const v = await medTak(t);
  const { admin, studio } = v;
  await nyDealer(admin, FRI, null);
  const nej = async (vad: string): Promise<void> => {
    await assert.rejects(kop(studio, A.dealer, 361), personFel('samtycke_saknas'), vad);
    assert.deepEqual(await kopen(v), [], vad);
    assert.equal((await admin.query('SELECT FROM studio.jobs')).rows.length, 0, vad);
  };
  await sagJa(studio, B, JA_LEVERANTOR);
  await nej('bara grannen har sagt ja till leverantören');
  await sagJa(studio, A, { ...JA_LEVERANTOR, bevisFilId: null });
  await nej('utan bevisfil');
  await sagJa(studio, A, { ...JA_LEVERANTOR, nu: efter(60) });
  await nej('ett ja som lämnas senare');
  await sagJa(studio, A, { ...JA_LEVERANTOR, textversion: 'text-2' });
  const jobb = [await kop(studio, A.dealer, 361)];

  // Utan person behövs inget ja, men dealern måste finnas.
  assert.equal(await gor(studio, (tx) => bevisFor(tx, FRI.dealer)), null);
  jobb.push(await kop(studio, FRI.dealer, 362));
  assert.deepEqual((await kopen(v)).map((rad) => rad.jobb), jobb.toSorted());
  await assert.rejects(gor(studio, (tx) => bevisFor(tx, nyttId(329))), personFel('saknas', 'dealerId'));
  await assert.rejects(gor(studio, (tx) => bevisFor(tx, 'dealer-1')), personFel('felformad', 'dealerId'));

  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [A.bevis]);
  await assert.rejects(kop(studio, A.dealer, 363), personFel('samtycke_saknas'), 'bevisfilen är på väg bort');
  assert.equal((await kopen(v)).length, 2);
});

test('en raderad dealer utan person ger saknas och inget köp, men en som bara är tagen ur listan svarar som förut', async (t) => {
  const v = await medTak(t);
  const { admin, studio } = v;
  await nyDealer(admin, FRI, null);
  const satt = (dealerId: string, status: string, namn: string): Promise<unknown> =>
    admin.query('UPDATE studio.dealers SET status = $2, label = $3 WHERE id = $1', [dealerId, status, namn]);

  // Märket är båda delarna. En av dem räcker inte.
  await satt(FRI.dealer, 'retired', 'Provdealer');
  assert.equal(await gor(studio, (tx) => bevisFor(tx, FRI.dealer)), null, 'tagen ur listan');
  await satt(FRI.dealer, 'draft', RADERAD_DEALER);
  assert.equal(await gor(studio, (tx) => bevisFor(tx, FRI.dealer)), null, 'bara namnet');

  await satt(FRI.dealer, 'retired', RADERAD_DEALER);
  for (const andamal of ['bygga', 'leverantor'] as const) {
    await assert.rejects(gor(studio, (tx) => bevisFor(tx, FRI.dealer, andamal)), personFel('saknas', 'dealerId'), andamal);
  }
  await assert.rejects(kop(studio, FRI.dealer, 361), personFel('saknas', 'dealerId'));
  assert.deepEqual(await kopen(v), []);
  assert.equal((await admin.query('SELECT FROM studio.jobs')).rows.length, 0);

  // Har dealern en person är det personens ja som avgör, också med märket.
  await satt(A.dealer, 'retired', RADERAD_DEALER);
  assert.notEqual(await gor(studio, (tx) => bevisFor(tx, A.dealer, 'bygga')), null);
  await assert.rejects(gor(studio, (tx) => bevisFor(tx, A.dealer)), personFel('samtycke_saknas'));
});

test('ett ja som återkallas medan jobbet står i kön ger inget anrop, och grannens köp skickas', async (t) => {
  const v = await medTak(t);
  const { studio, arbetare } = v;
  for (const p of [A, B]) await sagJa(studio, p, JA_LEVERANTOR);
  await kop(studio, A.dealer, 361);
  const forst = await ta(arbetare);
  await gor(studio, (tx) => draTillbaka(tx, { personId: A.id, nu: efter(1) }));
  const { sett, skicka } = sandare(arbetare, forst);
  await assert.rejects(skicka(), personFel('samtycke_saknas'));
  assert.equal(sett.anrop, 0);
  assert.deepEqual(await kopen(v), [{ jobb: forst.id, lage: 'approved', uppgift: null }]);

  await kop(studio, B.dealer, 362);
  const andra = await ta(arbetare);
  assert.deepEqual(await sandare(arbetare, andra).skicka(), { lage: 'skickat', uppgift: 'uppgift-1' });
  assert.deepEqual((await kopen(v)).find((rad) => rad.jobb === andra.id), { jobb: andra.id, lage: 'submitted', uppgift: 'uppgift-1' });
});

test('återkallelsen och sändningen väntar på varandra, åt båda hållen', async (t) => {
  const v = await medTak(t);
  const { admin, studio, arbetare } = v;
  await sagJa(studio, A, JA_LEVERANTOR);
  const tillbaka = (tx: Tx): Promise<string | null> => draTillbaka(tx, { personId: A.id, nu: efter(1) });

  // Återkallelsen först: sändningen väntar, ser den och skickar inget.
  await kop(studio, A.dealer, 361);
  const nekad = sandare(arbetare, await ta(arbetare));
  let svar: Promise<unknown> | undefined;
  await medan(studio, tillbaka, async (slapp) => {
    svar = nekad.skicka();
    svar.catch(() => {});
    await iKo(admin);
    slapp();
  });
  await assert.rejects(svar!, personFel('samtycke_saknas'));
  assert.equal(nekad.sett.anrop, 0);

  // Sändningen först: återkallelsen väntar tills köpet är sparat som skickat.
  await sagJa(studio, A, JA_LEVERANTOR);
  await kop(studio, A.dealer, 362);
  const hamtat = await ta(arbetare);
  const [provat, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const skickad = sandare(arbetare, hamtat, () => (provat.resolve(), slapp.promise));
  const skickar = skickad.skicka();
  await Promise.race([provat.promise, skickar]);
  const laget = gor(studio, async (tx) => {
    await tillbaka(tx);
    return (await tx.query('SELECT state FROM studio.purchases WHERE job_id = $1', [hamtat.id])).rows[0]?.state;
  });
  await iKo(admin);
  slapp.resolve();
  assert.equal((await skickar).lage, 'skickat');
  assert.deepEqual([skickad.sett.anrop, await laget], [1, 'submitted']);
  await assert.rejects(gor(studio, (tx) => bevisFor(tx, A.dealer)), personFel('samtycke_saknas'));
});

test('får dealern sin person efter köpet blir det inget anrop, också när personen har sagt ja', async (t) => {
  const v = await medTak(t);
  const { admin, studio, arbetare } = v;
  await nyDealer(admin, FRI, null);
  const skriv: SkrivDealerperson = async (tx, { dealerId, personId }) => {
    await tx.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [personId, dealerId]);
  };
  const knyt = (tx: Tx): Promise<void> => knytPerson(tx, { dealerIds: [FRI.dealer], personId: A.id, nu: NU }, skriv);
  await kop(studio, FRI.dealer, 361);
  const { sett, skicka } = sandare(arbetare, await ta(arbetare));

  // Den som har fått svaret null håller dealern: personen får vänta tills köpet är sparat.
  await medan(studio, (tx) => bevisFor(tx, FRI.dealer), async () => {
    await vantar(studio, knyt, 'dealern får sin person');
    await ledigt(studio, (tx) => bevisFor(tx, FRI.dealer));
  });
  // Personen kommer medan svaret väntar på låset. Ett svar från före väntan hade varit null.
  let svar: Promise<unknown> | undefined;
  await medan(studio, knyt, async (slapp) => {
    svar = gor(arbetare, (tx) => bevisFor(tx, FRI.dealer));
    svar.catch(() => {});
    await iKo(admin);
    slapp();
  });
  await assert.rejects(svar!, personFel('annan_person', 'dealerId'));

  await assert.rejects(skicka(), personFel('samtycke_saknas'));
  await sagJa(studio, A, JA_LEVERANTOR);
  assert.notEqual(await gor(studio, (tx) => bevisFor(tx, FRI.dealer)), null);
  await assert.rejects(skicka(), felkod('fel_person'), 'köpet godkändes utan person');
  assert.equal(sett.anrop, 0);
  assert.equal((await kopen(v))[0]?.lage, 'approved');
});

test('raderingen av personen blir klar efter ett avbrutet köp som aldrig skickades', async (t) => {
  const v = await medTak(t);
  const { admin, studio, arbetare } = v;
  for (const p of [A, B]) await sagJa(studio, p, JA_LEVERANTOR);
  const [mitt, grannens] = [await kop(studio, A.dealer, 361), await kop(studio, B.dealer, 362)];
  const { jobbId } = await radera(studio, A);
  const raderingen = await hamta(arbetare, { typer: ['radera-person'], arbetare: 'arbetare-1', nu: NU });
  assert.equal(raderingen?.id, jobbId);
  const varv = (p: Person): ReturnType<typeof korRadering> => gor(arbetare, (tx) => korRadering(tx, { personId: p.id, jobbId }));
  const { klar, kop: kvar, jobb } = await varv(A);
  assert.deepEqual([klar, kvar, jobb], [false, 0, 0], 'bara filerna är kvar');
  for (const { id } of await kvarAttRadera(arbetare, { personId: A.id })) await gor(arbetare, (tx) => markeraRaderad(tx, id, NU));
  await gor(arbetare, async (tx) => {
    assert.equal((await korRadering(tx, { personId: A.id, jobbId })).klar, true);
    await klart(tx, raderingen!, { lage: 'klart' }, NU);
  });
  assert.equal((await raderingsfoljd(studio, A.id)).lage, 'erased');
  const lagen = new Map((await kopen(v)).map((rad) => [rad.jobb, rad.lage]));
  assert.deepEqual([lagen.get(mitt), lagen.get(grannens)], ['failed', 'approved']);
  assert.equal((await admin.query("SELECT FROM studio.jobs WHERE id = $1 AND status = 'cancelled'", [mitt])).rows.length, 1);
});

test('raderingen väntar på ett nekat köp när leverantören kan ha något kvar, men inte efter ett säkert nej', async (t) => {
  const v = await medTak(t);
  const { studio, arbetare } = v;
  await sagJa(studio, A, JA_LEVERANTOR);
  const nekas = async (nr: number, svar: unknown): Promise<unknown> => {
    await kop(studio, A.dealer, nr);
    const hamtat = await ta(arbetare);
    const { lage } = await sandare(arbetare, hamtat, undefined, () => svar as Leverantorssvar).skicka();
    await gor(arbetare, (tx) => klart(tx, hamtat, { lage: 'misslyckat', kod: 'leverantor', omtag: false }, NU));
    return lage;
  };
  assert.equal(await nekas(361, { svar: 'nekad', ingetKvar: true }), 'nekat');
  assert.equal(await nekas(362, { svar: 'nekad' }), 'oklart');
  const { jobbId } = await radera(studio, A);
  assert.equal((await hamta(arbetare, { typer: ['radera-person'], arbetare: 'arbetare-1', nu: NU }))?.id, jobbId);
  const { klar, kop: kvar } = await gor(arbetare, (tx) => korRadering(tx, { personId: A.id, jobbId }));
  assert.deepEqual([klar, kvar], [false, 1], 'bara köpet som inte säger att inget är kvar');
});
