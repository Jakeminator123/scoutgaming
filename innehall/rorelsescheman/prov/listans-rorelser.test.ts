// Rörelserna i den låsta listan, var och en med sin rad i dagens paket. Schemats rader läggs in direkt: frysSchema kräver ett helt
// schema, och det prövas på annat håll.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippref } from '../format.ts';
import { lasListansRorelser } from '../lagring.ts';
import { egen, HEL_FILM, KEDJAN, laggIn, nyttId, OGILTIGT, paketets, start } from './klippval-hjalp.ts';

const SCHEMAT = nyttId(801);

test('den senaste låsta versionen gäller, i listans ordning, och en rörelse som paketet inte har får ingen rad', async (t) => {
  const v = await start(t);
  const hel = await paketets(v, 201, HEL_FILM);
  const kedjan = await paketets(v, 202, KEDJAN);
  const gammal = await paketets(v, 203, { ...HEL_FILM, fran: { ...HEL_FILM.fran, version: 'en-aldre-version' } });
  // Dealerns egen rörelse är gjord på precis samma uppgift som listans, men paketets spår är inte dess.
  const dealerns = await egen(v, 204, KEDJAN, { rutor: KEDJAN.rutor });
  const las = async (version: number, rorelser: readonly Klippref[]): Promise<void> => {
    await laggIn(v.admin, 'studio.motion_schedules', { id: SCHEMAT, version, game_kind: 'blackjack', label: 'Provlistan', table_shape: 'halvcirkel' });
    // Lägg in dem baklänges, så att ordningen måste komma ur position.
    for (const [position, { id }] of [...rorelser.entries()].toReversed()) {
      await laggIn(v.admin, 'studio.motion_schedule_items', {
        schedule_id: SCHEMAT, schedule_version: version, position, level: 1, action: 'vila', required: false, motion_id: id, motion_version: 1,
      });
    }
  };
  assert.deepEqual(await lasListansRorelser(v.studio, SCHEMAT), [], 'inget schema');
  await las(1, [hel]);
  assert.deepEqual(await lasListansRorelser(v.studio, SCHEMAT), [{ id: hel.id, version: 1, rad: HEL_FILM }]);
  await las(2, [kedjan, gammal, hel, dealerns, kedjan]);
  assert.deepEqual(await lasListansRorelser(v.studio, SCHEMAT), [
    { id: kedjan.id, version: 1, rad: KEDJAN }, { id: gammal.id, version: 1, rad: null }, { id: hel.id, version: 1, rad: HEL_FILM }, { id: dealerns.id, version: 1, rad: null },
  ]);
  await assert.rejects(lasListansRorelser(v.studio, 'standard-1'), OGILTIGT);
});
