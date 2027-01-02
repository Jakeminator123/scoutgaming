// Studions rutter som beställer ett klipp från kartan, till uppladdningen.test.ts: samma databas, fillager och inloggningar. Inga egna
// prov. Listan och dockorna kommer ur provlistan.ts, spåren är de påhittade ur provpaket.ts, och personerna är påhittade. Vad jobbet
// räknar ut prövas i dealerworkern: här spelar provet dess roll genom att skriva raden som jobbet hade skrivit.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, registreraFil } from '@scout/grund-filer';
import { koa } from '@scout/grund-jobb';
import type { Rutt } from '@scout/grund-konton';
import { MATT } from '@scout/innehall-bord/matt';
import { bakmal } from '@scout/innehall-dockor/bakjobb';
import { laggTillBakad, skapaDealer } from '@scout/innehall-dockor/lagring';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { sparfil } from '@scout/innehall-rorelser/paket/lagret';
import { BORDETS_TIDER } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippkort } from '@scout/innehall-rorelsescheman/format';
import { frysSchema, lasDealernsRorelser, lasListansRorelser, taBortKlipp } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { fastId } from '@scout/innehall-scener/rader';
import { laggInRader, PROVETS_RADER } from '@scout/tjanster-dealerworker/jobb/dockan';
import { provpaket } from '../../provpaket.ts';
import type { Studion } from './mottagningen.ts';
import { laggInProvdealer, laggInProvlistan } from './provlistan.ts';

type Ref = { readonly id: string; readonly version: number };
type Fraga = { nyckel: string; dealerId: string; kort: Klippkort; satt: string; version: number; ur: Ref };
/** Det som uppladdningen.test.ts har öppet. `forbered` och `bestall` är det som rutten anropar, för avbrottet mellan dem. */
export type Bestallstudion = Omit<Studion, 'rutter'> & {
  rutter: Record<'PLAN' | 'BESTALL' | 'VALJ', Rutt>;
  forbered(fraga: Fraga, nu: Date): Promise<unknown>;
  bestall(tx: Tx, val: { fraga: Fraga; egen: null; kontoId: string; nu: Date }): Promise<unknown>;
  /** Lägger en fil i studions privata lager, och tar bort den därifrån. Raden i registret rörs inte. */
  laggUpp(fil: Fil, innehall: Uint8Array): Promise<void>;
  taBort(fil: Fil): Promise<void>;
  /** Kartan för en egen docka, som sidan i steg 3 läser den. */
  karta(dealerId: string): Promise<Karta>;
};
type Kartrad = { klipp: { id: string }; listans: string | null; fil: string | null; ofardig?: { jobb: Record<string, unknown> | null } };
type Karta = { rader: readonly Kartrad[]; egen?: { harDocka: boolean; telefon: string | null; vila: string | null; fardiga: number } };
/** Det som kartan säger om ett klipp: filen, och jobbet när klippet inte är färdigt. */
const paKartan = async (s: Bestallstudion, dealerId: string, rorelse: Ref): Promise<{ fil: string | null; jobb?: unknown; lage?: unknown }> => {
  const { fil, ofardig } = (await s.karta(dealerId)).rader.find(({ klipp }) => klipp.id === rorelse.id)!;
  return { fil, ...(ofardig && { jobb: ofardig.jobb?.id ?? null, lage: ofardig.jobb?.lage ?? null }) };
};
type Vem = Parameters<Studion['anropa']>[4];
type Utfall = [number, unknown];

const NEKAD: Utfall = [403, 'nekad'];
const SAKNAS: Utfall = [404, 'saknas'];
const INAKTUELL: Utfall = [409, 'inaktuell'];
const PAGAR: Utfall = [409, 'pagar_redan'];
const LISTAN = fastId('schema', 'standard-1');
/** Måtten som provdockans rörelser är gjorda med, som i provlistan.ts. */
const MATTEN = { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };

/** Provlistans kort, och tre som listan saknar. Plats 4 är bara för Räkna fram: där lägger det fallet en giv i listan, och den ligger kvar. */
const VILAN: Klippkort = { handling: 'vila', mal: {}, fran: 'A1', till: 'A1' };
const HEM: Klippkort = { handling: 'fran-skon', mal: {}, fran: 'A2.3', till: 'A1' };
const giv = (kort: number, plats = 4): Klippkort => ({ handling: 'ge-kort', mal: { plats, hand: 1, kort }, fran: 'A2.3', till: 'A2.3' });
const [GIVEN, HALET] = [giv(1), giv(2)];
/** Ett hål på en plats som ingen rörelse i listan går till, vilka fall som än har körts före. */
const UTAN_KALLA = giv(1, 2);
/** En mening som bara får stå i beställningens notering. */
const DIREKTIVET = 'Lägg kortet mjukt, säger Dolsk';

let antal = 0;
const nyDocka = (s: Bestallstudion, { klara, personId }: { klara: number; personId?: string }) =>
  laggInProvdealer(s.studions, { namn: `Provdocka Dolsk ${++antal}`, klara, ...(personId !== undefined && { personId }) });
