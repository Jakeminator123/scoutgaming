// Studions rutt som köar jobbet för en dockas rörelser, till uppladdningen.test.ts: samma databas, fillager och inloggningar. Inga egna
// prov. Listan och dockorna kommer ur provlistan.ts, och personerna är påhittade. Vad jobbet räknar ut prövas i dealerworkern.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as vila } from 'node:timers/promises';
import { transaktion, type Tx } from '@scout/grund-databas';
import { koa } from '@scout/grund-jobb';
import type { Rutt } from '@scout/grund-konton';
import { bakmal } from '@scout/innehall-dockor/bakjobb';
import { skapaDealer, sparaDockversion } from '@scout/innehall-dockor/lagring';
import type { Studion } from './mottagningen.ts';
import { laggInProvdealer, laggInProvlistan } from './provlistan.ts';

/** Det som uppladdningen.test.ts har öppet. `koa` är det som rutten anropar, för det som bara syns mitt i en transaktion. */
export type Rorelsestudion = Omit<Studion, 'rutter'> & {
  rutter: Record<'GORKLAR' | 'AVBRYT', Rutt>;
  koa(tx: Tx, val: { dealerId: string; kontoId: string; nu: Date }): Promise<unknown>;
};
type Vem = Parameters<Studion['anropa']>[4];
type Utfall = [number, unknown];

const NEKAD: Utfall = [403, 'nekad'];
const INAKTUELL: Utfall = [409, 'inaktuell'];

let antal = 0;
const nyDocka = (s: Rorelsestudion, { klara = 1, personId }: { klara?: number; personId?: string } = {}) =>
  laggInProvdealer(s.studions, { namn: `Provdocka Dolsk ${++antal}`, klara, ...(personId !== undefined && { personId }) });
const gorKlara = (s: Rorelsestudion, vem: Vem, id: string, kropp: unknown = {}): Promise<Response> =>
  s.anropa(s.rutter.GORKLAR, 'POST', `dealrar/${id}/gor-klara`, { id }, vem, kropp);
const nejet = async (s: Rorelsestudion, id: string): Promise<Utfall> => s.svarade(await gorKlara(s, 'scout', id));
/** Jobbets id, ur ett svar som inte bär något annat. */
async function jobbet(s: Rorelsestudion, svaret: Response): Promise<string> {
  const [status, kropp] = await s.svarade(svaret);
  assert.equal(status, 200, JSON.stringify(kropp));
  const { jobb } = kropp as { jobb: { id: string } };
  assert.deepEqual(kropp, { jobb: { id: jobb.id } });
  return jobb.id;
}
const jobben = async (s: Rorelsestudion, dealer: string): Promise<unknown[]> => (await s.admin.query(
  'SELECT id, kind, target_key AS mal, payload, person_id AS person, created_by AS vem, status FROM studio.jobs WHERE starts_with(target_key, $1) ORDER BY created_at, id', [`dealer/${dealer}/`])).rows;
/** Raden som jobbet för hela listan har. */
const raden = (id: string, dealer: string, vem: string, andrat: object = {}) =>
  ({ id, kind: 'baka-rorelser', mal: `dealer/${dealer}/version/1`, payload: { dealer, version: 1, rorelser: [] }, person: null, vem, status: 'queued', ...andrat });
/** Som dealerworkern när jobbet slutar. */
const avsluta = (s: Rorelsestudion, id: string, lage: 'succeeded' | 'cancelled'): Promise<unknown> =>
  s.admin.query('UPDATE studio.jobs SET status = $2, finished_at = now() WHERE id = $1', [id, lage]);

