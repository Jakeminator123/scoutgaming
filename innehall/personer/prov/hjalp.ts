// Hjälp till proven: två påhittade personer med samtycke, dealer och filer, byggda genom mappens egna dörrar där det går.
// Person B är grannen. Det som inte hör till personen läggs in som admin. Namnen är påhittade och kan inte vara någons.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { type Databaspool, type Fragare, Lagringsfel, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, filsokvag, kvarAttRadera, markeraRaderad, registreraFil, type Slag } from '@scout/grund-filer';
import { type Hamtat, hamta, type Jobbtyp } from '@scout/grund-jobb';
import { nyProvdatabas, type Provdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { PersonFel, type Personfelkod } from '../fel.ts';
import { borjaRadera, korRadering, lamnaSamtycke, type Raderingslage, raderingsfoljd, skapaPerson } from '../lagring.ts';

export { NU };
export const KONTO = ID.konton.scout;
export const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
export const efter = (sekunder: number): Date => new Date(NU.getTime() + sekunder * 1000);

export const A = { id: nyttId(301), namn: 'Provfigur Ålfa', bevis: nyttId(311), dealer: nyttId(321), docka: nyttId(331), dator: nyttId(341) };
export const B = { id: nyttId(302), namn: 'Provfigur Bäta', bevis: nyttId(312), dealer: nyttId(322), docka: nyttId(332), dator: nyttId(342) };
export type Person = typeof A;

export type Varld = Pick<Provdatabas, 'admin' | 'som'> & { readonly studio: Databaspool; readonly arbetare: Databaspool };

export async function laggIn(fragare: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await fragare.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}
/** Kopierar raderna i urvalet, med några värden utbytta. */
export const kopiera = (fragare: Fragare, tabell: string, urval: string, andrat: Rad): Promise<unknown> =>
  fragare.query(`INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM ${tabell} r WHERE ${urval}`, [JSON.stringify(andrat)]);

const TYP: Partial<Record<Slag, string>> = {
  personer: 'application/pdf', dockor: 'model/gltf-binary', rorelser: 'application/json', scener: 'image/webp', filmklipp: 'video/mp4',
};
/** En fil i registret. Med person är den privat och bär märket. Svaret är dess id. */
export async function nyFil(pool: Databaspool, id: string, slag: Slag, personId: string | null, store: Fil['store'] = 'blob'): Promise<string> {
  const sha256 = createHash('sha256').update(id).digest('hex');
  const contentType = TYP[slag]!;
  const path = filsokvag(slag, id, sha256, contentType);
  await transaktion(pool, (tx) => registreraFil(tx, { id, slag, store, sha256, bytes: 4, contentType, personId, path }));
  return id;
}
const FORSTA_DOCKAN = "r.version = 1 AND r.dealer_id = (SELECT id FROM studio.dealers WHERE slug = 'dealer-1')";
/** En dealer med ett privat original och en publik variant. Utan person är originalet omärkt. */
export async function nyDealer(pool: Databaspool, { dealer, docka, dator }: Pick<Person, 'dealer' | 'docka' | 'dator'>, personId: string | null): Promise<void> {
  await laggIn(pool, 'studio.dealers', { id: dealer, slug: `dealer-${dealer.slice(-4)}`, label: 'Provdealer', person_id: personId });
  await nyFil(pool, docka, 'dockor', personId);
  await nyFil(pool, dator, 'dockor', null, 'public');
  await kopiera(pool, 'studio.dealer_versions', FORSTA_DOCKAN, {
    dealer_id: dealer, source_asset_id: docka, play_desktop_asset_id: dator, play_mobile_asset_id: null,
  });
}
/** En egen rörelse hos en dealer, med sitt spår. */
export async function nyRorelse(pool: Databaspool, id: string, dealerId: string, spar: string): Promise<void> {
  await laggIn(pool, 'studio.motions', { id, slug: `rorelse-${id.slice(-4)}`, label: 'Provrörelse', action: 'vinka', dealer_id: dealerId });
  await kopiera(pool, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')", { motion_id: id, asset_id: spar });
}
/** En bakning till dealern, gjord ur rörelsen. */
export const nyBakning = (pool: Databaspool, dealerId: string, rorelse: string, fil: string): Promise<unknown> =>
  kopiera(pool, 'studio.motion_bakes', `${FORSTA_DOCKAN.replace('r.version', 'r.dealer_version')} AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')`,
    { dealer_id: dealerId, motion_id: rorelse, asset_id: fil });

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
export const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });
export const skapa = (pool: Databaspool, { id, namn }: Pick<Person, 'id' | 'namn'>): Promise<{ id: string; ny: boolean }> =>
  gor(pool, (tx) => skapaPerson(tx, { id, namn, kontoId: KONTO, nu: NU }));
