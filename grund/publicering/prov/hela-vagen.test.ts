// Ett spel genom hela dörren: scenen tilldelas, spelet skapas, publiceras, öppnas, syns, byter adress, pausas och tas bort.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bytAdress, lasAktuellVersion, lasBolagetsSpel, lasBolagslobby, lasSpelstart, lasSpelversion, provaBorttagning, publiceraVersion,
  sattLage, skapaSpel, slaUppAdress, taBortSpel, tilldelaScen,
} from '@scout/grund-publicering';
import { ID } from '@scout/prov-fixtur';
import { egenScen, journalen, laser, regelprov, scenprov, skriver, utfall, varld } from './hjalp.ts';

const operatorId = ID.bolag.a;
const requestId = (nr: number): string => `00000000-0000-4000-8000-0000000002${String(nr).padStart(2, '0')}`;

test('ett spel från tilldelad scen till borttaget', async (t) => {
  const v = await varld(t);
  const [admin, utvecklare, chef] = [await v.aktor('aAdmin'), await v.aktor('scout', 'utvecklare'), await v.aktor('scout')];
  const { webb } = v;
  const server = v.som('spelserver');
  const iLobbyn = async (gameId: string) => (await lasBolagslobby(webb, 'bolag-a')).spel.find(({ id }) => id === gameId);

  // Bakgrunden och bordet kommer ur en scen som bolaget får först nu.
  const { sceneId, backgroundId, tableDesignId } = await egenScen(v);
  const regler = regelprov({ sprak: 'en', granser: { minMinor: 500, maxMinor: 20_000, markerMinor: [500, 1_000] } });
  const { spel: utkast } = await skriver(v, (tx) =>
    skapaSpel(tx, admin, { operatorId, spel: 'blackjack', namn: 'Kvällsbordet', adress: null, requestId: requestId(1) }));
  const gameId = utkast.id;
  const publicera = () => skriver(v, (tx) => publiceraVersion(tx, admin, {
    operatorId, gameId, expectedRevision: utkast.revision, regelprov: regler, scenprov: scenprov({ valtBordsform: 'form-1' }),
    backgroundId, tableDesignId, requestId: requestId(3),
  }));
  assert.equal(await utfall(publicera), 'scen_ej_tilldelad');
  await skriver(v, (tx) => tilldelaScen(tx, utvecklare, { operatorIds: [operatorId], sceneId, requestId: requestId(2) }));
  const { spel: publicerat, version } = await publicera();
  assert.deepEqual([version, publicerat.lage, await iLobbyn(gameId)], [1, 'draft', undefined], 'publicerat men inte öppnat');

  const satt = (lage: 'live' | 'paused', expectedRevision: number, nr: number) => skriver(v, (tx) =>
    sattLage(tx, admin, { operatorId, gameId, lage, expectedRevision, requestId: requestId(nr) }));
  const oppnat = await satt('live', publicerat.revision, 4);
  const { stillbild: _stillbild, ...synligt } = (await iLobbyn(gameId))!;
  assert.deepEqual(synligt, {
    id: gameId, namn: 'Kvällsbordet', spel: 'blackjack', adress: 'kvallsbordet', sprak: 'en', valuta: 'SEK', minMinor: 500, maxMinor: 20_000,
  });

  // Bordssidan, bordet och bolagets lista ser samma frysta version.
  const start = await lasSpelstart(webb, gameId);
  assert.deepEqual([start.backgroundId, start.tableDesignId, start.sceneId], [backgroundId, tableDesignId, ID.scener.scen1]);
  assert.deepEqual([start.granser, start.tider], [regler.granser, regler.tider]);
  assert.deepEqual(await lasAktuellVersion(server, gameId), { version: start, lage: 'live', oppet: true });
  const egna = await laser(v, (tx) => lasBolagetsSpel(tx, admin, operatorId));
  const { publicerat: visat } = egna.find(({ id }) => id === gameId)!;
  assert.deepEqual([visat?.backgroundId, visat?.tableDesignId, visat?.granser], [backgroundId, tableDesignId, regler.granser]);

  const [gammal, ny] = ['/bolag-a/blackjack/kvallsbordet', '/bolag-a/blackjack/nattbordet'];
  assert.deepEqual(await slaUppAdress(webb, gammal), { traff: 'spel', gameId });
  const flyttat = await skriver(v, (tx) =>
    bytAdress(tx, admin, { operatorId, gameId, adress: 'nattbordet', expectedRevision: oppnat.revision, requestId: requestId(5) }));
  assert.deepEqual(await slaUppAdress(webb, gammal), { traff: 'flyttad', adress: ny });
  assert.deepEqual(await slaUppAdress(webb, ny), { traff: 'spel', gameId });

  // Pausat är borta överallt utåt, men bordet kan läsa sin version och spela klart rundan.
  await satt('paused', flyttat.revision, 6);
  assert.equal(await iLobbyn(gameId), undefined);
  for (const lasning of [() => slaUppAdress(webb, ny), () => slaUppAdress(webb, gammal), () => lasSpelstart(webb, gameId)]) {
    assert.equal(await utfall(lasning), 'saknas');
  }
  assert.deepEqual(await lasAktuellVersion(server, gameId), { version: start, lage: 'paused', oppet: false });

  const { kvitto, namn } = await skriver(v, (tx) => provaBorttagning(tx, chef, { operatorId, gameId }));
  await skriver(v, (tx) => taBortSpel(tx, chef, { operatorId, gameId, namn, kvitto, requestId: requestId(7) }));
  assert.deepEqual(await lasSpelversion(server, gameId, 1), start, 'en fryst version går att läsa också efteråt');
  assert.equal(await utfall(() => skriver(v, (tx) =>
    skapaSpel(tx, admin, { operatorId, spel: 'blackjack', namn: 'Nytt', adress: 'nattbordet', requestId: requestId(8) }))), 'adress_upptagen');

  // En rad per ändring, och inget för det som nekades.
  assert.deepEqual((await journalen(v)).map((rad) => [rad.action, rad.request_id, rad.revision_after]), [
    ['game.created', requestId(1), 1], ['scene.assigned', requestId(2), null], ['game.published', requestId(3), 2],
    ['game.opened', requestId(4), 3], ['game.address', requestId(5), 4], ['game.paused', requestId(6), 5], ['game.removed', requestId(7), 6],
  ]);
});
