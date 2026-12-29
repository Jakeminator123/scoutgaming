import assert from 'node:assert/strict';
import test from 'node:test';
import * as dorren from '@scout/grund-databas';
import { type Databaspool, kravLasbevis, type Lasbevis, type Lasomfang, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import * as utfardandet from '@scout/grund-databas/utfarda';

const { utfardaLasbevis } = utfardandet;
const ogiltig = { name: 'Lagringsfel', kod: 'ogiltig_transaktion' };
const bolagA: Lasomfang = { slag: 'bolag', bolagId: 'bolag-a' };

/** Beviset prövas utan databas. satser visar att varken utfärdandet eller prövningen ställer en fråga. */
function provpool(): { pool: Databaspool; satser: string[] } {
  const satser: string[] = [];
  const query = async (sql: string) => {
    satser.push(sql);
    return { rows: [], rowCount: 0, command: sql };
  };
  return { satser, pool: { query, connect: async () => ({ query, release: () => {} }), end: async () => {} } };
}

const nekad = (fel: unknown): boolean => {
  assert.ok(fel instanceof SakertFel);
  assert.deepEqual([fel.kod, fel.status], ['nekad', 403]);
  assert.doesNotMatch(fel.message, /bolag-|spelare-|rapport/);
  return true;
};

test('beviset ger exakt det omfång det gavs för, i hela transaktionen', async () => {
  const { pool, satser } = provpool();
  const omfang: readonly Lasomfang[] = [{ slag: 'alla' }, bolagA, { slag: 'spelare', spelarId: 'spelare-1' }];
  await transaktion(pool, async (tx) => {
    for (const ett of omfang) {
      const bevis = utfardaLasbevis(tx, ett, 'rapport.lasa');
      assert.deepEqual(kravLasbevis(tx, bevis, ['spelare.lasa', 'rapport.lasa']), ett);
      // Nästlat arbete på samma pool är samma transaktion.
      assert.deepEqual(await transaktion(pool, async (inre) => kravLasbevis(inre, bevis, ['rapport.lasa'])), ett);
    }
    const nastlat = await transaktion(pool, async (inre) => utfardaLasbevis(inre, bolagA, 'rapport.lasa'));
    assert.deepEqual(kravLasbevis(tx, nastlat, ['rapport.lasa']), bolagA);
  });
  assert.deepEqual([satser.length, satser.at(-1)], [2, 'COMMIT']);
});

test('omfånget går inte att byta efteråt', async () => {
  await transaktion(provpool().pool, async (tx) => {
    const omfang = { slag: 'bolag' as const, bolagId: 'bolag-a' };
    const bevis = utfardaLasbevis(tx, omfang, 'rapport.lasa');
    omfang.bolagId = 'bolag-b';
    const last = kravLasbevis(tx, bevis, ['rapport.lasa']);
    assert.deepEqual(last, bolagA);
    assert.throws(() => Object.assign(last, { bolagId: 'bolag-b' }), TypeError);
    assert.deepEqual(kravLasbevis(tx, bevis, ['rapport.lasa']), bolagA);
  });
});

test('ett påhittat bevis nekas', async () => {
  await transaktion(provpool().pool, async (tx) => {
    const akta = utfardaLasbevis(tx, bolagA, 'rapport.lasa');
    // Typkontrollen nekar ett bevis som är skrivet för hand, och ett glömt.
    // @ts-expect-error ett tomt objekt är inget bevis
    assert.throws(() => kravLasbevis(tx, {}, ['rapport.lasa']), nekad);
    // @ts-expect-error ett glömt bevis
    assert.throws(() => kravLasbevis(tx, undefined, ['rapport.lasa']), nekad);
    // Med as går det förbi typerna, men inte förbi registret.
    for (const pahittat of [{ tx, omfang: bolagA, ratt: 'rapport.lasa' }, { ...akta }, Object.create(akta), 'alla', null]) {
      assert.throws(() => kravLasbevis(tx, pahittat as Lasbevis, ['rapport.lasa']), nekad);
    }
  });
});

test('ett bevis ur en annan transaktion nekas, både en som är slut och en som pågår', async () => {
  const { pool } = provpool();
  const given = Promise.withResolvers<[Tx, Lasbevis]>();
  const slapp = Promise.withResolvers<void>();
  const forsta = transaktion(pool, async (tx) => {
    const bevis = utfardaLasbevis(tx, bolagA, 'rapport.lasa');
    given.resolve([tx, bevis]);
    await slapp.promise;
    // Den egna transaktionen är orörd av att någon annan försökte.
    assert.deepEqual(kravLasbevis(tx, bevis, ['rapport.lasa']), bolagA);
  });
  const [annanTx, bevis] = await given.promise;
  const provaIEnNy = () =>
    transaktion(pool, async (tx) => {
      assert.throws(() => kravLasbevis(tx, bevis, ['rapport.lasa']), nekad);
      // Den andra transaktionens tx hjälper inte heller.
      assert.throws(() => kravLasbevis(annanTx, bevis, ['rapport.lasa']), ogiltig);
    });
  await provaIEnNy();
  slapp.resolve();
  await forsta;
  await provaIEnNy();
  assert.throws(() => kravLasbevis(annanTx, bevis, ['rapport.lasa']), ogiltig, 'beviset dör med transaktionen');
});

test('fel rätt nekas', async () => {
  await transaktion(provpool().pool, async (tx) => {
    const bevis = utfardaLasbevis(tx, { slag: 'alla' }, 'rapport.lasa');
    for (const ratter of [[], ['rapport.lasa_alla'], ['rapport'], ['spelare.lasa', 'team.lasa']]) {
      assert.throws(() => kravLasbevis(tx, bevis, ratter), nekad, ratter.join());
    }
  });
});

test('ett bevis ges bara i den öppna transaktion som koden står i', async () => {
  const { pool } = provpool();
  let kvar: Tx | undefined;
  await transaktion(pool, async (tx) => {
    kvar = tx;
    const pahittad: Tx = { query: tx.query, lage: tx.lage };
    assert.throws(() => utfardaLasbevis(pahittad, bolagA, 'rapport.lasa'), ogiltig);
  });
  assert.throws(() => utfardaLasbevis(kvar!, bolagA, 'rapport.lasa'), ogiltig);

  // En transaktion som redan har fallit ger felet som fällde den.
  const felet = new Error('fel i det nästlade');
  await assert.rejects(
    transaktion(pool, async (tx) => {
      const bevis = utfardaLasbevis(tx, bolagA, 'rapport.lasa');
      await transaktion(pool, () => Promise.reject(felet)).catch(() => {});
      assert.throws(() => utfardaLasbevis(tx, bolagA, 'rapport.lasa'), (fel) => fel === felet);
      assert.throws(() => kravLasbevis(tx, bevis, ['rapport.lasa']), (fel) => fel === felet);
    }),
    (fel) => fel === felet,
  );
});

test('bara den egna dörren utfärdar bevis, och huvuddörren lämnar inte ut registret', () => {
  assert.deepEqual(Object.keys(utfardandet), ['utfardaLasbevis']);
  assert.ok('kravLasbevis' in dorren);
  for (const namn of ['utfardaLasbevis', 'UTFARDADE', 'kravOppen']) assert.ok(!(namn in dorren), namn);
});
