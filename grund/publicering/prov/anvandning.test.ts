// Spelen som använder en scenversion: de som visar den, de som bara spelar klart den, bolagsgränsen och felen.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test, type TestContext } from 'node:test';
import type { Aktor } from '@scout/grund-bolag';
import { ID, laggInRunda } from '@scout/prov-fixtur';
import { lasAnvandning } from '../lagring/anvandning.ts';
import type { Scenversion } from '../typer.ts';
import { egenScen, laser, nyScenversion, provaRader, utfall, type Varld, varld } from './hjalp.ts';
import { RADER } from './rader/anvandning.ts';
import { laggPaScen, nyttSpel } from './rader/folj.ts';

const { a: A, b: B, avstangt: C } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const { scen1, scen2 } = ID.scener;
const OKANT = '00000000-0000-4000-8000-0000000000ff';

/** Samma värld, men laser och provaRader går som rollen studio: bara den når de äldre versionerna. */
const studions = (v: Varld): Varld => ({ ...v, webb: v.som('studio') });

// De här fallen ändrar inget och delar därför värld.
const delad = studions(await varld({ after } as unknown as TestContext));

const las = (v: Varld, aktor: Aktor, scenversioner: readonly Scenversion[]) => laser(v, (tx) => lasAnvandning(tx, aktor, scenversioner));
/** Svaret som spel, version, scenversion och om den visas. */
async function ibruk(v: Varld, ...scenversioner: Scenversion[]): Promise<unknown[]> {
  return (await las(v, await v.aktor('scout', 'utvecklare'), scenversioner))
    .flatMap(({ spel, versioner }) => versioner.map((en) => [spel.id, en.version, en.sceneVersion, en.visas]));
}

test('spelen som visar scenversionen är med i alla bolag, också pausade och utkast, men aldrig borttagna', async (t) => {
  const v = studions(await varld(t));
  const { sceneId } = await egenScen(v, { bolag: [A, B, C] });
  await nyScenversion(v, sceneId, 2);
  const [utkast, stangt] = [await nyttSpel(v, A, 'Utkast'), await nyttSpel(v, C, 'Spel C1')];
  for (const gameId of [oppet, pausat, borttaget, utkast, bOppet, stangt]) await laggPaScen(v, gameId, sceneId, { sceneVersion: 2 });

  const svar = await las(v, await v.aktor('scout'), [{ sceneId, sceneVersion: 2 }]);
  assert.deepEqual(svar.map(({ bolag, spel }) => [bolag.namn, spel.id, spel.lage]), [
    ['Bolag A', oppet, 'live'], ['Bolag A', pausat, 'paused'], ['Bolag A', utkast, 'draft'], ['Bolag B', bOppet, 'live'], ['Bolag C', stangt, 'draft'],
  ]);
  // Hela raden, så att ett fält om bord, spelare eller pengar faller här.
  assert.deepEqual(svar[1], {
    bolag: { id: A, slug: 'bolag-a', namn: 'Bolag A' },
    spel: {
      id: pausat, operatorId: A, spel: 'blackjack', namn: 'Spel A2', adress: 'spel-a2', valuta: 'SEK', lage: 'paused', pausadAv: 'operator',
      version: 2, revision: 1,
    },
    versioner: [{ version: 2, sceneId, sceneVersion: 2, visas: true }],
  });
  assert.deepEqual(await ibruk(v, { sceneId, sceneVersion: 1 }), [], 'Scenens första version har inget spel.');
});

