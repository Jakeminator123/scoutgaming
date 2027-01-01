// Kroppen till rutten för bockarna och besluten om en docka. Rutten mot en riktig databas provas i
// prov/klick/startat/studion/uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOCKDELAR, RORELSEPROVET } from '@scout/innehall-dockor/format';
import { lasGranskafraga } from '../app/api/dockor/[id]/granska/indata.ts';
import type { Granskafraga } from '../dockrutter.ts';

const BESLUT = ['godkann', 'godkann-inte'] as const;
const FILER = RORELSEPROVET.map((_, nr) => `00000000-0000-4000-a000-00000000000${nr}`);

test('en bock har version, del och filerna i provet, och ett beslut bara version', () => {
  const ratta: Granskafraga[] = [...DOCKDELAR.map((del) => ({ version: 3, gor: 'bocka', del, filer: FILER }) as const), ...BESLUT.map((gor) => ({ version: 1, gor }))];
  assert.equal(ratta.length, 5);
  for (const ratt of ratta) assert.deepEqual(lasGranskafraga({ ...ratt }), ratt);
});

test('ett fält som saknas, är för mycket eller har fel värde nekas', () => {
  const bock = { version: 1, gor: 'bocka', del: 'ogon', filer: FILER };
  const trasiga: unknown[] = [
    null, [], {}, 'godkann', { version: 1 }, { gor: 'godkann' }, { version: 1, gor: 'bocka' }, { version: 1, del: 'ogon' }, { gor: 'bocka', del: 'ogon', filer: FILER },
    { version: 1, gor: 'bocka', del: 'ogon' }, { version: 1, gor: 'bocka', filer: FILER },
    ...['mun', 'Ogon', '', null, undefined, ['ogon'], 0].map((del) => ({ ...bock, del })),
    ...[[], FILER.slice(1), [...FILER, FILER[0]], [...FILER.slice(1), 'x'], [...FILER.slice(1), null], FILER.join(), { ...FILER }, null].map((filer) => ({ ...bock, filer })),
    ...['godkand', 'GODKANN', 'toString', '', null, ['godkann']].map((gor) => ({ version: 1, gor })),
    ...BESLUT.flatMap((gor) => [{ ...bock, gor }, { version: 1, gor, del: undefined }, { version: 1, gor, filer: FILER }]),
  ];
  for (const ra of trasiga) assert.equal(lasGranskafraga(ra), null, JSON.stringify(ra));
  for (const ratt of [bock, ...BESLUT.map((gor) => ({ version: 1, gor }))]) {
    for (const version of [0, -1, 1.5, '1', null, [1], NaN, Infinity, 2 ** 53]) assert.equal(lasGranskafraga({ ...ratt, version }), null, `${ratt.gor} ${String(version)}`);
    // Kontot, grinden och dockan kommer aldrig ur kroppen.
    for (const extra of ['av', 'personfilerOppna', 'dealerId', 'nu']) assert.equal(lasGranskafraga({ ...ratt, [extra]: 'x' }), null, `${ratt.gor} ${extra}`);
  }
});