/** Det som inte går nekas innan något köas. Körs först: innan listan är inlagd är den tom. */
export async function provaDetSomInteGar(s: Rorelsestudion): Promise<void> {
  const docka = await nyDocka(s, { klara: 0 });
  const innan = await s.sparat();
  assert.deepEqual(await nejet(s, docka.id), INAKTUELL, 'listan är tom');
  assert.deepEqual(await s.sparat(), innan);
  await laggInProvlistan(s.studions);

  const [underkand, utanTung, urBruk] = [await nyDocka(s), await nyDocka(s), await nyDocka(s)];
  const [film, utanVersion] = [randomUUID(), randomUUID()];
  for (const [id, slag] of [[film, 'film'], [utanVersion, 'docka']] as const) {
    await transaktion(s.studions, (tx) => skapaDealer(tx, { id, namn: `Provdealer ${++antal}`, slag, person: null, agare: 'scout' }));
  }
  await s.admin.query("UPDATE studio.dealer_versions SET review = 'rejected', reviewed_by = $2, reviewed_at = now() WHERE dealer_id = $1", [underkand.id, s.kontoId]);
  await s.admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [urBruk.id]);
  // Den senaste versionen saknar tung fil. Att den förra har en hjälper inte.
  const { rows: [rigg] } = await s.admin.query<{ id: string }>('SELECT rig_id AS id FROM studio.dealer_versions WHERE dealer_id = $1', [utanTung.id]);
  const [dator, telefon] = [await s.registrera('dockor', null), await s.registrera('dockor', null)];
  await transaktion(s.studions, (tx) => sparaDockversion(tx, {
    dealerId: utanTung.id, version: 2, riggId: rigg!.id, kalla: null, dator, telefon, kallhojdMm: 1750,
    rad: { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' },
  }));

  const fore = await s.sparat();
  for (const [vad, { id }] of Object.entries({ underkand, utanTung })) assert.deepEqual(await nejet(s, id), INAKTUELL, vad);
  const okand = await s.heltSvar(await gorKlara(s, 'scout', randomUUID()));
  assert.equal(okand.status, 404);
  for (const [vad, id] of Object.entries({ film, utanVersion, urBruk: urBruk.id, felForm: 'inget-id' })) {
    assert.deepEqual(await s.heltSvar(await gorKlara(s, 'scout', id)), okand, vad);
  }
  for (const fel of [{ version: 1 }, { rorelser: [] }, { dealer: docka.id }]) assert.deepEqual(await s.svarade(await gorKlara(s, 'scout', docka.id, fel)), [422, 'ogiltigt'], JSON.stringify(fel));
  assert.deepEqual(await s.sparat(), fore);
  // Samma docka med listan inlagd. Annars hade nejen ovan kunnat bero på något annat.
  await jobbet(s, await gorKlara(s, 'scout', docka.id));
}

/** Varje konto utan rätten får samma nej, för en känd och en okänd dealer, och inget ändras. */
export async function provaGorklarsKonton(s: Rorelsestudion): Promise<void> {
  await laggInProvlistan(s.studions);
  const { id } = await nyDocka(s);
  const fore = await s.sparat();
  for (const [vem, nej] of [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ] as [Vem, Utfall][]) {
    const svaret = await gorKlara(s, vem, id);
    assert.deepEqual(await s.svarade(svaret.clone()), nej, `${vem}`);
    const hela = await s.heltSvar(svaret);
    for (const dealer of [id, randomUUID(), 'inget-id']) {
      for (const kropp of [{}, { version: 1 }]) assert.deepEqual(await s.heltSvar(await gorKlara(s, vem, dealer, kropp)), hela, `${vem} ${dealer}`);
    }
  }
  assert.deepEqual(await s.sparat(), fore);

  const jobb = await jobbet(s, await gorKlara(s, 'utvecklare', id));
  const { rows: [konto] } = await s.admin.query<{ id: string }>("SELECT account_id AS id FROM identity.account_logins WHERE name_key = 'utvecklare-prov'");
  assert.deepEqual(await jobben(s, id), [raden(jobb, id, konto!.id)], 'jobbet bär kontot');
}

/**
 * Håller dealerns lås medan trycken görs, tills så många står i kö på det, och gör sedan `under` på samma anslutning innan de släpps
 * fram. Då har alla läst dockan en gång och möts alltid på samma ställe.
 */