test('en äldre version är med så länge ett bord eller en oavgjord runda använder den', async (t) => {
  const v = studions(await varld(t));
  const { sceneId } = await egenScen(v, { bolag: [A, B] });
  const [forsta, andra, egen] = [{ sceneId: scen1, sceneVersion: 1 }, { sceneId: scen1, sceneVersion: 2 }, { sceneId, sceneVersion: 1 }];
  const bytBord = (bord: string, version: number) => v.admin.query('UPDATE play.tables SET game_version = $2 WHERE id = $1', [bord, version]);
  // Det öppna spelets första version har samma scen, men bordet har gått vidare.
  assert.deepEqual(await ibruk(v, forsta), [[pausat, 1, 1, true]]);

  for (const gameId of [oppet, pausat, bOppet]) await laggPaScen(v, gameId, sceneId);
  assert.deepEqual(await ibruk(v, forsta), [[pausat, 1, 1, false]], 'Ett pausat spels bord står kvar i sin version.');
  assert.deepEqual(await ibruk(v, andra), [[oppet, 2, 2, false]]);
  assert.deepEqual(await ibruk(v, { sceneId: scen2, sceneVersion: 1 }), [[bOppet, 1, 1, false]]);
  // Flera på en gång, och samma två gånger: en rad per spel, med versionerna i ordning.
  assert.deepEqual(await ibruk(v, egen, andra, forsta, { ...egen, sceneId: sceneId.toUpperCase() }), [
    [oppet, 2, 2, false], [oppet, 3, 1, true], [pausat, 1, 1, false], [pausat, 2, 1, true], [bOppet, 2, 1, true],
  ]);

  const runda = randomUUID();
  await laggInRunda(v.admin, { bord: ID.bord.oppet, id: runda });
  await bytBord(ID.bord.oppet, 3);
  await bytBord(ID.bord.pausat, 2);
  assert.deepEqual(await ibruk(v, forsta, andra), [[oppet, 2, 2, false]], 'Bara den oavgjorda rundan är kvar.');
  await v.admin.query('UPDATE play.rounds SET settled_at = now() WHERE id = $1', [runda]);
  assert.deepEqual(await ibruk(v, forsta, andra), []);
});

test('ett borttaget spel är med bara medan en runda är oavgjord, och visar aldrig scenen', async (t) => {
  const v = studions(await varld(t));
  await v.admin.query('DELETE FROM play.tables WHERE id = $1', [ID.bord.pausat]);
  await laggInRunda(v.admin, { bord: ID.bord.borttaget, id: randomUUID() });
  assert.deepEqual(await ibruk(v, { sceneId: scen1, sceneVersion: 1 }), [[pausat, 1, 1, true], [borttaget, 1, 1, false]]);
});

test('bara Scout får svar, och ett bolag ser aldrig ett spel, inte heller sitt eget', async () => {
  await provaRader(delad, RADER);
  // Samma nej för en scen med egna spel, med ett annat bolags, en okänd och en tom fråga: svaret säger inte vad som finns.
  for (const vem of ['aAdmin', 'bAdmin', 'a1'] as const) {
    const aktor = await delad.aktor(vem);
    for (const sceneId of [scen1, scen2, OKANT, 'x']) {
      assert.equal(await utfall(() => las(delad, aktor, [{ sceneId, sceneVersion: 1 }])), 'nekad', `${vem} ${sceneId}`);
    }
    assert.equal(await utfall(() => las(delad, aktor, [])), 'nekad', vem);
  }
});

test('en fråga som inte går att svara på är ett fel och aldrig ett tomt svar', async () => {
  const aktor = await delad.aktor('scout');
  const kod = (sceneId: unknown, sceneVersion: unknown) =>
    utfall(() => las(delad, aktor, [{ sceneId: scen1, sceneVersion: 1 }, { sceneId, sceneVersion } as Scenversion]));
  assert.equal(await kod(scen2, 1), 'ja');
  for (const [id, version] of [['x', 1], [undefined, 1], [scen1, 0], [scen1, 1.5], [scen1, '1'], [scen1, 2 ** 31]]) {
    assert.equal(await kod(id, version), 'ogiltigt', `${String(id)} ${String(version)}`);
  }
  for (const [id, version] of [[OKANT, 1], [scen1, 3]]) assert.equal(await kod(id, version), 'saknas', `${String(id)} ${String(version)}`);
  assert.deepEqual(await las(delad, aktor, []), []);
});
