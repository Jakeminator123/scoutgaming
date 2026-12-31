// Godkännandet av ett köp som rollen studio, mot en påhittad leverantör. PGlite har en enda session: lås provas i
// kop-samtidigt.test.ts. Före varje prov stängs alla köp, så att taket och målen är fria.
import assert from 'node:assert/strict';
import { after, beforeEach, test, type TestContext } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { laggIn } from '../bestall.ts';
import { JobbFel, type JobbFelKod } from '../fel.ts';
import { koa } from '../koa.ts';
import { godkannKop, kopLage, type Kopval } from '../kop.ts';
import { lasKop } from '../las.ts';
import { planera, PRISLISTOR } from '../leverantorer.ts';
import type { Jobblage, Jobbtyp, Koplage } from '../typer.ts';
import {
  ANNAN_KOPT, ANNAN_LEVERANTOR, HOGST, klickaKop, kopmal, KOPT, kopraden, kopval, laggInTak, LEVERANTOR,
} from './hjalp-kop.ts';
import { bevis, DEALER, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medKod, nyttId, PERSON, SKAPARE } from './hjalp.ts';

const { pool: admin, som } = await nyPglite({ after } as unknown as TestContext);
await laggInUnderlag(admin);
const studio = som('studio');
const skriv = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);

const ANNAT_KONTO = ID.konton.aAdmin;
const LANGESEN = efter(NU, -40 * 86_400);

/** Taket byts helt. null tar bort raden. */
async function sattTak(tak: Parameters<typeof laggInTak>[1] | null = {}): Promise<void> {
  await admin.query('DELETE FROM studio.purchase_limits');
  if (tak) await laggInTak(admin, tak);
}
beforeEach(async () => {
  await admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1", [LANGESEN]);
  await sattTak();
});

const antal = async (): Promise<unknown> => (await admin.query(
  'SELECT (SELECT count(*) FROM studio.orders) AS bestallningar, (SELECT count(*) FROM studio.jobs) AS jobb, (SELECT count(*) FROM studio.purchases) AS kop')).rows[0];
/** Köpet nekas med koden och fältet, och varken beställning, jobb eller köp sparas. */
async function nekas(gor: () => Promise<unknown>, kod: JobbFelKod, falt?: string, vad?: string): Promise<void> {
  const fore = await antal();
  await assert.rejects(gor(), (fel: unknown) => medKod(kod)(fel) && (fel as JobbFel).falt === falt, vad ?? kod);
  assert.deepEqual(await antal(), fore, vad ?? kod);
}

let nasta = 900;
/** Ett jobb och ett köp förbi koden, i valda lägen. Ett köp i ett eget läge behöver ett eget jobb. */
async function gammaltKop(lage: Koplage, jobblage: Jobblage, kop: Record<string, unknown> = {}, jobb: Record<string, unknown> = {}): Promise<string> {
  nasta += 1;
  const id = await laggInJobb(admin, nasta, jobb);
  if (jobblage !== 'queued') await flyttaJobb(admin, id, 'running');
  if (jobblage !== 'queued' && jobblage !== 'running') await flyttaJobb(admin, id, jobblage);
  await laggInKop(admin, nasta, id, lage, kop);
  return id;
}

