// Spelens namn: vilka spel varje bevis når, och vilket namn ett omdöpt och ett borttaget spel har.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { kravBehorighet, type Ratt } from '@scout/grund-bolag';
import { type Lasbevis, type Lasomfang, transaktion, type Tx } from '@scout/grund-databas';
import { utfardaLasbevis } from '@scout/grund-databas/utfarda';
import { bytNamn, lasBolagslobby, lasSpelnamn, provaBorttagning, publiceraVersion, sattLage, skapaSpel, taBortSpel } from '@scout/grund-publicering';
import { ID } from '@scout/prov-fixtur';
import type { Provperson } from '@scout/prov-fixtur/aktor';
import { avlyssnad, laser, regelprov, scenprov, skriver, utfall, varld } from './hjalp.ts';

const { a: A, b: B } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const requestId = (nr: number): string => `00000000-0000-4000-8000-0000000003${String(nr).padStart(2, '0')}`;

const v = await varld({ after } as unknown as TestContext);
const [admin, chef] = [await v.aktor('aAdmin'), await v.aktor('scout')];

const nyttSpel = async (namn: string, nr: number): Promise<string> => (await skriver(v, (tx) =>
  skapaSpel(tx, admin, { operatorId: A, spel: 'blackjack', namn, adress: null, requestId: requestId(nr) }))).spel.id;
const publicera = (gameId: string, expectedRevision: number, nr: number) => skriver(v, (tx) => publiceraVersion(tx, admin, {
  operatorId: A, gameId, expectedRevision, regelprov: regelprov(), scenprov: scenprov(), backgroundId: null, tableDesignId: null,
  requestId: requestId(nr),
}));
/** Bara Scout tar bort ett spel. */
const tabort = (gameId: string, nr: number) => skriver(v, async (tx) => {
  const { namn, kvitto } = await provaBorttagning(tx, chef, { operatorId: A, gameId });
  await taBortSpel(tx, chef, { operatorId: A, gameId, namn, kvitto, requestId: requestId(nr) });
});

// Bolag A har också tre spel som aldrig har stått i lobbyn: ett utkast, ett utkast med version och ett borttaget utkast.
const utkast = await nyttSpel('Utkastet', 1);
const publicerat = await nyttSpel('Publicerat utkast', 2);
await publicera(publicerat, 1, 3);
const slangt = await nyttSpel('Slängt utkast', 4);
await tabort(slangt, 5);

const ALLA = [oppet, pausat, borttaget, bOppet, utkast, publicerat, slangt];
const NAMN: Readonly<Record<string, string>> = {
  [oppet]: 'Spel A1', [pausat]: 'Spel A2', [borttaget]: 'Spel A3', [bOppet]: 'Spel B1',
  [utkast]: 'Utkastet', [publicerat]: 'Publicerat utkast', [slangt]: 'Slängt utkast',
};
const namnen = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, NAMN[id]]));

/** Beviset som ytan får det för Scout och bolaget: rätten prövas på en riktig aktör. */
const medRatt = (vem: Provperson, bolag: string | null, ratt: Ratt, ids: readonly string[]) => v.aktor(vem).then((aktor) =>
  laser(v, async (tx) => Object.fromEntries(await lasSpelnamn(tx, await kravBehorighet(tx, aktor, bolag, ratt), ids))));
/** Spelarens bevis har samma omfång och rätt som egetBevis i grund/konton ger. Den mappen läser publiceringen inte. */
const egetBevis = (tx: Tx, spelarId: string = ID.spelare.a1): Lasbevis =>
  utfardaLasbevis(tx, { slag: 'spelare', spelarId }, 'egna_pengar.lasa');
const somSpelare = (ids: readonly string[], spelarId?: string) =>
  laser(v, async (tx) => Object.fromEntries(await lasSpelnamn(tx, egetBevis(tx, spelarId), ids)));

test('ett bolag får sina egna spel, också utkast och borttagna, men aldrig ett annat bolags', async () => {
  const egna = namnen(ALLA.filter((id) => id !== bOppet));
  for (const vem of ['aAdmin', 'aLasare'] as const) assert.deepEqual(await medRatt(vem, A, 'rapport.lasa', ALLA), egna, vem);
  assert.deepEqual(await medRatt('bAdmin', B, 'rapport.lasa', ALLA), namnen([bOppet]));
  // Scout med ett enda bolags bevis får inte mer än bolaget.
  assert.deepEqual(await medRatt('scout', A, 'rapport.lasa', ALLA), egna);
});