const planera = (s: Bestallstudion, vem: Vem, kropp: unknown): Promise<Response> => s.anropa(s.rutter.PLAN, 'POST', 'bestallningar/plan', {}, vem, kropp);
const bestall = (s: Bestallstudion, vem: Vem, kropp: unknown): Promise<Response> => s.anropa(s.rutter.BESTALL, 'POST', 'bestallningar', {}, vem, kropp);
const valj = (s: Bestallstudion, kropp: unknown): Promise<Response> => s.anropa(s.rutter.VALJ, 'PUT', 'klippval', {}, 'scout', kropp);
const planen = async (s: Bestallstudion, dealerId: string, kort: Klippkort): Promise<Utfall> => s.svarade(await planera(s, 'scout', { dealerId, kort }));
const fragan = (dealerId: string, kort: Klippkort, satt: string, ur: Ref, andrat: Partial<Fraga> = {}): Fraga =>
  ({ nyckel: randomUUID(), dealerId, kort, satt, version: 1, ur: { id: ur.id, version: ur.version }, ...andrat });
/** Svaret på en beställning som gick igenom: numret och jobbets id, och inget annat. */
type Kvitto = { nummer: number; jobb: string };
async function bestalld(s: Bestallstudion, svaret: Response): Promise<Kvitto> {
  const [status, kropp] = await s.svarade(svaret);
  assert.equal(status, 200, JSON.stringify(kropp));
  const { nummer, jobb } = kropp as { nummer: number; jobb: { id: string } };
  assert.deepEqual(kropp, { utfall: 'bestalld', nummer, jobb: { id: jobb.id } });
  return { nummer, jobb: jobb.id };
}