test('planen har hela krediter, cent avrundade uppåt och ett avtryck av allt', () => {
  const val = { leverantor: LEVERANTOR, typ: KOPT, recept: { sekunder: 2, version: 1 } };
  const { avtryck, ...plan } = planera(val);
  // Tjugo krediter kostar 6,67 cent.
  assert.deepEqual(plan, { leverantor: LEVERANTOR, typ: KOPT, vantat: 20, hogst: HOGST, vantatCent: 7, hogstCent: 10, prislista: '2026-12-31' });
  assert.match(avtryck, /^[0-9a-f]{64}$/);
  assert.equal(planera({ ...val, recept: { version: 1, sekunder: 2 } }).avtryck, avtryck, 'fältens ordning spelar ingen roll');
  const andra = [
    { ...val, recept: { sekunder: 2, version: 2 } }, { ...val, recept: { sekunder: 3, version: 1 } }, { ...val, typ: ANNAN_KOPT }, { ...val, leverantor: ANNAN_LEVERANTOR },
  ];
  assert.equal(new Set([avtryck, ...andra.map((ett) => planera(ett).avtryck)]).size, 5);
  // 1,01 sekunder är 10,1 och 15,15 krediter.
  assert.deepEqual([planera({ ...val, recept: { sekunder: 1.01 } })].map(({ vantat, hogst }) => [vantat, hogst]), [[11, 16]]);

  const nej = (andrat: Partial<typeof val>, kod: JobbFelKod, falt?: string) =>
    assert.throws(() => planera({ ...val, ...andrat }), (fel: unknown) => medKod(kod)(fel) && (fel as JobbFel).falt === falt, JSON.stringify(andrat));
  for (const recept of [{}, { sekunder: 0 }, { sekunder: -1 }, { sekunder: 1e9 }] as { sekunder: number; version: number }[]) nej({ recept }, 'felformad', 'recept');
  for (const leverantor of ['leverantor-3', 'constructor', '']) nej({ leverantor }, 'kop_avstangt');
  for (const typ of ['baka-rorelser', 'toString'] as Jobbtyp[]) nej({ typ }, 'kop_avstangt');
});

test('ett klick ger ett jobb och ett godkänt köp, och ett sent klick ger samma köp hur det än har gått sedan dess', async (t) => {
  const mal = kopmal(1);
  const ett = await skriv(klickaKop(820, mal));
  const { id, jobbId, ...kop } = ett.kop;
  assert.deepEqual([ett.ny, jobbId, ett.jobb.lage, ett.jobb.hogstForsok, ett.jobb.mal, ett.jobb.typ], [true, ett.jobb.id, 'queued', 1, mal, KOPT]);
  assert.deepEqual(kop, {
    dealerId: DEALER.utanPerson, personId: null, leverantor: LEVERANTOR, hogst: HOGST, debiterat: null, lage: 'approved', uppgift: null,
    godkandAv: SKAPARE, godkand: NU, slut: null,
  });
  assert.equal((await kopraden(admin, jobbId))!.step, 'kop');
  const bestallningId = ett.jobb.bestallningId!;
  for (const urval of [{ id }, { jobbId }, { bestallningId }]) assert.deepEqual(await lasKop(studio, urval), [ett.kop]);
  assert.deepEqual(await lasKop(studio, { id: nyttId(899) }), []);
  await assert.rejects(lasKop(studio, { jobbId: 'x' }), medKod('felformad'));

  const fore = await antal();
  const visat = kopval(bestallningId, mal).visat;
  const igen = async (vad: string): Promise<void> => {
    const { kop: samma, ny } = await skriv(klickaKop(820, mal, { visat, nu: efter(NU, 60) }));
    assert.deepEqual([samma.id, ny, await antal()], [id, false, fore], vad);
  };
  await igen('direkt');
  await nekas(() => skriv(klickaKop(820, mal, { payload: { sekunder: 3 } })), 'annan_bestallning');
  await nekas(() => skriv(klickaKop(820, mal, { leverantor: ANNAN_LEVERANTOR })), 'kop_avstangt');
  await laggInTak(admin, { leverantor: ANNAN_LEVERANTOR });
  await nekas(() => skriv(klickaKop(820, mal, { leverantor: ANNAN_LEVERANTOR })), 'annan_bestallning', undefined, 'en annan leverantör');
  await sattTak({ perKop: 0, perDygn: 0 });
  await igen('taket är sänkt');
  await sattTak({ godkannare: ANNAT_KONTO });
  await igen('ett annat konto får köpa nu');
  const lista = PRISLISTOR[LEVERANTOR]!;
  t.after(() => Object.assign(PRISLISTOR, { [LEVERANTOR]: lista }));
  Object.assign(PRISLISTOR, { [LEVERANTOR]: { ...lista, datum: '2027-01-01' } });
  await igen('priset är läst på nytt');
  await flyttaJobb(admin, jobbId, 'running');
  await flyttaJobb(admin, jobbId, 'failed');
  await admin.query("UPDATE studio.purchases SET state = 'unknown' WHERE id = $1", [id]);
  await igen('köpet är oklart');
});