test('Scout får alla bolags spel med beviset för alla', async () => {
  assert.deepEqual(await medRatt('scout', null, 'rapport.lasa_alla', ALLA), namnen(ALLA));
});

test('spelaren får spel som har varit utlagda, i alla bolag, men inget utkast', async () => {
  // Beviset för regeln: det publicerade utkastet står inte i lobbyn.
  assert.ok(!(await lasBolagslobby(v.webb, 'bolag-a')).spel.some(({ id }) => id === publicerat));
  const utlagda = namnen([oppet, pausat, borttaget, bOppet]);
  for (const vem of [ID.spelare.a1, ID.spelare.b1]) assert.deepEqual(await somSpelare(ALLA, vem), utlagda);
});

test('ett okänt id, ett med fel form och någon annans spel saknas på samma sätt, och de andra kommer ändå', async () => {
  const ids = [OKANT, 'x', '', `${oppet}\n`, bOppet, oppet, oppet, oppet.toUpperCase()];
  assert.deepEqual(await medRatt('aAdmin', A, 'rapport.lasa', ids), namnen([oppet]));
  assert.deepEqual(await medRatt('scout', null, 'rapport.lasa_alla', ids), namnen([oppet, bOppet]));
  assert.deepEqual(await somSpelare([OKANT, utkast, oppet, oppet]), namnen([oppet]));
});

test('en tom lista ger en tom karta utan fråga, men beviset prövas ändå', async () => {
  const lyssnar = avlyssnad(v.webb);
  await transaktion(lyssnar.pool, async (tx) => {
    const fore = lyssnar.satser.length;
    for (const ids of [[], ['x']]) assert.equal((await lasSpelnamn(tx, egetBevis(tx), ids)).size, 0);
    assert.equal(lyssnar.satser.length, fore);
    await lasSpelnamn(tx, egetBevis(tx), [oppet]);
    assert.equal(lyssnar.satser.length, fore + 1, 'en enda fråga');
  }, { lage: 'las' });
  assert.equal(await utfall(() => laser(v, (tx) => lasSpelnamn(tx, {} as Lasbevis, []))), 'nekad');
});

test('ett påhittat bevis, ett ur en annan transaktion och ett för en annan rätt nekas', async () => {
  const gammalt = await laser(v, async (tx) => egetBevis(tx));
  for (const [vad, bevis] of Object.entries({ påhittat: {} as Lasbevis, saknas: undefined as unknown as Lasbevis, gammalt })) {
    assert.equal(await utfall(() => laser(v, (tx) => lasSpelnamn(tx, bevis, ALLA))), 'nekad', vad);
  }
  const omfang: readonly Lasomfang[] = [{ slag: 'alla' }, { slag: 'bolag', bolagId: A }, { slag: 'spelare', spelarId: ID.spelare.a1 }];
  for (const ett of omfang) {
    for (const ratt of ['spelare.lasa', 'team.lasa', 'journal.lasa', 'spel.lasa', '']) {
      assert.equal(await utfall(() => laser(v, (tx) => lasSpelnamn(tx, utfardaLasbevis(tx, ett, ratt), ALLA))), 'nekad', `${ett.slag} ${ratt}`);
    }
  }
});

test('namnet är det nuvarande, och ett borttaget spel behåller det sista', async () => {
  const gameId = await nyttSpel('Kvällsbordet', 6);
  const { spel } = await publicera(gameId, 1, 7);
  const oppnat = await skriver(v, (tx) =>
    sattLage(tx, admin, { operatorId: A, gameId, lage: 'live', expectedRevision: spel.revision, requestId: requestId(8) }));
  assert.deepEqual(await somSpelare([gameId]), { [gameId]: 'Kvällsbordet' });
  await skriver(v, (tx) =>
    bytNamn(tx, admin, { operatorId: A, gameId, namn: 'Nattbordet', expectedRevision: oppnat.revision, requestId: requestId(9) }));
  assert.deepEqual(await somSpelare([gameId]), { [gameId]: 'Nattbordet' });
  await tabort(gameId, 10);
  assert.deepEqual(await somSpelare([gameId]), { [gameId]: 'Nattbordet' });
  assert.deepEqual(await medRatt('aAdmin', A, 'rapport.lasa', [gameId]), { [gameId]: 'Nattbordet' });
});
