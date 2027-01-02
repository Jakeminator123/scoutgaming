// Filmklippets uppgift ur databasen, som rollen studio. Raderna läggs in med superanvändaren.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { lasDealernsFilmer, lasDealernsFilmklipp, lasFilmdealers, lasFilmuppgift } from '../lagring.ts';
import { somUppgift } from '../uppgift.ts';
import { KLIPP } from './provklipp.ts';

/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const [DEALER, ANNAN] = [nyttId(701), nyttId(702)];
const FILM = nyttId(711);
const AVTRYCK = 'ab'.repeat(32);
const BESTALLNING = { egen: nyttId(721), annans: nyttId(722) };

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}

/** Samma klipp som KLIPP, hos den första dealern och utan beställning. */
const nyttKlipp = (pool: Databaspool, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(pool, 'studio.film_clips', {
    id: nyttId(nr), dealer_id: DEALER, action: KLIPP.handling, seat: KLIPP.plats, hand: KLIPP.hand, card: KLIPP.kort, direction: KLIPP.riktning,
    start_anchor: KLIPP.fran.namn, start_anchor_version: KLIPP.fran.version, end_anchor: KLIPP.till.namn, end_anchor_version: KLIPP.till.version,
    method: KLIPP.metod, frames: KLIPP.rutor, fps: KLIPP.bilderPerSekund, camera: KLIPP.kamera, table_shape: KLIPP.bordsform, crop: '{}',
    transparency: KLIPP.genomskinlighet, generation: KLIPP.generation, film_asset_id: FILM, rights: KLIPP.rattighet, ...andrat,
  });

/** Två filmdealrar med var sin beställning, och en film. */
async function medDealrar(t: TestContext): Promise<{ pool: Databaspool; studio: Databaspool }> {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggIn(pool, 'studio.assets', {
    id: FILM, kind: 'filmklipp', store: 'blob', path: 'prov/film/klipp.mp4', sha256: AVTRYCK, bytes: 1, content_type: 'video/mp4',
  });
  for (const [dealer, order] of [[DEALER, BESTALLNING.egen], [ANNAN, BESTALLNING.annans]] as const) {
    await laggIn(pool, 'studio.dealers', { id: dealer, kind: 'film', slug: `filmdealer-${dealer.slice(-3)}`, label: 'Filmdealer' });
    await laggIn(pool, 'studio.orders', {
      id: order, request_key: order, dealer_id: dealer, method: 'filma-docka', recipe: '{}', plan_hash: AVTRYCK, created_by: ID.konton.scout,
    });
  }
  return { pool, studio: som('studio') };
}

test('klippet ger sin uppgift och filmens avtryck, med eller utan en egen beställning', async (t) => {
  const { pool, studio } = await medDealrar(t);
  await nyttKlipp(pool, 731);
  await nyttKlipp(pool, 732, {
    order_id: BESTALLNING.egen, seat: null, hand: null, card: null, direction: 'ut', end_anchor: 'A1', end_anchor_version: 'v2', rights: 'blocked',
  });
  assert.deepEqual(await lasFilmuppgift(studio, { id: nyttId(731), dealerId: DEALER }), {
    uppgift: somUppgift(KLIPP), avtryck: AVTRYCK, underkant: false, kanSpelas: true,
  });
  assert.deepEqual(await lasFilmuppgift(studio, { id: nyttId(732), dealerId: DEALER }), {
    uppgift: somUppgift({ ...KLIPP, plats: null, hand: null, kort: null, riktning: 'ut', till: { namn: 'A1', version: 'v2' }, rattighet: 'blocked' }),
    avtryck: AVTRYCK, underkant: false, kanSpelas: false,
  });
});

test('ett klipp som är underkänt, spärrat eller har en annan kamera eller bordsform än versionen kan inte spelas, som på kartan', async (t) => {
  const { pool, studio } = await medDealrar(t);
  const granskat = { reviewed_by: ID.konton.scout, reviewed_at: new Date() };
  const klippen: Readonly<Record<number, Rad>> = {
    731: {}, 732: { review: 'approved', ...granskat }, 733: { review: 'rejected', ...granskat }, 734: { rights: 'blocked' }, 735: { camera: 'kamera-9' },
    736: { table_shape: 'ett annat bord' },
  };
  for (const [nr, andrat] of Object.entries(klippen)) {
    await nyttKlipp(pool, Number(nr), andrat);
    await laggIn(pool, 'studio.clip_choices', {
      dealer_id: DEALER, clip_id: nyttId(Number(nr)), sha256: AVTRYCK, action: KLIPP.handling, seat: KLIPP.plats, hand: KLIPP.hand, card: KLIPP.kort, direction: KLIPP.riktning,
      start_anchor: KLIPP.fran.namn, end_anchor: KLIPP.till.namn, choice: 'variant',
    });
  }
  /** Klippen som kan spelas. Kartan ska visa just dem som valda, utom ett spärrat, som den inte har. */
  const spelbara = async (): Promise<number[]> => {
    const svar = await Promise.all(Object.keys(klippen).map(async (nr) => ({ nr: Number(nr), klipp: await lasFilmuppgift(studio, { id: nyttId(Number(nr)), dealerId: DEALER }) })));
    const kan = svar.filter(({ klipp }) => klipp!.kanSpelas).map(({ nr }) => nr);
    assert.deepEqual((await lasDealernsFilmklipp(studio, DEALER)).filter(({ val }) => val === 'variant').map(({ klipp }) => klipp.id).sort(), kan.map(nyttId));
    return kan;
  };
  assert.deepEqual(await spelbara(), [731, 732, 735, 736], 'utan version finns ingen kamera och bordsform att jämföra med');
  const schema = { schedule_id: nyttId(741), schedule_version: 1 };
  await laggIn(pool, 'studio.motion_schedules', { id: nyttId(741), version: 1, game_kind: 'blackjack', label: 'Provschema', table_shape: KLIPP.bordsform });
  const version = (nr: number, andrat: Rad = {}): Promise<void> =>
    laggIn(pool, 'studio.film_dealer_versions', { dealer_id: DEALER, version: nr, table_shape: KLIPP.bordsform, camera: KLIPP.kamera, ...schema, ...andrat });
  await version(1);
  assert.deepEqual(await spelbara(), [731, 732]);
  await version(2, { camera: 'kamera-9', review: 'rejected', ...granskat });
  assert.deepEqual(await spelbara(), [731, 732], 'en underkänd version räknas inte');
  await version(3, { camera: 'kamera-9' });
  assert.deepEqual(await spelbara(), [735]);
});

test('ett klipp hos en annan dealer, eller med en annan dealers beställning, ger null', async (t) => {
  const { pool, studio } = await medDealrar(t);
  await nyttKlipp(pool, 731);
  await nyttKlipp(pool, 733, { order_id: BESTALLNING.annans });
  assert.equal(await lasFilmuppgift(studio, { id: nyttId(731), dealerId: ANNAN }), null, 'en annan dealers klipp');
  // Databasen har ingen regel om beställningens dealer, så raden finns men går inte att välja.
  assert.equal(await lasFilmuppgift(studio, { id: nyttId(733), dealerId: DEALER }), null, 'en annan dealers beställning');
  assert.equal(await lasFilmuppgift(studio, { id: nyttId(733), dealerId: ANNAN }), null, 'beställningens dealer');
  assert.equal(await lasFilmuppgift(studio, { id: nyttId(739), dealerId: DEALER }), null, 'ett okänt klipp');
  assert.equal(await lasFilmuppgift(studio, { id: 'x', dealerId: DEALER }), null, 'ett id som inte är ett uuid');
});

test('listan har bara filmdealrar i bruk, efter namn', async (t) => {
  const { pool, studio } = await medDealrar(t);
  // Fixturen har två dockor, och de är aldrig med.
  await pool.query("UPDATE studio.dealers SET label = 'B', status = 'ready' WHERE id = $1", [DEALER]);
  await pool.query("UPDATE studio.dealers SET label = 'A' WHERE id = $1", [ANNAN]);
  await laggIn(pool, 'studio.dealers', { id: nyttId(703), kind: 'film', slug: 'filmdealer-703', label: 'C', status: 'retired' });
  assert.deepEqual(await lasFilmdealers(studio), [{ id: ANNAN, namn: 'A' }, { id: DEALER, namn: 'B' }]);
});

test('en dealers filmer är bara dess egna, också när beställningen gäller någon annan', async (t) => {
  const { pool, studio } = await medDealrar(t);
  await nyttKlipp(pool, 731);
  await nyttKlipp(pool, 732, { order_id: BESTALLNING.egen, seat: null, hand: null, card: null });
  await nyttKlipp(pool, 733, { order_id: BESTALLNING.annans });
  await nyttKlipp(pool, 734, { dealer_id: ANNAN, frames: KLIPP.rutor + 1 });
  const egna = [somUppgift(KLIPP), somUppgift({ ...KLIPP, plats: null, hand: null, kort: null })];
  assert.deepEqual(await lasDealernsFilmer(studio, DEALER), egna);
  assert.deepEqual(await lasDealernsFilmer(studio, ANNAN), [somUppgift({ ...KLIPP, rutor: KLIPP.rutor + 1 })]);
  assert.deepEqual(await lasDealernsFilmer(studio, 'x'), [], 'ett id som inte är ett uuid');
});

test('ett klipp som är underkänt, spärrat, raderat eller tillbakadraget räknas inte som filmat', async (t) => {
  const { pool, studio } = await medDealrar(t);
  const granskat = { reviewed_by: ID.konton.scout, reviewed_at: new Date() };
  // Varje klipp har sitt eget antal rutor, så att svaret säger vilka som är med.
  const rutor = (nr: number) => ({ frames: KLIPP.rutor + nr - 730 });
  await nyttKlipp(pool, 731, rutor(731));
  await nyttKlipp(pool, 732, { ...rutor(732), review: 'approved', ...granskat });
  await nyttKlipp(pool, 733, { ...rutor(733), review: 'rejected', ...granskat });
  await nyttKlipp(pool, 734, { ...rutor(734), rights: 'blocked' });
  for (const nr of [735, 736, 737, 738]) await nyttKlipp(pool, nr, rutor(nr));
  const valet = (nr: number, andrat: Rad): Promise<void> => laggIn(pool, 'studio.clip_choices', {
    dealer_id: DEALER, clip_id: nyttId(nr), sha256: AVTRYCK, action: KLIPP.handling, start_anchor: KLIPP.fran.namn, end_anchor: KLIPP.till.namn,
    choice: 'bortvald', ...andrat,
  });
  await valet(735, { removed_at: new Date(), removed_by: ID.konton.scout });
  await valet(736, { withdrawn_at: new Date(), withdrawn_by: ID.konton.scout });
  // Ett bortvalt eller vilande klipp är ändå filmat.
  await valet(737, {});
  await valet(738, { choice: 'forval', resting: true });
  const filmer = await lasDealernsFilmer(studio, DEALER);
  assert.deepEqual(filmer.map((film) => film.rutor - KLIPP.rutor + 730), [731, 732, 737, 738]);
});

test('de tillbakadragna och de raderade är med bara på begäran, med sitt läge och utan att gå att välja', async (t) => {
  const { pool, studio } = await medDealrar(t);
  const nu = { nar: new Date(), av: ID.konton.scout };
  const TILLBAKA = { withdrawn_at: nu.nar, withdrawn_by: nu.av };
  const lagen: readonly (readonly [nr: number, rad: Rad | null, klipp?: Rad])[] = [
    [731, null], [732, {}], [733, TILLBAKA], [734, { removed_at: nu.nar, removed_by: nu.av }],
    [735, { ...TILLBAKA, removed_at: nu.nar, removed_by: nu.av }],
    // Källan är utbytt sedan valet. Klippet är borta ändå.
    [736, { ...TILLBAKA, sha256: 'cd'.repeat(32) }],
    [737, TILLBAKA, { rights: 'blocked' }],
  ];
  for (const [nr, rad, klipp] of lagen) {
    await nyttKlipp(pool, nr, klipp);
    if (rad) {
      await laggIn(pool, 'studio.clip_choices', {
        dealer_id: DEALER, clip_id: nyttId(nr), sha256: AVTRYCK, action: KLIPP.handling, seat: KLIPP.plats, hand: KLIPP.hand, card: KLIPP.kort,
        start_anchor: KLIPP.fran.namn, end_anchor: KLIPP.till.namn, choice: 'variant', ...rad,
      });
    }
  }
  const las = async (val?: { ocksaBorta?: boolean }) =>
    (await lasDealernsFilmklipp(studio, DEALER, val)).map(({ klipp, rad, val: valet, foljerMed, garAttValja }) => [klipp.id, rad?.lage ?? null, valet, foljerMed, garAttValja]);
  const kvar = [[nyttId(731), null, 'bortvald', false, true], [nyttId(732), 'kvar', 'variant', true, true]];
  for (const val of [undefined, {}, { ocksaBorta: false }]) assert.deepEqual(await las(val), kvar);
  assert.deepEqual(await las({ ocksaBorta: true }), [
    ...kvar,
    ...[[733, 'tillbakadragen'], [734, 'raderad'], [735, 'raderad'], [736, 'tillbakadragen']].map(([nr, lage]) => [nyttId(nr as number), lage, 'bortvald', false, false]),
  ]);
  // Det som schemat och handen läser har dem aldrig.
  assert.equal((await lasDealernsFilmer(studio, DEALER)).length, 2);
  assert.deepEqual(await lasDealernsFilmklipp(studio, ANNAN, { ocksaBorta: true }), []);
});