test('köpet nekas när priset, prislistan eller innehållet inte är det som visades', async (t) => {
  const mal = kopmal(2);
  const { visat } = kopval(nyttId(899), mal);
  await nekas(() => skriv(klickaKop(821, mal, { visat, payload: { sekunder: 3 } })), 'andrad_plan');
  // Samma pris, men något annat.
  await nekas(() => skriv(klickaKop(821, mal, { visat, payload: { sekunder: 2, version: 1 } })), 'andrad_plan');
  await nekas(() => skriv(klickaKop(821, mal, { visat: '' })), 'andrad_plan');
  const lista = PRISLISTOR[LEVERANTOR]!;
  t.after(() => Object.assign(PRISLISTOR, { [LEVERANTOR]: lista }));
  for (const andrat of [{ datum: '2027-01-01' }, { pris: { cent: 2, krediter: 3 } }]) {
    Object.assign(PRISLISTOR, { [LEVERANTOR]: { ...lista, ...andrat } });
    await nekas(() => skriv(klickaKop(821, mal, { visat })), 'andrad_plan', undefined, JSON.stringify(andrat));
  }
  Object.assign(PRISLISTOR, { [LEVERANTOR]: lista });
  assert.equal((await skriv(klickaKop(821, mal, { visat }))).ny, true, 'nyckeln är ledig efter ett nej');
});

test('dygnets tak: varje läge och ålder räknas rätt, och köpet går precis i taket men inte en kredit över', async () => {
  const dygn = 86_400;
  const fall: [vad: string, anvant: number, lage: Koplage, jobblage: Jobblage, kop?: Record<string, unknown>][] = [
    ['godkänt för länge sedan, jobbet väntar', 30, 'approved', 'queued', { approved_at: LANGESEN }],
    ['godkänt, jobbet pågår', 30, 'approved', 'running'],
    ['godkänt, jobbet är avbrutet', 0, 'approved', 'cancelled'],
    ['skickat för länge sedan utan nummer', 30, 'submitted', 'running', { approved_at: LANGESEN }],
    ['skickat med nummer, jobbet är slut', 30, 'submitted', 'failed', { provider_task_id: 'u-1' }],
    ['oklart för länge sedan', 30, 'unknown', 'failed', { approved_at: LANGESEN }],
    ['lyckat', 12, 'succeeded', 'succeeded', { credits_charged: 12 }],
    ['lyckat, dyrare än högsta priset', 45, 'succeeded', 'succeeded', { credits_charged: 45 }],
    ['godkänt för länge sedan, slut nyss', 12, 'succeeded', 'succeeded', { credits_charged: 12, approved_at: LANGESEN }],
    ['slut strax inom dygnet', 12, 'succeeded', 'succeeded', { credits_charged: 12, finished_at: efter(NU, 0.001 - dygn) }],
    ['slut för ett dygn sedan', 0, 'succeeded', 'succeeded', { credits_charged: 12, finished_at: efter(NU, -dygn) }],
    ['misslyckat med nummer, okänt belopp', 30, 'failed', 'failed', { provider_task_id: 'u-2' }],
    ['misslyckat med nummer och belopp', 5, 'failed', 'failed', { provider_task_id: 'u-3', credits_charged: 5 }],
    ['misslyckat med nummer, gratis', 0, 'failed', 'failed', { provider_task_id: 'u-4', credits_charged: 0 }],
    ['misslyckat utan nummer', 0, 'failed', 'failed'],
    ['hos en annan leverantör', 0, 'submitted', 'running', { provider: ANNAN_LEVERANTOR }],
  ];
  for (const [nr, [vad, anvant, lage, jobblage, kop]] of fall.entries()) {
    await admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1", [LANGESEN]);
    await gammaltKop(lage, jobblage, kop);
    const mal = kopmal(100 + nr);
    await sattTak({ perDygn: anvant + HOGST - 1 });
    assert.equal((await kopLage(studio, { leverantor: LEVERANTOR, nu: NU })).anvant, anvant, vad);
    await nekas(() => skriv(klickaKop(822, mal)), 'over_taket', 'perDygn', vad);
    await sattTak({ perDygn: anvant + HOGST });
    // Beställningen är sparad en gång. Köpet är nytt i varje fall, för målet är nytt.
    assert.equal((await skriv(klickaKop(822, mal))).ny, true, vad);
    assert.equal((await kopLage(studio, { leverantor: LEVERANTOR, nu: NU })).kvar, 0, vad);
  }
});

