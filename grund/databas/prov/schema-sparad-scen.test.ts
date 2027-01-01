// schema/072-scenens-senaste-sparning.sql: scenerna som finns får tiden då de skapades, och bara studion skriver kolumnen. PGlite.
// Varje roll mot varje kolumn prövas i roller-nekas.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Schemafil } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { laggIn } from './hjalp-film.ts';
import { A, bild, skillnad } from './hjalp-person.ts';

const av = ID.konton.scout;
const { scen1, scen2 } = ID.scener;

test('filen går in i en databas med scener: varje scen får tiden då den skapades, också en tömd, och inget annat ändras', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Filerna sparas var för sig. Rättigheterna i dag nämner kolumnen, så de läggs först i nästa körning.
  await assert.rejects(kor(filer.filter(({ version }) => version !== 72)), /Rättigheterna/);
  await laggInFixtur(pool);
  const [tomd, undanlagd] = [A.id(901), A.id(902)];
  await laggIn(pool, 'studio.scenes', {
    id: tomd, label: 'Raderad scen', status: 'retired', created_by: av, created_at: '2026-12-01T10:00:00.123456Z', erased_at: '2026-12-02T10:00:00Z',
  });
  await laggIn(pool, 'studio.scenes', { id: undanlagd, label: 'Undanlagd', status: 'retired', created_by: av, created_at: '2026-12-03T10:00:00Z' });
  const fore = await bild(pool);

  assert.equal((await kor(filer)).klar, true);
  assert.deepEqual(skillnad(fore, await bild(pool)), {
    'ops.schema_migrations 72': 'ny',
    ...Object.fromEntries([scen1, scen2, tomd, undanlagd].map((id) => [`studio.scenes ${id}`, 'saved_at'])),
  });
  assert.deepEqual((await pool.query('SELECT id FROM studio.scenes WHERE saved_at IS DISTINCT FROM created_at')).rows, []);
  await assert.rejects(pool.query('UPDATE studio.scenes SET saved_at = now() WHERE id = $1', [tomd]), nekas('erased_is_final'));
});

test('studion skriver när scenen sparades, tiden saknas aldrig, och ingen annan roll når den', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  const studio = som('studio');
  const ny = A.id(901);
  const spara = (tid: string | null): Promise<unknown> => studio.query('UPDATE studio.scenes SET saved_at = $2 WHERE id = $1', [ny, tid]);
  // En ny scen utan tiden, som dagens kod skriver den.
  await laggIn(studio, 'studio.scenes', { id: ny, label: 'Ny scen', created_by: av });
  assert.deepEqual((await studio.query('SELECT saved_at = created_at AS lika FROM studio.scenes WHERE id = $1', [ny])).rows, [{ lika: true }]);
  await spara('2027-01-01T12:00:00Z');
  await assert.rejects(spara(null), { code: '23502' });
  assert.deepEqual((await studio.query('SELECT saved_at FROM studio.scenes WHERE id = $1', [ny])).rows, [{ saved_at: new Date('2027-01-01T12:00:00Z') }]);

  for (const roll of ['webb', 'spelserver', 'dealerworker', 'lasning'] as const) {
    await assert.rejects(som(roll).query('UPDATE studio.scenes SET saved_at = now()'), { code: '42501' }, `${roll} skriver`);
    await assert.rejects(som(roll).query('SELECT saved_at FROM studio.scenes'), { code: '42501' }, `${roll} läser`);
  }
});
