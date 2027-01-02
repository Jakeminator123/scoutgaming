// Klippvalen och personen bakom dealern, i en riktig PostgreSQL: en annan dealers rörelse, en person som kommer i efterhand och
// raderingen. Namnen är påhittade och kan inte vara någons.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { PersonFel, type Personfelkod } from '@scout/innehall-personer/fel';
import { borjaRadera, korRadering, raderingsfoljd, skapaPerson, taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import type { Borttagen } from '../format.ts';
import { flyttaOverValen, taBortKlipp } from '../lagring.ts';
import {
  andrade, ANNAN_DOCKA, aterstall, DOCKA, egen, film, FILMDEALER, gor, INAKTUELL, KEDJAN, kortet, laggIn, laggInLista, lasFilmen, lasKartan, nyttId, paketets, PROVLISTAN, rader, SAKNAS,
  skrivDirektiv, taBort, valen, valj, type Varld, varld,
} from './klippval-hjalp.ts';

const PERSON = { id: nyttId(121), namn: 'Provfigur Gamma' };
const KONTO = ID.konton.scout;

async function start(t: TestContext): Promise<Varld & { readonly arbetare: Databaspool }> {
  const { admin, som } = await nyProvdatabas(t);
  const v = await varld(admin, som('studio'));
  await gor(v.studio, (tx) => skapaPerson(tx, { ...PERSON, kontoId: KONTO, nu: NU }));
  return { ...v, arbetare: som('dealerworker') };
}
/** Det som `knytPerson` skriver på dealern. Samtycket och filerna provas i innehall/personer. */
const knyt = (tx: Pick<Tx, 'query'>, dealerId: string): Promise<unknown> => tx.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [PERSON.id, dealerId]);

const personFel = (kod: Personfelkod) => (fel: unknown): boolean => {
  assert.ok(fel instanceof PersonFel, String(fel));
  assert.equal(fel.kod, kod);
  return true;
};

/** Kör `sedan` medan någon annans transaktion är öppen med det som `arbete` gjorde, och sparar den efteråt. */
async function medan(pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>, sedan: () => Promise<void>): Promise<void> {
  const [inne, slut] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const haller = gor(pool, async (tx) => {
    await arbete(tx);
    inne.resolve();
    await slut.promise;
  });
  try {
    await Promise.race([inne.promise, haller]);
    await sedan();
  } finally {
    slut.resolve();
    await haller;
  }
}
/** Tills någon i databasen står i kö på ett lås. */
async function iKo(admin: Databaspool): Promise<void> {
  const sql = 'SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.datname = current_database()';
  for (const sist = Date.now() + 30_000; (await admin.query(sql)).rows.length === 0; await vila(20)) assert.ok(Date.now() < sist, 'ingen väntade på låset');
}
/** Skrivningen börjar medan någon annan håller sitt lås, och får fortsätta när den är klar. */
async function underTiden<T>(v: Varld, annan: (tx: Tx) => Promise<unknown>, skrivning: () => Promise<T>): Promise<T> {
  let svar!: Promise<T>;
  await medan(v.studio, annan, async () => {
    svar = skrivning();
    svar.catch(() => {});
    await iKo(v.admin);
  });
  return svar;
}

test('en annan dealers rörelse nekas, också när dealern har fått en person och på en rad som redan finns', async (t) => {
  const v = await start(t);
  const [frammande, ny] = [await egen(v, 201, KEDJAN, { dealerId: ANNAN_DOCKA }), await egen(v, 202, KEDJAN, { dealerId: ANNAN_DOCKA })];
  // Databasen godtar raden så länge ingen av de två dealrarna har en person, och prövar den aldrig igen.
  const { handling, mal, fran, till } = kortet(KEDJAN);
  await laggIn(v.admin, 'studio.clip_choices', {
    dealer_id: DOCKA, motion_id: frammande.id, motion_version: 1, sha256: 'c'.repeat(64), action: handling, seat: mal.plats ?? null, hand: mal.hand ?? null,
    card: mal.kort ?? null, direction: mal.riktning ?? null, start_anchor: fran, end_anchor: till, choice: 'variant',
  });
  const fore = await rader(v.admin);
  const nekas = async (nar: string): Promise<void> => {
    for (const val of ['forval', 'variant', 'bortvald', null] as const) {
      await assert.rejects(valj(v, { klipp: ny, revision: null, val }), SAKNAS, `${nar}, ny rad, ${val}`);
      await assert.rejects(valj(v, { klipp: frammande, revision: 1, val, beskrivning: `${PERSON.namn} ler` }), SAKNAS, `${nar}, raden finns, ${val}`);
    }
    assert.deepEqual(await rader(v.admin), fore, nar);
  };
  await nekas('före');
  await knyt(v.studio, ANNAN_DOCKA);
  await nekas('efter');
  // Dealern själv väljer den, och dockan väljer paketets.
  assert.equal((await valj(v, { klipp: ny, dealerId: ANNAN_DOCKA, revision: null, val: 'forval' })).utfall, 'sparat');
  assert.equal((await valj(v, { klipp: await paketets(v, 203, KEDJAN), revision: null, val: 'forval' })).utfall, 'sparat');
});

