// Kroppen till rutten för bockarna och besluten om en docka. Rutten mot en riktig databas provas i
// prov/klick/startat/studion/uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOCKDELAR } from '@scout/innehall-dockor/format';
import { lasGranskafraga } from '../app/api/dockor/[id]/granska/indata.ts';
import type { Granskafraga } from '../dockrutter.ts';

const BESLUT = ['godkann', 'godkann-inte'] as const;

test('en bock har version och del, och ett beslut bara version', () => {
  const ratta: Granskafraga[] = [...DOCKDELAR.map((del) => ({ version: 3, gor: 'bocka', del }) as const), ...BESLUT.map((gor) => ({ version: 1, gor }))];
  assert.equal(ratta.length, 5);
  for (const ratt of ratta) assert.deepEqual(lasGranskafraga({ ...ratt }), ratt);
});

test('ett fält som saknas, är för mycket eller har fel värde nekas', () => {
  const bock = { version: 1, gor: 'bocka', del: 'ogon' };
  const trasiga: unknown[] = [
    null, [], {}, 'godkann', { version: 1 }, { gor: 'godkann' }, { version: 1, gor: 'bocka' }, { version: 1, del: 'ogon' }, { gor: 'bocka', del: 'ogon' },
    ...['mun', 'Ogon', '', null, undefined, ['ogon'], 0].map((del) => ({ ...bock, del })),
    ...['godkand', 'GODKANN', 'toString', '', null, ['godkann']].map((gor) => ({ version: 1, gor })),
    ...BESLUT.flatMap((gor) => [{ ...bock, gor }, { version: 1, gor, del: undefined }]),
  ];
  for (const ra of trasiga) assert.equal(lasGranskafraga(ra), null, JSON.stringify(ra));
  for (const ratt of [bock, ...BESLUT.map((gor) => ({ version: 1, gor }))]) {
    for (const version of [0, -1, 1.5, '1', null, [1], NaN, Infinity, 2 ** 53]) assert.equal(lasGranskafraga({ ...ratt, version }), null, `${ratt.gor} ${String(version)}`);
    // Kontot, grinden och dockan kommer aldrig ur kroppen.
    for (const extra of ['av', 'personfilerOppna', 'dealerId', 'nu']) assert.equal(lasGranskafraga({ ...ratt, [extra]: 'x' }), null, `${ratt.gor} ${extra}`);
  }
});
