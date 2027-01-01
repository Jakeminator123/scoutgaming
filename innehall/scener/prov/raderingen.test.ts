// En person raderas medan dess dealer bara står i utkastet till en utlagd scen. Bolagen har kvar scenen och sina spel på den
// precis som före. Riktig PostgreSQL: studion börjar raderingen och dealerworkern kör den, genom dörrarna i innehall/personer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { borjaRadera, korRadering, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { lasBolagsval, lasPublikScen, lasScenval } from '../lagring.ts';
import { adress, laggIn, nyttId } from './hjalp.ts';

const { a, b } = ID.bolag;
const { scen1, scen2 } = ID.scener;
const kontoId = ID.konton.scout;
const PERSON = { personId: nyttId(1401), namn: 'Provperson A' };
const DEALER = nyttId(1402);

test('en utlagd scen går att välja och bolagens spel på den är orörda när personen i dess utkast har raderats', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const [webb, studio] = [som('webb'), som('studio')];
  await transaktion(studio, (tx) => skapaPerson(tx, { id: PERSON.personId, namn: PERSON.namn, kontoId, nu: NU }));
  await laggIn(admin, 'studio.dealers', {
    id: DEALER, kind: 'film', slug: 'filmdealer-a', label: PERSON.namn, person_id: PERSON.personId, status: 'ready',
  });
  await admin.query('UPDATE studio.scenes SET draft = $2 WHERE id = $1', [scen1, JSON.stringify({ dealerId: DEALER, namn: `${PERSON.namn} i kväll` })]);

  const lasAllt = async () => ({
    bolagA: await lasBolagsval(webb, a, adress),
    bolagB: await lasBolagsval(webb, b, adress),
    listan: await lasScenval(webb, [scen1, scen2], adress),
    bordet: await lasPublikScen(webb, scen1, 2, adress),
    spelen: (await admin.query(`SELECT to_jsonb(g) AS spel, ARRAY(SELECT to_jsonb(d) FROM publish.game_addresses d WHERE d.game_id = g.id ORDER BY d.address) AS adresser
      FROM publish.games g WHERE EXISTS (SELECT FROM publish.game_versions v WHERE v.game_id = g.id AND v.scene_id = $1) ORDER BY g.id`, [scen1])).rows,
  });
  const fore = await lasAllt();
  assert.deepEqual(fore.bolagA.dealers.map(({ sceneId, version }) => [sceneId, version]), [[scen1, 2]]);
  assert.equal(fore.listan.length, 2);
  assert.notEqual(fore.bordet, null);
  assert.ok(fore.spelen.some(({ adresser }) => (adresser as unknown[]).length > 0), 'Fixturen har ett spel med en adress på scenen.');

  const { kvitto } = await raderingsfoljd(studio, PERSON.personId);
  const { jobbId } = await transaktion(studio, (tx) => borjaRadera(tx, { ...PERSON, kvitto, kontoId, nu: NU }));
  // Så som kön lämnar jobbet till dealerworkern.
  await admin.query(
    "UPDATE studio.jobs SET status = 'running', started_at = now(), heartbeat_at = now(), worker_id = 'arbetare-1', attempts = 1 WHERE id = $1", [jobbId]);
  const lage = await transaktion(som('dealerworker'), (tx) => korRadering(tx, { personId: PERSON.personId, jobbId }));
  assert.equal(lage.klar, true);

  assert.deepEqual((await admin.query('SELECT status FROM studio.persons WHERE id = $1', [PERSON.personId])).rows, [{ status: 'erased' }]);
  assert.deepEqual((await admin.query('SELECT draft FROM studio.scenes WHERE id = $1', [scen1])).rows, [{ draft: {} }]);
  assert.deepEqual(await lasAllt(), fore);
});