test('från att raderingen har börjat skrivs inget om personens dealrar, och efteråt finns ingen text kvar', async (t) => {
  const v = await start(t);
  await knyt(v.studio, DOCKA);
  const [klipp, annat, vinken] = [await paketets(v, 201, KEDJAN), await paketets(v, 202, { ...KEDJAN, handling: 'vinka' }), await egen(v, 203, KEDJAN, { dealerId: ANNAN_DOCKA })];
  const text = `${PERSON.namn} ler`;
  await valj(v, { klipp, revision: null, val: 'variant', slutord: 'provfigur-gamma', beskrivning: text, stamning: PERSON.namn });
  await skrivDirektiv(v, { kort: kortet(KEDJAN), beskrivning: text, stamning: PERSON.namn });
  await valj(v, { klipp: vinken, dealerId: ANNAN_DOCKA, revision: null, val: 'forval', beskrivning: 'Grannens' });
  const falten = { hurOfta: null, slutord: null, styrs: false, beskrivning: text, stamning: null };

  const nekas = async (kod: Personfelkod): Promise<void> => {
    const fore = await rader(v.admin);
    for (const val of ['forval', 'bortvald', null] as const) await assert.rejects(valj(v, { klipp, revision: 1, val, beskrivning: text }), personFel(kod), String(val));
    await assert.rejects(valj(v, { klipp: annat, revision: null, val: 'bortvald', beskrivning: text }), personFel(kod), 'ny rad');
    await assert.rejects(aterstall(v, [{ klipp, revision: 1, kort: kortet(KEDJAN), val: 'bortvald', ...falten }]), personFel(kod), 'Ångra');
    for (const lage of ['tillbakadragen', 'raderad'] as const) await assert.rejects(taBort(v, { klipp, revision: 1, lage }), personFel(kod), lage);
    const over = { dealerId: DOCKA, lista: PROVLISTAN, forslag: [{ klipp, revision: 1, till: { klipp: annat, revision: null } }] };
    await assert.rejects(gor(v.studio, (tx) => flyttaOverValen(tx, over)), personFel(kod), 'Flytta över valen');
    await assert.rejects(skrivDirektiv(v, { kort: kortet(KEDJAN), revision: 1, beskrivning: 'Något annat' }), personFel(kod), 'direktivet');
    await assert.rejects(skrivDirektiv(v, { kort: { ...kortet(KEDJAN), handling: PERSON.namn }, beskrivning: text }), personFel(kod), 'ett nytt direktiv');
    assert.deepEqual(await rader(v.admin), fore, kod);
  };
  // Skrivningen börjar före raderingen är sparad, väntar på personens lås och ser sedan läget.
  const { kvitto } = await raderingsfoljd(v.studio, PERSON.id);
  let jobbId = '';
  const borja = async (tx: Tx): Promise<void> => {
    ({ jobbId } = await borjaRadera(tx, { personId: PERSON.id, namn: PERSON.namn, kvitto, kontoId: KONTO, nu: NU }));
  };
  await assert.rejects(underTiden(v, borja, () => valj(v, { klipp, revision: 1, val: 'bortvald' })), personFel('person_raderas'));
  await nekas('person_raderas');

  await v.admin.query(
    "UPDATE studio.jobs SET status = 'running', attempts = 1, worker_id = 'arbetare-1', started_at = now(), heartbeat_at = now() WHERE id = $1", [jobbId],
  );
  assert.equal((await gor(v.arbetare, (tx) => korRadering(tx, { personId: PERSON.id, jobbId }))).klar, true);
  await nekas('raderad');
  const kvar = await rader(v.admin);
  assert.equal(kvar.length, 3);
  assert.ok(!kvar.some((rad) => /gamma/i.test(rad)), 'en text om personen är kvar');
  assert.ok(kvar.some((rad) => rad.includes('Grannens')));
});

