// Väntan styrs av provet, aldrig av klockan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jamnTid } from '../jamn-tid.ts';

/** Låter allt som redan är klart hinna köras. */
const nastaVarv = (): Promise<void> => new Promise((klar) => void setImmediate(klar));

function vantan(): { vanta: () => Promise<void>; slapp: () => void; antal: () => number } {
  const { promise, resolve } = Promise.withResolvers<void>();
  let antal = 0;
  return { vanta: () => (antal++, promise), slapp: resolve, antal: () => antal };
}

test('varken ett ja eller ett nej kommer före den fasta tiden, och inget skrivs i loggen', async () => {
  const fel = new Error('nej');
  const fall: [() => Promise<string>, unknown][] = [[async () => 'ja', { varde: 'ja' }], [() => Promise.reject(fel), { fel }]];
  for (const [gor, vantat] of fall) {
    const { vanta, slapp, antal } = vantan();
    const rader: string[] = [];
    let svarat = false;
    const svaret = jamnTid(gor, { vanta, logg: (rad) => void rader.push(rad) })
      .then((varde) => ({ varde }), (nej: unknown) => ({ fel: nej })).finally(() => void (svarat = true));
    await nastaVarv();
    assert.deepEqual([svarat, antal()], [false, 1]);
    slapp();
    assert.deepEqual(await svaret, vantat);
    assert.deepEqual(rader, []);
  }
});

test('ett arbete som tar längre än den fasta tiden ger en rad i loggen, utan vad som gjordes', async () => {
  const fall: [(klar: PromiseWithResolvers<string>) => void, unknown][] = [
    [({ resolve }) => resolve('hemligt-namn'), { varde: 'hemligt-namn' }],
    [({ reject }) => reject(new Error('hemligt-namn')), { fel: 'hemligt-namn' }],
  ];
  for (const [avsluta, vantat] of fall) {
    const arbetet = Promise.withResolvers<string>();
    const rader: string[] = [];
    const svaret = jamnTid(() => arbetet.promise, { vanta: async () => {}, logg: (rad) => void rader.push(rad) })
      .then((varde) => ({ varde }), (nej: Error) => ({ fel: nej.message }));
    await nastaVarv();
    assert.deepEqual(rader, []);
    avsluta(arbetet);
    assert.deepEqual(await svaret, vantat);
    assert.deepEqual(rader, ['{"handelse":"fast_tid_rackte_inte","tid":1500}']);
  }
});

test('väntan börjar före arbetet, och arbetet körs en gång', async () => {
  const ordning: string[] = [];
  await jamnTid(async () => void ordning.push('arbetet'), { vanta: async () => void ordning.push('väntan'), logg: () => {} });
  assert.deepEqual(ordning, ['väntan', 'arbetet']);
});

test('utan ett eget val är tiden 1 500 millisekunder', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let svarat = false;
  const svaret = jamnTid(async () => 'ja').finally(() => void (svarat = true));
  t.mock.timers.tick(1499);
  await nastaVarv();
  assert.equal(svarat, false);
  t.mock.timers.tick(1);
  assert.equal(await svaret, 'ja');
});