const TABELLER = ['studio.orders', 'studio.jobs', 'studio.motions', 'studio.motion_versions', 'studio.motion_bakes', 'studio.assets', 'studio.clip_choices', 'identity.journal'];
/** Antalet rader och ett avtryck av dem, i varje tabell som en beställning kan röra. */
const allt = async (s: Bestallstudion): Promise<unknown> => (await s.admin.query(TABELLER.map((tabell) =>
  `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;
type Rad = Record<string, unknown>;
const bestallningarna = async (s: Bestallstudion, dealer: string): Promise<Rad[]> => (await s.admin.query<Rad>(
  `SELECT id, number AS nummer, request_key AS nyckel, method AS metod, recipe AS recept, note AS notering, person_id AS person, created_by AS vem
   FROM studio.orders WHERE dealer_id = $1 ORDER BY number`, [dealer])).rows;
const jobben = async (s: Bestallstudion, dealer: string): Promise<Rad[]> => (await s.admin.query<Rad>(
  `SELECT id, kind, target_key AS mal, payload, order_id AS bestallning, person_id AS person, status FROM studio.jobs WHERE starts_with(target_key, $1) ORDER BY created_at, id`,
  [`dealer/${dealer}/`])).rows;
const egna = async (s: Bestallstudion, dealer: string): Promise<Rad[]> => (await s.admin.query<Rad>(
  `SELECT m.id, m.action AS handling, m.seat AS plats, m.hand, m.card AS kort, v.asset_id AS fil, v.derived_motion_id AS ur, a.person_id AS person
   FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id JOIN studio.assets a ON a.id = v.asset_id WHERE m.dealer_id = $1 ORDER BY m.id`, [dealer])).rows;
/** Som dealerworkern när jobbet slutar. Med `fardig` skrivs också raden för rörelsen som jobbet gjorde. */
async function avsluta(s: Bestallstudion, jobb: string, lage: 'succeeded' | 'failed' | 'cancelled', fardig?: { dealerId: string; rorelse: Ref }): Promise<void> {
  if (fardig) {
    const { rows: [fil] } = await s.admin.query<{ person: string | null }>('SELECT person_id AS person FROM studio.dealers WHERE id = $1', [fardig.dealerId]);
    const filId = await s.registrera('rorelser', fil!.person);
    await s.admin.query("UPDATE studio.assets SET content_type = 'application/gzip' WHERE id = $1", [filId]);
    await transaktion(s.studions, (tx) => laggTillBakad(tx, { dealerId: fardig.dealerId, version: 1, rorelser: [{ ...fardig.rorelse, filId, rad: MATTEN }] }));
  }
  await s.admin.query('UPDATE studio.jobs SET status = $2, finished_at = now() WHERE id = $1', [jobb, lage]);
}
/** Inget i tabellen bär meningen eller namnet. */
const utanDolsk = async (s: Bestallstudion, ...uttryck: string[]): Promise<void> => {
  for (const ett of uttryck) assert.deepEqual((await s.admin.query(`SELECT FROM ${ett} LIKE '%Dolsk%'`)).rows, [], ett);
};

/** Varje konto utan rätten får samma nej från båda rutterna, för en känd och en okänd dealer, och inget läses eller ändras. */
export async function provaBestallarkonton(s: Bestallstudion): Promise<void> {
  const [, , hem] = await laggInProvlistan(s.studions);
  const { id } = await nyDocka(s, { klara: 2 });
  const fore = await allt(s);
  const kroppar = (dealerId: string) => [{ dealerId, kort: HEM }, { dealerId, kort: VILAN }, fragan(dealerId, HEM, 'gor-klar', hem!), { dealerId }];
  for (const [vem, nej] of [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ] as [Vem, Utfall][]) {
    for (const anrop of [planera, bestall]) {
      const svaret = await anrop(s, vem, kroppar(id)[0]);
      assert.deepEqual(await s.svarade(svaret.clone()), nej, `${vem}`);
      const hela = await s.heltSvar(svaret);
      for (const dealer of [id, randomUUID(), 'inget-id']) {
        for (const kropp of kroppar(dealer)) assert.deepEqual(await s.heltSvar(await anrop(s, vem, kropp)), hela, `${vem} ${dealer}`);
      }
    }
  }
  assert.deepEqual(await allt(s), fore);

  // En trasig kropp nekas innan något läses, och säger inte vad som stod i den.
  const ratt = fragan(id, HEM, 'gor-klar', hem!);
  for (const fel of [
    {}, { ...ratt, notering: DIREKTIVET }, { ...ratt, satt: 'ladda-upp-rorelse' }, { ...ratt, satt: 'docka-filmad' }, { ...ratt, nyckel: 'en-nyckel' }, { ...ratt, version: 0 },
    { ...ratt, ur: { id: hem!.id } }, { ...ratt, kort: { ...HEM, direktiv: DIREKTIVET } }, { ...ratt, kort: { ...HEM, mal: { hand: 2 } } },
  ]) assert.deepEqual(await s.svarade(await bestall(s, 'scout', fel)), [422, 'ogiltigt'], JSON.stringify(fel));
  for (const fel of [{}, { dealerId: id }, { dealerId: id, kort: HEM, satt: 'gor-klar' }]) assert.deepEqual(await s.svarade(await planera(s, 'scout', fel)), [422, 'ogiltigt'], JSON.stringify(fel));
  assert.deepEqual(await allt(s), fore);

  // Utvecklaren har rätten, och beställningen bär hennes konto.
  const { jobb } = await bestalld(s, await bestall(s, 'utvecklare', ratt));
  const { rows: [konto] } = await s.admin.query<{ id: string }>("SELECT account_id AS id FROM identity.account_logins WHERE name_key = 'utvecklare-prov'");
  assert.deepEqual((await bestallningarna(s, id)).map(({ vem }) => vem), [konto!.id]);
  assert.deepEqual((await jobben(s, id)).map(({ id: jobbets }) => jobbets), [jobb]);
}

/** Gör klar: planen, två tryck, samma nyckel med annat innehåll, det som redan är färdigt, det som inte finns och ett klipp som redan görs. */
export async function provaGorKlar(s: Bestallstudion): Promise<void> {
  const [vila, tillSkon, hem] = await laggInProvlistan(s.studions) as [Ref, Ref, Ref];
  const { id } = await nyDocka(s, { klara: 2 });
  // Direktivet står på kortet. Rutan skickar det aldrig: servern läser det själv.
  assert.equal((await valj(s, { slag: 'direktiv', dealerId: id, kort: HEM, beskrivning: DIREKTIVET, stamning: null, lugn: false, revision: null })).status, 200);
  const fore = await allt(s);
  const gorKlar = { satt: 'gor-klar', ur: hem };
  assert.deepEqual(await planen(s, id, HEM), [200, { version: 1, vagar: [gorKlar], stangda: [], gors: false }]);
  // Ett kort vars rörelse är färdig är inget hål, och ett som listan saknar har inget att räkna ur.
  assert.deepEqual(await planen(s, id, VILAN), [200, { version: 1, vagar: [], stangda: [], gors: false }]);
  assert.deepEqual(await planen(s, id, UTAN_KALLA), [200, {
    version: 1, vagar: [], stangda: [{ vag: 'rakna-fram', skal: 'ingen-kalla' }, { vag: 'ladda-upp-rorelse', skal: 'kommer-senare' }], gors: false,
  }]);
  // Kartan säger detsamma: det som är färdigt har sin fil, och det andra har ingen och inget jobb. Vilan är den som dockan står i.
  const kartan = await s.karta(id);
  const vilfil = kartan.rader.find(({ klipp }) => klipp.id === vila.id)!.fil;
  assert.match(vilfil ?? '', /^[0-9a-f-]{36}$/);
  assert.deepEqual(kartan.egen, { harDocka: true, telefon: kartan.egen!.telefon, vila: vilfil, fardiga: 2 });
  assert.match(kartan.egen!.telefon ?? '', /^[0-9a-f-]{36}$/);
  assert.deepEqual([await paKartan(s, id, vila), await paKartan(s, id, hem)], [{ fil: vilfil }, { fil: null, jobb: null, lage: null }]);
  assert.deepEqual(await allt(s), fore, 'planen och kartan skriver inget');

  // Det som inte finns nekas innan något sparas. Ett hål startar aldrig något, inte heller när rutten anropas direkt.
  const okand = await s.heltSvar(await bestall(s, 'scout', fragan(randomUUID(), HEM, 'gor-klar', hem)));
  assert.equal(okand.status, 404);
  const [film, utanVersion, urBruk] = [randomUUID(), randomUUID(), (await nyDocka(s, { klara: 2 })).id];
  for (const [dealer, slag] of [[film, 'film'], [utanVersion, 'docka']] as const) {
    await transaktion(s.studions, (tx) => skapaDealer(tx, { id: dealer, namn: `Provdealer Dolsk ${++antal}`, slag, person: null, agare: 'scout' }));
  }
  await s.admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [urBruk]);
  const utan = await allt(s);
  for (const [vad, dealer] of Object.entries({ film, utanVersion, urBruk })) {
    assert.deepEqual(await s.heltSvar(await bestall(s, 'scout', fragan(dealer, HEM, 'gor-klar', hem))), okand, vad);
  }
  for (const [vad, dealer] of Object.entries({ film, urBruk })) assert.deepEqual(await s.svarade(await planera(s, 'scout', { dealerId: dealer, kort: HEM })), SAKNAS, vad);
  // En docka utan version har inget att göra klart, och kartan säger att dockan saknas i stället för att klippen inte är färdiga.
  const utanDocka = await s.karta(utanVersion);
  // Listan kan ha fått en rörelse till av ett annat fall i filen.
  const iListan = (await lasListansRorelser(s.studions, LISTAN)).length;
  assert.deepEqual([utanDocka.egen, utanDocka.rader.length, utanDocka.rader.filter(({ fil, ofardig }) => fil !== null || ofardig)], [{ harDocka: false, telefon: null, vila: null, fardiga: 0 }, iListan, []]);
  assert.deepEqual(await planen(s, utanVersion, HEM), [200, {
    version: null, vagar: [], stangda: ['gor-klar', 'rakna-fram', 'ladda-upp-rorelse'].map((vag) => ({ vag, skal: 'gar-inte-att-gora' })), gors: false,
  }]);
  for (const [vad, fel] of Object.entries({
    'rörelsen ligger på ett annat kort': fragan(id, HEM, 'gor-klar', tillSkon), 'ett hål': fragan(id, UTAN_KALLA, 'gor-klar', hem),
    'en okänd rörelse': fragan(id, HEM, 'gor-klar', { id: randomUUID(), version: 1 }), 'en annan version av rörelsen': fragan(id, HEM, 'gor-klar', { ...hem, version: 2 }),
  })) assert.deepEqual(await s.svarade(await bestall(s, 'scout', fel)), SAKNAS, vad);
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(id, UTAN_KALLA, 'rakna-fram', hem))), INAKTUELL, 'ett hål utan källa');
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(id, HEM, 'gor-klar', hem, { version: 2 }))), INAKTUELL, 'en version som dockan inte har');
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(id, VILAN, 'gor-klar', vila))), [200, { utfall: 'klar' }], 'redan färdig');
  assert.deepEqual(await allt(s), utan);

  // Två samtidiga tryck, och ett tredje efteråt: en beställning och ett jobb.
  const fraga = fragan(id, HEM, 'gor-klar', hem);
  const [ett, tva] = await Promise.all([bestall(s, 'scout', fraga), bestall(s, 'scout', fraga)].map(async (svaret) => bestalld(s, await svaret))) as [Kvitto, Kvitto];
  assert.deepEqual(tva, ett);
  const efter = await allt(s);
  assert.deepEqual(await bestalld(s, await bestall(s, 'scout', fraga)), ett);
  assert.deepEqual(await allt(s), efter);
  const [bestallning] = await bestallningarna(s, id);
  assert.deepEqual(await bestallningarna(s, id), [{
    id: bestallning!.id, nummer: ett.nummer, nyckel: fraga.nyckel, metod: 'gor-klar', notering: DIREKTIVET, person: null, vem: s.kontoId,
    recept: { rorelse: hem.id, rorelseversion: 1, version: 1, ur: hem.id, urversion: 1, handling: 'fran-skon', plats: null, hand: null, kort: null, riktning: null, ankare: ['A2.3', 'A1'] },
  }]);
  const jobbet = { id: ett.jobb, kind: 'baka-rorelser', mal: bakmal({ dealer: id, version: 1 }), payload: { dealer: id, version: 1, rorelser: [hem.id] }, bestallning: bestallning!.id, person: null };
  assert.deepEqual(await jobben(s, id), [{ ...jobbet, status: 'queued' }]);
  assert.deepEqual(await planen(s, id, HEM), [200, { version: 1, vagar: [gorKlar], stangda: [], gors: true }]);
  // Kartan visar jobbet vid klippet, med samma fält som rutten för ett jobb och inget om målet, personen eller kontot.
  assert.deepEqual(await paKartan(s, id, hem), { fil: null, jobb: ett.jobb, lage: 'queued' });
  assert.deepEqual(Object.keys((await s.karta(id)).rader.find(({ klipp }) => klipp.id === hem.id)!.ofardig!.jobb!).toSorted(),
    ['avbryts', 'fel', 'framsteg', 'id', 'lage', 'skapad', 'slut', 'typ']);

  // Samma nyckel med annat innehåll, eller från ett annat konto, nekas. En annan nyckel på samma kort får veta att klippet redan görs.
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', { ...fraga, version: 2 })), [409, 'annan_bestallning']);
  assert.deepEqual(await s.svarade(await bestall(s, 'utvecklare', fraga)), [409, 'annan_bestallning']);
  const igen = fragan(id, HEM, 'gor-klar', hem);
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', igen)), PAGAR);
  assert.deepEqual(await allt(s), efter, 'av den andra beställningen finns inget kvar');

  // Jobbet gick inte. Nyckeln som fick beställningen är då förbrukad: fliken kan ha den kvar efter ett tappat svar, och den får aldrig
  // det gamla jobbet tillbaka som om klippet gjordes. Inget köas heller för den: en beställning har ett enda jobb.
  await avsluta(s, ett.jobb, 'failed');
  const slut = await allt(s);
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', fraga)), INAKTUELL);
  assert.deepEqual(await allt(s), slut);
  // Samma ruta går att skicka igen, med samma nyckel som fick nejet medan klippet gjordes.
  const nytt = await bestalld(s, await bestall(s, 'scout', igen));
  assert.notEqual(nytt.jobb, ett.jobb);
  assert.deepEqual((await jobben(s, id)).map(({ id: jobb, status }) => [jobb, status]), [[ett.jobb, 'failed'], [nytt.jobb, 'queued']]);
  // När jobbet är klart är rörelsen färdig. Samma nyckel en gång till får veta det, och inget nytt köas.
  await avsluta(s, nytt.jobb, 'succeeded', { dealerId: id, rorelse: hem });
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', igen)), [200, { utfall: 'klar' }]);
  assert.deepEqual(await planen(s, id, HEM), [200, { version: 1, vagar: [], stangda: [], gors: false }]);
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(id, HEM, 'gor-klar', hem))), [200, { utfall: 'klar' }]);

  // Medan hela listan görs för en annan docka får en beställning samma ärliga svar, och går igenom efteråt.
  const { id: upptagen } = await nyDocka(s, { klara: 2 });
  const hela = { dealer: upptagen, version: 1, rorelser: [] };
  const { jobb: { id: gorAllt } } = await transaktion(s.studions, (tx) =>
    koa(tx, { typ: 'baka-rorelser', payload: hela, bestallning: null, mal: bakmal(hela), person: null, efter: null, skapadAv: s.kontoId, nu: new Date() }));
  const vantar = fragan(upptagen, HEM, 'gor-klar', hem);
  const under = await allt(s);
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', vantar)), PAGAR);
  assert.deepEqual(await allt(s), under);
  await avsluta(s, gorAllt, 'cancelled');
  await bestalld(s, await bestall(s, 'scout', vantar));

  // Meningen står bara i noteringen: aldrig i receptet, jobbet eller journalen.
  await utanDolsk(s, 'studio.orders o WHERE o.recipe::text', 'studio.jobs j WHERE j::text', 'identity.journal j WHERE j::text');
  for (const dealer of [id, upptagen]) assert.deepEqual(await s.journalen(dealer, 'dealer'), [], 'beställningen bär kontot, inte journalen');
}

/** En docka som visar en person kräver grinden och personens ja, under låsen, och svaret bär aldrig namnet. */
export async function provaBestallarperson(s: Bestallstudion): Promise<void> {
  const [, , hem] = await laggInProvlistan(s.studions) as [Ref, Ref, Ref];
  const personer = [await s.nyPerson(), await s.nyPerson(), await s.nyPerson(), await s.nyPerson()] as const;
  const [med, tillbaka, raderas, sen] = personer;
  for (const [nr, { id }] of personer.entries()) await s.admin.query('UPDATE studio.persons SET label = $2 WHERE id = $1', [id, `Provperson Dolsk ${nr}`]);
  const [docka, utanJa, pavag, neutral] = [
    await nyDocka(s, { klara: 2, personId: med.id }), await nyDocka(s, { klara: 2, personId: tillbaka.id }), await nyDocka(s, { klara: 2, personId: raderas.id }), await nyDocka(s, { klara: 2 }),
  ];
  await s.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [tillbaka.id]);
  await s.radera({ id: raderas.id, namn: 'Provperson Dolsk 2' });
  const fraga = (dealer: string) => fragan(dealer, HEM, 'gor-klar', hem);
  const okand = await s.heltSvar(await bestall(s, 'scout', fraga(randomUUID())));

  const fore = await allt(s);
  // Med stängd grind är nejet detsamma vare sig ja:et gäller eller inte, också för planen.
  for (const { id } of [docka, utanJa]) {
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', fraga(id))), NEKAD);
    assert.deepEqual(await planen(s, id, HEM), NEKAD);
  }
  const svaren: Response[] = [];
  const mitt = fraga(docka.id);
  await s.medOppenGrind(async () => {
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', fraga(utanJa.id))), [409, 'samtycke_saknas']);
    assert.deepEqual(await s.heltSvar(await bestall(s, 'scout', fraga(pavag.id))), okand, 'personen raderas');
  });
  assert.deepEqual(await allt(s), fore);

  // Dockan får sin person just efter den första läsningen. Grinden prövas då en gång till, under låsen.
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
    return s.bestall(genom, { fraga: fraga(neutral.id), egen: null, kontoId: s.kontoId, nu: new Date() });
  }), { kod: 'nekad' });
  assert.deepEqual([await jobben(s, neutral.id), await bestallningarna(s, neutral.id)], [[], []]);

  await s.medOppenGrind(async () => {
    svaren.push(await planera(s, 'scout', { dealerId: docka.id, kort: HEM }));
    for (let gang = 0; gang < 2; gang++) svaren.push(await bestall(s, 'scout', mitt));
  });
  const [ett, tva] = [await bestalld(s, svaren[1]!.clone()), await bestalld(s, svaren[2]!.clone())];
  assert.deepEqual(tva, ett);
  assert.deepEqual((await jobben(s, docka.id)).map(({ id, person }) => [id, person]), [[ett.jobb, med.id]], 'jobbet bär personen');
  assert.deepEqual((await bestallningarna(s, docka.id)).map(({ person }) => person), [med.id], 'beställningen bär personen');
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', mitt)), NEKAD, 'grinden stängs igen');
  for (const svaret of svaren) assert.doesNotMatch(JSON.stringify(await s.heltSvar(svaret)), /Dolsk/);
  await utanDolsk(s, 'identity.journal t WHERE t::text', 'studio.jobs t WHERE t::text', 'studio.orders t WHERE t.person_id IS NOT NULL AND t::text');
}

/** Raden för given, ur dealerworkerns påhittade rader. */
const GIVENS_RAD = PROVETS_RADER.find(({ handling }) => handling === 'ge-kort')!;

/** Listan får given till plats 4. Svaret är givens rörelse. En gång till ändrar inget: raden ligger kvar i listan efter fallet. */
async function laggInGiven(s: Bestallstudion): Promise<Ref> {
  const finns = await lasListansRorelser(s.studions, LISTAN);
  const redan = finns.find(({ rad }) => rad?.handling === 'ge-kort');
  const ref = redan ?? await transaktion(s.studions, async (tx) => {
    await laggInRader(tx, [{ rad: GIVENS_RAD, handbyte: 17 }]);
    // Andra fall i filen har egna givar till samma plats, med andra versioner av ankarna.
    const { rows: [ny] } = await tx.query<{ id: string }>(
      `SELECT m.id FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id
       WHERE m.dealer_id IS NULL AND m.action = 'ge-kort' AND m.seat = 4 AND m.card = 1 AND v.start_anchor_version = $1 AND v.frames = $2`,
      [GIVENS_RAD.fran.version, GIVENS_RAD.rutor]);
    const rorelse = { id: ny!.id, version: 1 };
    await frysSchema(tx, {
      id: LISTAN, version: 2, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
      rader: [...finns.map(({ id, version, rad }) => ({ rad: rad!, rorelse: { id, version } })), { rad: GIVENS_RAD, rorelse }],
    });
    return rorelse;
  });
  return { id: ref.id, version: ref.version };
}

/**
 * Spåren till given, i lagret eller inte. Utgångsläget läses, så att fallet går att köra om: har en tidigare körning lämnat filerna
 * tas de bort ur lagret, och raderna i registret står kvar.
 */
async function stallSparen(s: Bestallstudion, iLagret: boolean): Promise<void> {
  const filmer = new Set(GIVENS_RAD.kedja.map(({ avtryck }) => avtryck));
  for (const { film, innehall } of provpaket()) {
    if (!filmer.has(film)) continue;
    const fil = sparfil(KVITTO, film, innehall);
    const { rows: { length: finns } } = await s.admin.query('SELECT FROM studio.assets WHERE id = $1', [fil.id]);
    if (!iLagret) {
      if (finns > 0) await s.taBort(fil);
      continue;
    }
    if (finns === 0) await transaktion(s.studions, (tx) => registreraFil(tx, fil));
    await s.laggUpp(fil, innehall);
  }
}

/**
 * Räkna fram: utan spår går det inte, med spår blir det en beställning, en rörelse och ett jobb, ett avbrott går att köra om, två
 * nycklar på samma kort ger ett jobb, och rörelsen går inte att välja förrän den är färdig. Spåren är påhittade.
 *
 * Fallet går att köra om och i vilken ordning som helst bland fallen som har listan inlagd: det har plats 4 för sig, läser om given
 * redan står i listan och börjar med att ta spåren ur lagret. Det lämnar given i listan och spåren i lagret.
 */
export async function provaRaknaFram(s: Bestallstudion): Promise<void> {
  await laggInProvlistan(s.studions);
  const person = await s.nyPerson();
  await s.admin.query('UPDATE studio.persons SET label = $2 WHERE id = $1', [person.id, 'Provperson Dolsk R']);
  const given = await laggInGiven(s);
  await stallSparen(s, false);
  const { id } = await nyDocka(s, { klara: 3, personId: person.id });
  const { id: annan } = await nyDocka(s, { klara: 3 });
  const uppladdning = { vag: 'ladda-upp-rorelse', skal: 'kommer-senare' };
  const fraga = fragan(id, HALET, 'rakna-fram', given);
  const svaren: Response[] = [];

  await s.medOppenGrind(async () => {
    // Utan spår i lagret vet ingen om källan når, och då blir det inget.
    const fore = await allt(s);
    assert.deepEqual(await planen(s, id, HALET), [200, { version: 1, vagar: [], stangda: [{ vag: 'rakna-fram', skal: 'sparen-saknas' }, uppladdning], gors: false }]);
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', fraga)), INAKTUELL);
    assert.deepEqual(await allt(s), fore);

    await stallSparen(s, true);
    const medSpar = await allt(s);
    svaren.push(await planera(s, 'scout', { dealerId: id, kort: HALET }));
    assert.deepEqual(await s.svarade(svaren[0]!.clone()), [200, { version: 1, vagar: [{ satt: 'rakna-fram', ur: given }], stangda: [uppladdning], gors: false }]);
    // Given som listan har är ingen egen rörelse: den görs klar, inte fram.
    assert.deepEqual(await planen(s, id, GIVEN), [200, { version: 1, vagar: [{ satt: 'gor-klar', ur: given }], stangda: [], gors: false }]);
    assert.deepEqual(await allt(s), medSpar, 'planen skriver inget');
    // Fel källa, eller en version som dockan inte har, ger inget.
    for (const fel of [{ ...fraga, ur: { id: randomUUID(), version: 1 } }, { ...fraga, version: 2 }]) assert.deepEqual(await s.svarade(await bestall(s, 'scout', fel)), INAKTUELL);
    assert.deepEqual(await allt(s), medSpar);

    // Ett avbrott efter filen: raden och filen finns, med personens märke, men ingen beställning, rörelse eller jobb. En andra flik
    // hinner lika långt med sin egen nyckel.
    const tvaan = fragan(id, HALET, 'rakna-fram', given);
    for (const en of [fraga, tvaan, fraga]) await s.forbered(en, new Date());
    const { rows: filer } = await s.admin.query<{ person: string | null }>(
      "SELECT person_id AS person FROM studio.assets WHERE kind = 'rorelser' AND content_type = 'application/json' AND person_id = $1", [person.id]);
    assert.deepEqual(filer, [{ person: person.id }, { person: person.id }], 'en fil per nyckel, med personens märke');
    assert.deepEqual([await bestallningarna(s, id), await jobben(s, id), await egna(s, id)], [[], [], []]);

    // Samma nyckel körs om, två gånger samtidigt: en beställning, en rörelse och ett jobb.
    const [ett, tva] = await Promise.all([bestall(s, 'scout', fraga), bestall(s, 'scout', fraga)].map(async (svaret) => {
      svaren.push((await svaret).clone());
      return bestalld(s, await svaret);
    })) as [Kvitto, Kvitto];
    assert.deepEqual(tva, ett);
    const efter = await allt(s);
    assert.deepEqual(await bestalld(s, await bestall(s, 'scout', fraga)), ett);
    assert.deepEqual(await allt(s), efter);
    const [rorelse] = await egna(s, id);
    assert.deepEqual(await egna(s, id), [{ id: rorelse!.id, handling: 'ge-kort', plats: 4, hand: 1, kort: 2, fil: rorelse!.fil, ur: given.id, person: person.id }]);
    const [bestallning] = await bestallningarna(s, id);
    assert.deepEqual(await bestallningarna(s, id), [{
      id: bestallning!.id, nummer: ett.nummer, nyckel: fraga.nyckel, metod: 'rakna-fram', notering: null, person: person.id, vem: s.kontoId,
      recept: {
        rorelse: rorelse!.id, rorelseversion: 1, version: 1, ur: given.id, urversion: 1, handling: 'ge-kort', plats: 4, hand: 1, kort: 2, riktning: null, ankare: ['A2.3', 'A2.3'],
      },
    }]);
    assert.deepEqual(await jobben(s, id), [{
      id: ett.jobb, kind: 'baka-rorelser', mal: bakmal({ dealer: id, version: 1 }), payload: { dealer: id, version: 1, rorelser: [rorelse!.id] },
      bestallning: bestallning!.id, person: person.id, status: 'queued',
    }]);

    // Den andra fliken: kortet görs redan. Av den finns bara filens rad kvar, med personens märke.
    svaren.push(await bestall(s, 'scout', tvaan));
    assert.deepEqual(await s.svarade(svaren.at(-1)!.clone()), PAGAR);
    assert.deepEqual(await allt(s), efter);
    const egen = { id: rorelse!.id as string, version: 1 };
    assert.deepEqual(await planen(s, id, HALET), [200, { version: 1, vagar: [{ satt: 'gor-klar', ur: egen }], stangda: [], gors: true }]);
    // Kartan visar klippet som ett som görs, av just det jobbet, och utan fil att spela.
    assert.deepEqual(await paKartan(s, id, egen), { fil: null, jobb: ett.jobb, lage: 'queued' });
    assert.equal((await s.karta(id)).rader.find(({ klipp }) => klipp.id === egen.id)!.listans, null);

    // Rörelsen syns på kortet som ny, men går inte att välja förrän den är färdig. Att välja bort går alltid.
    const kortet = async () => (await lasDealernsRorelser(s.studions, { dealerId: id, lista: (await lasDockansLista(s.studions))!.lista })).find(({ klipp }) => klipp.id === egen.id)!;
    assert.deepEqual([(await kortet()).granskning, (await kortet()).kort], ['ny', HALET]);
    const klipp = { slag: 'rorelse', ...egen };
    for (const val of ['forval', 'variant']) assert.deepEqual(await s.svarade(await valj(s, { slag: 'val', dealerId: id, klipp, val, revision: null })), INAKTUELL, val);
    assert.deepEqual(await s.svarade(await valj(s, { slag: 'flytt', dealerId: id, klipp, kort: HALET, val: 'forval', revision: null })), INAKTUELL, 'flytt');
    assert.deepEqual(await allt(s), efter);
    assert.equal((await valj(s, { slag: 'val', dealerId: id, klipp, val: 'bortvald', revision: null })).status, 200);
    const bortvald = await kortet();
    assert.equal((await valj(s, { slag: 'val', dealerId: id, klipp, val: null, revision: bortvald.rad!.revision })).status, 200);

    // En annan dealer når aldrig rörelsen, varken för att göra den klar eller för att välja den.
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(annan, HALET, 'gor-klar', egen))), SAKNAS);
    assert.deepEqual(await planen(s, annan, HALET), [200, { version: 1, vagar: [{ satt: 'rakna-fram', ur: given }], stangda: [uppladdning], gors: false }]);

    // Jobbet blir klart: kortet är inget hål, och klippet går att välja.
    await avsluta(s, ett.jobb, 'succeeded', { dealerId: id, rorelse: egen });
    assert.deepEqual(await planen(s, id, HALET), [200, { version: 1, vagar: [], stangda: [], gors: false }]);
    const fardig = await paKartan(s, id, egen);
    assert.match(fardig.fil ?? '', /^[0-9a-f-]{36}$/);
    assert.deepEqual(fardig, { fil: fardig.fil }, 'färdigt: filen finns, och inget jobb visas');
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(id, HALET, 'rakna-fram', given))), INAKTUELL, 'kortet har redan en rörelse');
    assert.equal((await valj(s, { slag: 'val', dealerId: id, klipp, val: 'forval', revision: (await kortet()).rad?.revision ?? null })).status, 200);
    assert.equal((await kortet()).val, 'forval');

    // Ett kort som spelet inte har finns inte, i någon av rutterna, och inget räknas eller sparas för det.
    const forePahittat = await allt(s);
    for (const kort of [50, 100]) {
      assert.deepEqual(await planen(s, annan, giv(kort)), SAKNAS, `planen för kort ${kort}`);
      for (const satt of ['rakna-fram', 'gor-klar']) assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(annan, giv(kort), satt, given))), SAKNAS, `${satt} kort ${kort}`);
    }
    assert.deepEqual(await allt(s), forePahittat);

    // Den andra dockan räknar fram samma kort, och jobbet går inte. Nyckeln är då förbrukad.
    const andras = fragan(annan, HALET, 'rakna-fram', given);
    const forsok = await bestalld(s, await bestall(s, 'scout', andras));
    const [hennes] = await egna(s, annan);
    const eget = { id: hennes!.id as string, version: 1 };
    await avsluta(s, forsok.jobb, 'failed');
    assert.deepEqual(await paKartan(s, annan, eget), { fil: null, jobb: forsok.jobb, lage: 'failed' });
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', andras)), INAKTUELL);
    // Hela listans jobb gör aldrig ett eget klipp. Kartan visar det vid listans rörelser, och det egna klippet behåller sitt Gick inte.
    const hela = { dealer: annan, version: 1, rorelser: [] };
    const { jobb: { id: gorAllt } } = await transaktion(s.studions, (tx) =>
      koa(tx, { typ: 'baka-rorelser', payload: hela, bestallning: null, mal: bakmal(hela), person: null, efter: null, skapadAv: s.kontoId, nu: new Date() }));
    assert.deepEqual([await paKartan(s, annan, eget), await paKartan(s, annan, given)],
      [{ fil: null, jobb: forsok.jobb, lage: 'failed' }, { fil: null, jobb: gorAllt, lage: 'queued' }]);
    await avsluta(s, gorAllt, 'cancelled');

    // Klippet raderas hos dealern. Kortet är ett hål igen: det raderade går inte att göra klart, och kortet går att räkna fram på nytt.
    const { lista } = (await lasDockansLista(s.studions))!;
    await transaktion(s.studions, (tx) => taBortKlipp(tx, { dealerId: annan, klipp: { slag: 'rorelse', ...eget }, revision: null, lage: 'raderad', av: s.kontoId }, {
      film: async () => null, kartan: (db) => lasDealernsRorelser(db, { dealerId: annan, lista }),
    }));
    assert.deepEqual(await planen(s, annan, HALET), [200, { version: 1, vagar: [{ satt: 'rakna-fram', ur: given }], stangda: [uppladdning], gors: false }]);
    const utanKlippet = await allt(s);
    assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(annan, HALET, 'gor-klar', eget))), SAKNAS, 'ett raderat klipp görs aldrig klart');
    assert.deepEqual(await allt(s), utanKlippet);
    const nytt = await bestalld(s, await bestall(s, 'scout', fragan(annan, HALET, 'rakna-fram', given)));
    assert.notEqual(nytt.jobb, forsok.jobb);
    assert.deepEqual((await egna(s, annan)).map(({ id: rorelsen }) => rorelsen === eget.id).toSorted(), [false, true], 'en ny rörelse bredvid den raderade');
  });

  // Med stängd grind nekas en docka med en person, och inget svar bär hennes namn.
  assert.deepEqual(await s.svarade(await bestall(s, 'scout', fragan(id, HALET, 'rakna-fram', given))), NEKAD);
  for (const svaret of svaren) assert.doesNotMatch(JSON.stringify(await s.heltSvar(svaret)), /Dolsk/);
  await utanDolsk(s, 'identity.journal t WHERE t::text', 'studio.jobs t WHERE t::text', 'studio.orders t WHERE t.person_id IS NOT NULL AND t::text', 'studio.motions t WHERE t::text');
}