/** Ett ja till att bygga och visa, med personens egen bevisfil. */
export const JA = { samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', kontoId: KONTO, nu: NU } as const;
export const sagJa = (
  pool: Databaspool, p: Person, andrat: Partial<Parameters<typeof lamnaSamtycke>[1]> = {},
): Promise<{ samtyckeId: string; ny: boolean }> => gor(pool, (tx) => lamnaSamtycke(tx, { ...JA, personId: p.id, bevisFilId: p.bevis, ...andrat }));

export type Raderingsval = Parameters<typeof borjaRadera>[1];
/** Trycket på Radera. Utan ett eget kvitto är det kvittot som rutan visar just nu. */
export async function radera(pool: Databaspool, p: Person, andrat: Partial<Raderingsval> = {}): Promise<{ jobbId: string; ny: boolean }> {
  const kvitto = andrat.kvitto ?? (await raderingsfoljd(pool, p.id)).kvitto;
  return gor(pool, (tx) => borjaRadera(tx, { personId: p.id, namn: p.namn, kontoId: KONTO, nu: NU, ...andrat, kvitto }));
}

/** Dealerworkerns steg: hämta jobbet, köra ett varv och ta filerna ur lagret mellan två varv. Här finns inget fillager. */
export async function ta(arbetare: Databaspool, typ: Jobbtyp, namn = 'arbetare-1'): Promise<Hamtat> {
  const hamtat = await hamta(arbetare, { typer: [typ], arbetare: namn, nu: NU });
  assert.ok(hamtat, `inget jobb av typen ${typ} gick att hämta`);
  return hamtat;
}
export const kor = (arbetare: Databaspool, { id }: Person, jobbId: string): Promise<Raderingslage> =>
  gor(arbetare, (tx) => korRadering(tx, { personId: id, jobbId }));
/** Svaret är filerna som togs. */
export async function taFilerna(arbetare: Databaspool, p: Person): Promise<string[]> {
  const filer = await kvarAttRadera(arbetare, { personId: p.id });
  for (const { id } of filer) await gor(arbetare, (tx) => markeraRaderad(tx, id, NU));
  return filer.map(({ id }) => id).sort();
}

/** Fixturen, och person A och B utan samtycke men med var sin bevisfil. */
export async function medPersoner(t: TestContext): Promise<Varld> {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const studio = som('studio');
  for (const p of [A, B]) {
    await skapa(studio, p);
    await nyFil(admin, p.bevis, 'personer', p.id);
  }
  return { admin, som, studio, arbetare: som('dealerworker') };
}
/** Dessutom ett samtycke som gäller och en dealer var. */
export async function medDealrar(t: TestContext): Promise<Varld> {
  const v = await medPersoner(t);
  for (const p of [A, B]) {
    await sagJa(v.studio, p);
    await nyDealer(v.admin, p, p.id);
  }
  return v;
}

/** Jämför koden och fältet, aldrig texten. */
export const personFel = (kod: Personfelkod, falt?: string) => (fel: unknown): boolean => {
  assert.ok(fel instanceof PersonFel, String(fel));
  assert.deepEqual([fel.kod, fel.falt], [kod, falt]);
  return true;
};
/** Ett säkert fel ur en annan mapp. */
export const felkod = (kod: string) => (fel: unknown): boolean => {
  assert.ok(fel instanceof SakertFel, String(fel));
  assert.equal(fel.kod, kod);
  return true;
};
/** Databasens nej, när det har gått genom mappens kod. */
export const databasNej = (sqlstate: string, regel?: string) => (fel: unknown): boolean => {
  assert.ok(fel instanceof Lagringsfel, String(fel));
  assert.deepEqual([fel.cause, fel.regel], [sqlstate, regel]);
  return true;
};

const TABELLER = ['persons', 'person_consents', 'assets', 'dealers', 'jobs', 'orders', 'motions'] as const;
/** Alla rader i studions tabeller om en person, som text. Jämförs före och efter, så att ingen annan rad ändras obemärkt. */
export async function rader(admin: Fragare): Promise<string[]> {
  const alla: string[] = [];
  for (const tabell of TABELLER) {
    const { rows } = await admin.query<{ rad: string }>(`SELECT to_jsonb(r)::text AS rad FROM studio.${tabell} r ORDER BY 1`);
    alla.push(...rows.map(({ rad }) => `${tabell} ${rad}`));
  }
  return alla;
}

/** Håller arbetets transaktion öppen medan resten körs, och sparar den sedan. */
export async function medan(pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>, sedan: (slapp: () => void) => Promise<void>): Promise<void> {
  const [inne, slut] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const haller = gor(pool, async (tx) => {
    await arbete(tx);
    inne.resolve();
    await slut.promise;
  });
  try {
    await Promise.race([inne.promise, haller]);
    await sedan(slut.resolve);
  } finally {
    slut.resolve();
    await haller;
  }
}
/** Arbetet står i kö på ett lås och ger upp efter 200 ms. */
export const vantar = (pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>, vad: string): Promise<void> =>
  assert.rejects(transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 200 } }), { code: '55P03' }, vad);
/** Arbetet får sina lås nästan direkt. */
export const ledigt = (pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>): Promise<unknown> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 1_000 } });
/** Tills någon, eller så många, i den här databasen står i kö på ett lås. */
export async function iKo(admin: Fragare, antal = 1): Promise<void> {
  const sql = 'SELECT DISTINCT l.pid FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.datname = current_database()';
  for (const slut = Date.now() + 30_000; (await admin.query(sql)).rows.length < antal; await vila(20)) {
    assert.ok(Date.now() < slut, 'ingen väntade på låset');
  }
}
