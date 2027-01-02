// En läsning per begäran. Att Next ger samma huvuden när en trasig sida ritas igen prövas i prov/klick/startat/sidan/start.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { perBegaran } from '../per-begaran.ts';

test('samma val läses en gång per begäran, också samtidigt, och aldrig från en annan begäran', async () => {
  const lasta: string[] = [];
  let nu = new Headers({ vem: 'a' });
  const las = perBegaran(async (huvuden, bolag: string | null, bord: string | null) => {
    lasta.push(`${huvuden.get('vem')} ${bolag} ${bord}`);
    return `${huvuden.get('vem')} ${bolag}`;
  }, async () => nu);
  assert.deepEqual(await Promise.all([las('alpha', null), las('alpha', null)]), ['a alpha', 'a alpha']);
  assert.equal(await las('alpha', null), 'a alpha');
  assert.deepEqual(lasta, ['a alpha null']);
  // Ett annat val är en egen läsning, också när orden ser lika ut.
  await las('alpha', 'null');
  await las(null, 'alpha');
  assert.equal(lasta.length, 3);
  // Lika innehåll räcker inte: det är en annan begäran.
  nu = new Headers({ vem: 'b' });
  assert.equal(await las('alpha', null), 'b alpha');
  nu = new Headers({ vem: 'b' });
  await las('alpha', null);
  assert.equal(lasta.length, 5);
});