async function medDealernsLas(s: Rorelsestudion, dealer: string, tryck: number, under: string): Promise<Response[]> {
  const haller = await s.admin.connect();
  try {
    await haller.query('BEGIN');
    await haller.query('SELECT pg_advisory_xact_lock(11, hashtext($1))', [dealer]);
    const gjorda = Promise.all(Array.from({ length: tryck }, () => gorKlara(s, 'scout', dealer)));
    for (const slut = Date.now() + 2_500; ; await vila(10)) {
      const { rows: { length } } = await s.admin.query(
        `SELECT FROM pg_locks WHERE locktype = 'advisory' AND classid = 11 AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
      if (length === tryck) break;
      assert.ok(Date.now() < slut, `${length} i kö, inte ${tryck}`);
    }
    await haller.query(under, [dealer]);
    await haller.query('COMMIT');
    return await gjorda;
  } finally {
    // Efter COMMIT gör den inget.
    await haller.query('ROLLBACK');
    haller.release();
  }
}
/** Dockans andra version, med samma filer som den första. */
const VERSION_2 = `INSERT INTO studio.dealer_versions (dealer_id, version, rig_id, source_asset_id, play_desktop_asset_id, play_mobile_asset_id, source_height_mm,
    hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version)
  SELECT dealer_id, 2, rig_id, source_asset_id, play_desktop_asset_id, play_mobile_asset_id, source_height_mm,
    hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version FROM studio.dealer_versions WHERE dealer_id = $1 AND version = 1`;

/** Dubbla tryck ger ett jobb. Ett nytt görs först när det förra har slutat, och aldrig medan något annat görs för samma version. */
export async function provaGorklarsTryck(s: Rorelsestudion): Promise<void> {
  const vald = (await laggInProvlistan(s.studions))[0]!.id;
  const { id } = await nyDocka(s);
  const tryck = async (): Promise<string> => jobbet(s, await gorKlara(s, 'scout', id));
  const [forsta, andra] = await Promise.all([tryck(), tryck()]);
  assert.equal(andra, forsta);
  const rad = (jobb: string, andrat: object = {}) => raden(jobb, id, s.kontoId, andrat);
  /** Som godkännandet, i sin egen transaktion: ett nej är ett svar och fäller inget. */
  const direkt = (): Promise<unknown> => transaktion(s.studions, (tx) => s.koa(tx, { dealerId: id, kontoId: s.kontoId, nu: new Date() }));
  assert.deepEqual(await jobben(s, id), [rad(forsta)]);
  const ettTryck = await s.sparat();
  assert.equal(await tryck(), forsta);
  assert.equal(await jobbet(s, await gorKlara(s, 'utvecklare', id.toUpperCase())), forsta, 'en annan flik och ett annat konto får samma jobb');
  assert.deepEqual(await s.sparat(), ettTryck);

  assert.deepEqual(await s.svarade(await s.anropa(s.rutter.AVBRYT, 'POST', `jobb/${forsta}/avbryt`, { id: forsta }, 'scout', {})), [200, { utfall: 'begart' }]);
  const avbryts = await s.sparat();
  assert.deepEqual([await nejet(s, id), await direkt()], [[409, 'avbryts'], { utfall: 'avbryts' }]);
  assert.deepEqual(await s.sparat(), avbryts);
  await avsluta(s, forsta, 'cancelled');
  const nasta = await tryck();
  assert.notEqual(nasta, forsta);
  await avsluta(s, nasta, 'succeeded');
  const sist = await tryck();
  assert.notEqual(sist, nasta, 'Gör om efter ett klart jobb');
  await avsluta(s, sist, 'succeeded');
  assert.deepEqual(await jobben(s, id), [rad(forsta, { status: 'cancelled' }), rad(nasta, { status: 'succeeded' }), rad(sist, { status: 'succeeded' })]);

  // Bara en av rörelserna görs om. Det ser aldrig ut som hela listan.
  const enda = { dealer: id, version: 1, rorelser: [vald] };
  await transaktion(s.studions, (tx) => koa(tx, { typ: 'baka-rorelser', payload: enda, bestallning: null, mal: bakmal(enda), person: null, efter: null, skapadAv: s.kontoId, nu: new Date() }));
  const pagar = await s.sparat();
  assert.deepEqual([await nejet(s, id), await direkt()], [[409, 'pagar_redan'], { utfall: 'pagar_redan' }]);
  assert.deepEqual(await s.sparat(), pagar);

  // En ny version sparas medan två tryck väntar på dealerns lås. Båda får jobbet för den, och ingen den gamla.
  const { id: vaxer } = await nyDocka(s);
  const [ett, tva] = await Promise.all((await medDealernsLas(s, vaxer, 2, VERSION_2)).map((svaret) => jobbet(s, svaret)));
  assert.equal(tva, ett);
  assert.deepEqual(await jobben(s, vaxer), [raden(ett!, vaxer, s.kontoId, { mal: `dealer/${vaxer}/version/2`, payload: { dealer: vaxer, version: 2, rorelser: [] } })]);

  // Har dealern raderat en av rörelserna görs bara de andra, och två tryck ger fortfarande ett jobb. Är alla raderade köas inget.
  const { id: utan } = await nyDocka(s);
  const radera = (rorelse: string): Promise<unknown> => s.admin.query(
    `INSERT INTO studio.clip_choices (dealer_id, motion_id, motion_version, sha256, choice, removed_at, removed_by) VALUES ($1, $2, 1, repeat('ab', 32), 'bortvald', now(), $3)`, [utan, rorelse, s.kontoId]);
  const kvar = (await laggInProvlistan(s.studions)).map((rorelse) => rorelse.id).filter((rorelse) => rorelse !== vald).sort();
  await radera(vald);
  const deAndra = await jobbet(s, await gorKlara(s, 'scout', utan));
  assert.equal(await jobbet(s, await gorKlara(s, 'scout', utan)), deAndra);
  const utanRaderad = [raden(deAndra, utan, s.kontoId, { payload: { dealer: utan, version: 1, rorelser: kvar } })];
  assert.deepEqual(await jobben(s, utan), utanRaderad);
  await avsluta(s, deAndra, 'succeeded');
  for (const rorelse of kvar) await radera(rorelse);
  assert.deepEqual(await nejet(s, utan), INAKTUELL);
  assert.equal((await jobben(s, utan)).length, 1);
  for (const dealer of [id, vaxer, utan]) assert.deepEqual(await s.journalen(dealer, 'dealer'), [], 'jobbet bär kontot, inte journalen');
}

/** En docka som visar en person kräver grinden och personens ja, och jobbet bär personen. Namnet står aldrig i ett svar eller ett jobb. */
export async function provaGorklarsPerson(s: Rorelsestudion): Promise<void> {
  await laggInProvlistan(s.studions);
  const personer = [await s.nyPerson(), await s.nyPerson(), await s.nyPerson(), await s.nyPerson()] as const;
  const [med, tillbaka, raderas, sen] = personer;
  for (const [nr, { id }] of personer.entries()) await s.admin.query('UPDATE studio.persons SET label = $2 WHERE id = $1', [id, `Provperson Dolsk ${nr}`]);
  const [docka, utanJa, pavag, neutral] = [await nyDocka(s, { personId: med.id }), await nyDocka(s, { personId: tillbaka.id }), await nyDocka(s, { personId: raderas.id }), await nyDocka(s)];
  await s.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [tillbaka.id]);
  await s.radera({ id: raderas.id, namn: 'Provperson Dolsk 2' });
  const okand = await s.heltSvar(await gorKlara(s, 'scout', randomUUID()));

  const fore = await s.sparat();
  // Med stängd grind är nejet detsamma vare sig ja:et gäller eller inte.
  for (const { id } of [docka, utanJa]) assert.deepEqual(await nejet(s, id), NEKAD);
  const svaren: Response[] = [];
  await s.medOppenGrind(async () => {
    assert.deepEqual(await nejet(s, utanJa.id), [409, 'samtycke_saknas']);
    assert.deepEqual(await s.heltSvar(await gorKlara(s, 'scout', pavag.id)), okand, 'personen raderas');
  });
  assert.deepEqual(await s.sparat(), fore);

  // Dockan får sin person just efter den första läsningen. Grinden prövas då en gång till.
  await assert.rejects(transaktion(s.studions, (tx) => {
    let last = false;
    const genom = { lage: tx.lage, async query(sql: string, varden?: readonly unknown[]) {
      const svar = await tx.query(sql, varden);
      if (!last) {
        last = true;
        await s.admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [neutral.id, sen.id]);
      }
      return svar;
    } } as Tx;
    return s.koa(genom, { dealerId: neutral.id, kontoId: s.kontoId, nu: new Date() });
  }), { kod: 'nekad' });
  assert.deepEqual(await jobben(s, neutral.id), []);

  await s.medOppenGrind(async () => {
    for (let gang = 0; gang < 2; gang++) svaren.push(await gorKlara(s, 'scout', docka.id));
  });
  const [jobb, igen] = [await jobbet(s, svaren[0]!.clone()), await jobbet(s, svaren[1]!.clone())];
  assert.equal(igen, jobb);
  assert.deepEqual(await jobben(s, docka.id), [raden(jobb, docka.id, s.kontoId, { person: med.id })]);
  assert.deepEqual(await nejet(s, docka.id), NEKAD, 'grinden stängs igen');
  for (const svaret of svaren) assert.doesNotMatch(JSON.stringify(await s.heltSvar(svaret)), /Dolsk/);
  for (const tabell of ['identity.journal', 'studio.jobs']) assert.deepEqual((await s.admin.query(`SELECT FROM ${tabell} t WHERE t::text LIKE '%Dolsk%'`)).rows, [], tabell);
}
