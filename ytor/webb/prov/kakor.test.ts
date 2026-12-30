import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { egnaKakor, harKaka, KAKNAMN } from '../kakor.ts';

test('kakorna heter som i grund/konton, och bara de tre följer med', () => {
  const kod = readFileSync(join(import.meta.dirname, '../../../grund/konton/kaka.ts'), 'utf8');
  const rad = /const NAMN: [^=]*= \{([^}]*)\}/.exec(kod)?.[1] ?? '';
  assert.deepEqual(Object.fromEntries([...rad.matchAll(/(\w+): '([^']+)'/g)].map(([, yta, namn]) => [yta, namn])), KAKNAMN);

  const inkomna = new Headers({ cookie: `annan=1; ${KAKNAMN.player}=a=b;${KAKNAMN.scout}x=2; ${KAKNAMN.scout} =c`, accept: 'text/html' });
  assert.deepEqual([harKaka(inkomna, 'player'), harKaka(inkomna, 'scout'), harKaka(inkomna, 'operator'), harKaka(new Headers(), 'player')], [true, true, false, false]);
  const nya = egnaKakor(inkomna);
  assert.equal(nya.get('cookie'), `${KAKNAMN.player}=a=b; ${KAKNAMN.scout} =c`);
  assert.equal(nya.get('accept'), 'text/html');
  assert.equal(egnaKakor(inkomna, ['player']).get('cookie'), `${KAKNAMN.player}=a=b`);
  assert.equal(egnaKakor(inkomna, ['operator']).has('cookie'), false);
  assert.ok(inkomna.get('cookie')?.startsWith('annan=1'), 'de inkomna huvudena är orörda');
  assert.equal(egnaKakor(new Headers({ cookie: 'annan=1' })).has('cookie'), false);
});
