import assert from 'node:assert/strict';
import test, { after, type TestContext } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { lasOmAktor } from '@scout/grund-konton';
import { lasSession } from '@scout/grund-konton/kanal';
import { nyPglite } from '@scout/prov-databas';
import { provaktor, type Provperson } from './aktor.ts';
import { ID, laggInFixtur, NU } from './index.ts';

const db = await nyPglite({ after } as unknown as TestContext);
await laggInFixtur(db.pool);

const PERSONER = [
  ...Object.entries(ID.konton).map(([vem, id]) => [vem, id, vem === 'scout' ? 'scout' : 'operator'] as const),
  ...Object.entries(ID.spelare).map(([vem, id]) => [vem, id, 'player'] as const),
];

// Det avstängda medlemskapet loggar också in här. Bolaget prövas i grund/bolag.
test('varje person i fixturen loggar in och går att läsa om i en transaktion', async () => {
  assert.equal(PERSONER.length, 14);
  for (const [vem, id, slag] of PERSONER) {
    const { aktor, huvuden } = await provaktor(db, vem as Provperson);
    assert.deepEqual([aktor.slag, aktor.kontoId], [slag, id], vem);
    assert.match(huvuden.get('cookie') ?? '', /^__Host-[a-z]+=[0-9a-f]{64}$/);
    await transaktion(db.som('webb'), (tx) => lasOmAktor(tx, aktor));
  }
});

test('Scout får vyn chef om inget annat sägs, och kakan går att använda igen', async () => {
  const chef = await provaktor(db, 'scout');
  const utvecklare = await provaktor(db, 'scout', { vy: 'utvecklare' });
  assert.ok(chef.aktor.slag === 'scout' && utvecklare.aktor.slag === 'scout');
  assert.deepEqual([chef.aktor.vy, utvecklare.aktor.vy], ['chef', 'utvecklare']);
  const igen = await lasSession<'scout'>(db.som('spelserver'), chef.huvuden, { yta: 'scout', vy: 'utvecklare', nu: NU });
  assert.equal(igen?.session, chef.aktor.session);
});

test('en person som inte får logga in ger ett fel som säger vem', async () => {
  await db.pool.query("UPDATE identity.accounts SET status = 'blocked' WHERE id = $1", [ID.konton.bLasare]);
  await assert.rejects(provaktor(db, 'bLasare'), { message: 'bLasare kunde inte logga in: ej_inloggad' });
});