test('två som flyttar till samma tomma kort samtidigt ger ett förval och en krock', async (t) => {
  const v = await start(t);
  const vinka = { ...KEDJAN, handling: 'vinka' };
  const klippen = [await egen(v, 201, vinka), await egen(v, 202, vinka)];
  const svaren = await Promise.allSettled(klippen.map((klipp) => valj(v, { klipp, revision: null, kort: kortet(KEDJAN), val: 'forval', visatForval: null })));
  const [nekade, sparade] = [svaren.filter((svar) => svar.status === 'rejected'), svaren.filter((svar) => svar.status === 'fulfilled')];
  assert.deepEqual([nekade.length, sparade.length], [1, 1]);
  assert.ok(INAKTUELL(nekade[0]!.reason));
  const [andrad] = andrade(sparade[0]!.value);
  assert.deepEqual(await valen(v), { [andrad!.efter.klipp.id]: 'forval' });
});

test('två som raderar samma klipp samtidigt ger en ändring, och den som väljer det under tiden får en krock', async (t) => {
  const v = await start(t);
  await laggInLista(v, []);
  const [klipp, variant] = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  await valj(v, { klipp, revision: null, val: 'forval' });
  const radera = (): Promise<Borttagen> => taBort(v, { klipp, revision: 1, lage: 'raderad', vantad: { slag: 'tar-over', klipp: variant } });
  const svaren = await Promise.all([radera(), radera()]);
  assert.deepEqual(svaren.map(({ utfall }) => utfall).sort(), ['oforandrat', 'sparat']);
  const sparat = svaren.find(({ utfall }) => utfall === 'sparat')!;
  assert.deepEqual(sparat.andrade.map(({ efter }) => [efter.klipp, efter.val, efter.revision]), [[klipp, 'variant', 2], [variant, 'forval', 2]]);
  assert.deepEqual(await valen(v), { [klipp.id]: 'variant', [variant.id]: 'forval' });

  // Valet väntar på raderingen och ser sedan vad den gjorde.
  const nasta = (tx: Tx): Promise<unknown> => taBortKlipp(
    tx, { dealerId: DOCKA, av: KONTO, klipp: variant, revision: 2, lage: 'raderad' }, { film: lasFilmen(v), kartan: (db) => lasKartan(v, db) },
  );
  await assert.rejects(underTiden(v, nasta, () => valj(v, { klipp: variant, revision: 2, val: 'variant' })), INAKTUELL);
});

test('får dealern sin person medan skrivningen väntar blir svaret inaktuell, och nästa försök går', async (t) => {
  const v = await start(t);
  const klipp = await paketets(v, 201, KEDJAN);
  const val = (): Promise<unknown> => valj(v, { klipp, revision: null, val: 'forval' });
  await assert.rejects(underTiden(v, (tx) => knyt(tx, DOCKA), val), INAKTUELL);
  const direktiv = (): Promise<unknown> => skrivDirektiv(v, { kort: kortet(KEDJAN), dealerId: ANNAN_DOCKA, beskrivning: 'Lugn' });
  await assert.rejects(underTiden(v, (tx) => knyt(tx, ANNAN_DOCKA), direktiv), INAKTUELL);
  assert.deepEqual(await rader(v.admin), []);
  await val();
  await direktiv();
  assert.deepEqual(await valen(v), { [klipp.id]: 'forval' });
});

test('skrivningen tar personens lås före dealerns, och väntar på båda', async (t) => {
  const v = await start(t);
  const klipp = await film(v, 201, KEDJAN);
  await knyt(v.studio, FILMDEALER);
  let svar: Promise<unknown> | undefined;
  await medan(v.studio, (tx) => taPersonlas(tx, PERSON.id, 'ensamt'), async () => {
    svar = valj(v, { klipp, revision: null, val: 'variant' });
    svar.catch(() => {});
    await iKo(v.admin);
    // Den som väntar på personen håller inte dealern.
    await transaktion(v.arbetare, (tx) => taDealerlas(tx, FILMDEALER, 'ensamt'), { granser: { satsMs: 60_000, lasMs: 1_000 } });
  });
  await svar;
  await underTiden(v, (tx) => taDealerlas(tx, FILMDEALER, 'delat'), () => valj(v, { klipp, revision: 1, val: 'forval' }));
  assert.deepEqual(await valen(v, FILMDEALER), { [klipp.id]: 'forval' });
});