test('taket per köp, och utan rad för leverantören är köp avstängt', async () => {
  const lage = () => kopLage(studio, { leverantor: LEVERANTOR, nu: NU });
  await sattTak({ perKop: HOGST - 1 });
  await nekas(() => skriv(klickaKop(823, kopmal(3))), 'over_taket', 'perKop');
  await sattTak({ perKop: HOGST, perDygn: 50 });
  assert.deepEqual(await lage(), { avstangt: false, perKop: 30, perDygn: 50, anvant: 0, kvar: 50, kvarCent: 17 });
  await skriv(klickaKop(823, kopmal(3)));
  assert.deepEqual(await lage(), { avstangt: false, perKop: 30, perDygn: 50, anvant: 30, kvar: 20, kvarCent: 7 });
  await sattTak({ perDygn: 10 });
  assert.equal((await lage()).kvar, 0, 'aldrig under noll');

  // Raden för en annan leverantör öppnar inget.
  await sattTak({ leverantor: ANNAN_LEVERANTOR });
  await nekas(() => skriv(klickaKop(824, kopmal(4))), 'kop_avstangt');
  assert.deepEqual(await lage(), { avstangt: true, perKop: 0, perDygn: 0, anvant: 30, kvar: 0, kvarCent: 0 });
  await sattTak({ leverantor: 'leverantor-3' });
  assert.deepEqual(await kopLage(studio, { leverantor: 'leverantor-3', nu: NU }), { avstangt: true, perKop: 100, perDygn: 300, anvant: 0, kvar: 300, kvarCent: 0 });
});

test('ett köp av samma mål som inte är avslutat spärrar, vilken jobbtyp, beställning och leverantör det än har', async () => {
  const fall: [sparrar: boolean, lage: Koplage, jobblage: Jobblage, kop?: Record<string, unknown>][] = [
    [true, 'approved', 'queued'], [true, 'approved', 'running'], [false, 'approved', 'cancelled'], [false, 'approved', 'failed'],
    [true, 'submitted', 'running'], [true, 'submitted', 'failed'], [true, 'submitted', 'succeeded', { provider_task_id: 'nummer' }],
    [true, 'unknown', 'failed', { approved_at: LANGESEN }], [true, 'unknown', 'failed', { provider: ANNAN_LEVERANTOR }],
    [false, 'succeeded', 'succeeded'], [false, 'failed', 'failed'],
  ];
  let nr = 200;
  for (const kind of [ANNAN_KOPT, 'baka-rorelser', 'typ-ur-en-nyare-version']) {
    for (const [sparrar, lage, jobblage, kop] of fall) {
      const mal = kopmal(nr += 1);
      const vad = `${kind}, ${lage}, ${jobblage}`;
      await admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1", [LANGESEN]);
      await gammaltKop(lage, jobblage, { ...kop, ...(kop?.provider_task_id !== undefined && { provider_task_id: `u-${nr}` }) }, { kind, target_key: mal });
      if (sparrar) await nekas(() => skriv(klickaKop(825, mal)), 'oklart_kop', undefined, vad);
      else assert.equal((await skriv(klickaKop(825, mal))).ny, true, vad);
    }
  }
  // Ett öppet köp av något annat spärrar inte, och inte heller ett jobb utan köp.
  await gammaltKop('unknown', 'failed', {}, { target_key: kopmal(20) });
  await laggInJobb(admin, 899, { target_key: kopmal(21) });
  assert.equal((await skriv(klickaKop(826, kopmal(21)))).ny, true);
});

