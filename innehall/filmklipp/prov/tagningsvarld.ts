// Världen som proven av tagningarna delar: två filmdealrar, filerna och rollernas riktiga rättigheter. Det som inte hör till dörrarna
// läggs in med superanvändaren.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Las, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { sparaSnitt, sparaStillbilder, sparaTagning } from '../lagring.ts';
import type { Snitt, Tagningsuppgift } from '../tagning.ts';

/** Bokstaven gör att inget id är fixturens. */
export const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
export const [DEALER, ANNAN, DOCKA] = [nyttId(701), nyttId(702), nyttId(703)];
export const [FILM, FILM_2, DOCKFILM, BILD_1, BILD_2, PUBLIK, BORTA, FEL_SLAG] = [711, 712, 713, 714, 715, 716, 717, 718].map(nyttId) as [
  string, string, string, string, string, string, string, string];
export const BESTALLNING = { egen: nyttId(721), annans: nyttId(722) };
export const OKAND = nyttId(799);
export const av = ID.konton.scout;

export const UPPGIFT: Tagningsuppgift = {
  metod: 'filmad-person', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor: 200, bilderPerSekund: 24,
  bild: { bredd: 1920, hojd: 1080 }, kort: 'syns-inte', gront: { form: 1, kolumner: 2, rader: 1, farger: [0, 177, 64, 3, 180, 66] },
};
export const KOPT: Tagningsuppgift = { ...UPPGIFT, metod: 'genererad-dockfilm', kvalitet: 'prov', kort: 'syns', gront: null };
export const NY: Parameters<typeof sparaTagning>[1] = { dealerId: DEALER, bestallningId: null, original: FILM, bearbetad: null, uppgift: UPPGIFT, av };

export const snittet = (sista: number): Snitt => ({
  form: 1,
  led: [{
    handling: 'ge-kort', plats: 4, hand: 1, kort: 1, riktning: null, forsta: 0, sista, fran: { namn: 'A1', version: 'v1' },
    till: { namn: 'A1', version: 'v1' }, rorelse: null, knutar: [],
  }],
});

export async function laggIn(pool: Las, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}
export const nyFil = (pool: Databaspool, id: string, andrat: Rad = {}): Promise<void> =>
  laggIn(pool, 'studio.assets', {
    id, kind: 'filmklipp', store: 'blob', path: `prov/film/${id}.mp4`, sha256: 'ab'.repeat(32), bytes: 1, content_type: 'video/mp4', ...andrat,
  });

/** Två filmdealrar med var sin beställning, en docka och filerna. */
export async function laggInVarld(admin: Databaspool): Promise<void> {
  await laggInFixtur(admin);
  for (const [id, kind] of [[DEALER, 'film'], [ANNAN, 'film'], [DOCKA, 'docka']] as const) {
    await laggIn(admin, 'studio.dealers', { id, kind, slug: `provdealer-${id.slice(-3)}`, label: 'Provdealer' });
  }
  for (const [id, dealer] of [[BESTALLNING.egen, DEALER], [BESTALLNING.annans, ANNAN]] as const) {
    await laggIn(admin, 'studio.orders', {
      id, request_key: id, dealer_id: dealer, method: 'filma-docka', recipe: '{}', plan_hash: 'ab'.repeat(32), created_by: av,
    });
  }
  for (const id of [FILM, FILM_2, DOCKFILM, BILD_1, BILD_2]) await nyFil(admin, id);
  await nyFil(admin, PUBLIK, { store: 'public' });
  await nyFil(admin, BORTA, { delete_requested_at: new Date() });
  await nyFil(admin, FEL_SLAG, { kind: 'scener' });
}

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
export const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

export async function varld(t: TestContext) {
  const { pool: admin, som } = await nyPglite(t);
  await laggInVarld(admin);
  const [studio, arbetare] = [som('studio'), som('dealerworker')];
  return {
    admin, studio,
    tagning: (andrat: Partial<typeof NY> = {}) => gor(arbetare, (tx) => sparaTagning(tx, { ...NY, ...andrat })),
    bilder: (tagningId: string, ...bilder: readonly (readonly [ruta: number, filId: string])[]) =>
      gor(arbetare, (tx) => sparaStillbilder(tx, { tagningId, bilder: bilder.map(([ruta, filId]) => ({ ruta, filId })) })),
    snitt: (tagningId: string, version: number, snitt = snittet(20), pool = studio) => gor(pool, (tx) => sparaSnitt(tx, { tagningId, version, snitt, av })),
    arbetare,
  };
}

/** Koden, och att felet inte bär något värde. */
export const nekas = (arbete: Promise<unknown>, kod: string, vad?: string): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad ?? ''} ${String(fel)}`);
    assert.equal(fel.kod, kod, vad);
    assert.equal(fel.message, kod, vad);
    return true;
  }, vad);

/** Den första är gjord men inte sparad när den andra börjar. Att den andra väntar läses i databasens låskö, aldrig med en paus. */
export async function samtidigt<T>(admin: Databaspool, pool: Databaspool, forst: (tx: Tx) => Promise<T>, sedan: (tx: Tx) => Promise<T>) {
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forsta = gor(pool, async (tx) => {
    const svar = await forst(tx);
    gjort.resolve();
    await grind.promise;
    return svar;
  });
  await Promise.race([gjort.promise, forsta]);
  const andra = gor(pool, sedan);
  andra.catch(() => undefined);
  const sql = "SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  for (const slut = Date.now() + 30_000; (await admin.query(sql)).rows.length !== 1; await vanta(10)) {
    assert.ok(Date.now() < slut, 'den andra skulle vänta på den första');
  }
  grind.resolve();
  return Promise.allSettled([forsta, andra]);
}