test('försök igen är en ny nyckel, och den går bara när det förra köpet är avslutat', async () => {
  const mal = kopmal(5);
  const { kop, jobb } = await skriv(klickaKop(827, mal));
  await nekas(() => skriv(klickaKop(828, mal)), 'pagar_redan');
  await flyttaJobb(admin, jobb.id, 'running');
  await flyttaJobb(admin, jobb.id, 'failed');
  await admin.query("UPDATE studio.purchases SET state = 'unknown' WHERE id = $1", [kop.id]);
  await nekas(() => skriv(klickaKop(828, mal)), 'oklart_kop');
  await admin.query("UPDATE studio.purchases SET state = 'failed', finished_at = $2 WHERE id = $1", [kop.id, NU]);
  assert.equal((await skriv(klickaKop(827, mal))).kop.id, kop.id, 'den gamla nyckeln ger alltid det gamla');
  const ny = await skriv(klickaKop(828, mal));
  assert.deepEqual([ny.ny, ny.kop.id === kop.id], [true, false]);
});

test('målet börjar med beställningens dealer och skrivs på ett enda sätt', async () => {
  const id = DEALER.utanPerson;
  const nekade = [`dealer:${id}:6`, `dealer/${id}`, `dealer/${id}/`, `dealer/${DEALER.medPersonA}/6`, `version/dealer/${id}/6`, `fil/${id}`, `dealer/${id}/06`, `dealer/${id}/6:1`];
  for (const mal of nekade) await nekas(() => skriv(klickaKop(829, mal)), 'felformad', 'mal', mal);
});

test('okänd beställning, en annans beställning och ett konto som inte får köpa ger exakt samma nej, vad målet än har', async () => {
  const [min, annans] = [await laggInBestallning(admin, 830), await laggInBestallning(admin, 831, { created_by: ANNAT_KONTO })];
  const mal = kopmal(7);
  // Något pågår på målet, och köpet är dessutom för dyrt: inget av det får synas i svaret.
  await laggInJobb(admin, 898, { kind: KOPT, target_key: mal });
  await sattTak({ perKop: 1 });
  const nej = async (andrat: Partial<Kopval>): Promise<unknown> => {
    let fel: unknown;
    await nekas(() => skriv((tx) => godkannKop(tx, kopval(min, mal, andrat))).catch((ett: unknown) => { fel = ett; throw ett; }), 'saknas');
    assert.ok(fel instanceof JobbFel);
    return { namn: fel.name, kod: fel.kod, status: fel.status, text: fel.message, falt: fel.falt, orsak: fel.cause, json: JSON.stringify(fel) };
  };
  const okand = await nej({ bestallningId: nyttId(897) });
  assert.deepEqual(await nej({ bestallningId: annans }), okand, 'en annans beställning');
  assert.deepEqual(await nej({ kontoId: ANNAT_KONTO }), okand, 'min beställning, ett annat konto');
  assert.deepEqual(await nej({ bestallningId: annans, kontoId: ANNAT_KONTO }), okand, 'kontots egen beställning, men det får inte köpa');
  // Har beställningen redan ett köp får kontot tillbaka det, men inget nytt.
  await sattTak();
  const { jobb } = await skriv(klickaKop(832, kopmal(8)));
  await sattTak({ godkannare: ANNAT_KONTO });
  assert.deepEqual(await nej({ bestallningId: jobb.bestallningId!, mal: kopmal(9) }), okand, 'ett köp till på samma beställning');
});

test('koa nekar en betald typ, och godkannKop en kostnadsfri', async () => {
  const bestallning = await laggInBestallning(admin, 833);
  for (const typ of [KOPT, ANNAN_KOPT]) {
    for (const ett of [bestallning, null]) {
      await nekas(() => skriv((tx) => koa(tx, {
        typ, payload: { sekunder: 2 }, bestallning: ett, mal: kopmal(10), person: null, efter: null, skapadAv: SKAPARE, nu: NU,
      })), 'felformad', 'typ');
    }
  }
  const { visat } = kopval(bestallning, kopmal(10));
  for (const typ of ['baka-rorelser', 'red-ut-kop', 'okand-typ'] as Jobbtyp[]) {
    await nekas(() => skriv((tx) => godkannKop(tx, kopval(bestallning, kopmal(10), { typ, visat }))), 'felformad', 'typ', typ);
  }
});

test('beviset ska gälla dealerns person och leverantören, och nekas annars också av databasen', async () => {
  const bestallning = await laggInBestallning(admin, 834, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const mal = kopmal(11, DEALER.medPersonA);
  const med = (person: (tx: Tx) => Kopval['person'], order = bestallning, malet = mal) => () => skriv((tx) => godkannKop(tx, kopval(order, malet, { person: person(tx) })));
  let gammalt: Kopval['person'] = null;
  const nekade: [string, (tx: Tx) => Kopval['person']][] = [
    ['glömt', () => null], ['för att bygga', (tx) => bevis(tx)], ['för radering', (tx) => bevis(tx, PERSON.a, 'radera')],
    ['en annan person', (tx) => (gammalt = bevis(tx, PERSON.b, 'leverantor'))], ['ur en annan transaktion', () => gammalt],
    ['påhittat', () => ({}) as Kopval['person']],
  ];
  for (const [vad, person] of nekade) await nekas(med(person), 'fel_person', undefined, vad);
  await nekas(med((tx) => bevis(tx, PERSON.a, 'leverantor'), await laggInBestallning(admin, 835), kopmal(11)), 'fel_person', undefined, 'dealern har ingen person');
  const { kop, jobb } = await med((tx) => bevis(tx, PERSON.a, 'leverantor'))();
  assert.deepEqual([kop.personId, kop.dealerId, jobb.personId], [PERSON.a, DEALER.medPersonA, PERSON.a]);

  // Databasens två spärrar på köpets rad, förbi godkannKop.
  const rad = (id: string, dealer: string, person: string | null) => () => skriv((tx) => laggIn(
    tx, `INSERT INTO studio.purchases (job_id, step, dealer_id, person_id, provider, credits_max, approved_by) VALUES ($1, 'ett-till', $2, $3, $4, 1, $5)`,
    [id, dealer, person, LEVERANTOR, SKAPARE]));
  await nekas(rad(await laggInJobb(admin, 837), DEALER.medPersonA, null), 'fel_person', undefined, 'purchase_person_follows_dealer');
  await nekas(rad(jobb.id, DEALER.utanPerson, null), 'fel_person', undefined, 'purchase_follows_job');
});

test('bara studion får godkänna ett köp, och den får varken ändra det eller taket', async () => {
  const bestallning = await laggInBestallning(admin, 836);
  const nekadAv = { code: '42501' };
  const fore = await antal();
  for (const roll of ['dealerworker', 'webb', 'spelserver'] as const) {
    await assert.rejects(transaktion(som(roll), (tx) => godkannKop(tx, kopval(bestallning, kopmal(12)))), nekadAv, roll);
  }
  assert.deepEqual(await antal(), fore);
  const { kop } = await skriv((tx) => godkannKop(tx, kopval(bestallning, kopmal(12))));
  for (const sql of [
    `UPDATE studio.purchases SET state = 'failed', finished_at = now() WHERE id = '${kop.id}'`, 'UPDATE studio.purchase_limits SET per_day = 9999',
    `INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ('ny', 1, 1, '${SKAPARE}')`,
  ]) await assert.rejects(studio.query(sql), nekadAv, sql);
  // Dealerworkern får läsa läget.
  assert.equal((await kopLage(som('dealerworker'), { leverantor: LEVERANTOR, nu: NU })).anvant, HOGST);
});
