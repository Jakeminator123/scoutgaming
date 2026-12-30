import assert from 'node:assert/strict';
import test from 'node:test';
import { hashaLosenord } from '@scout/grund-databas';
import { PROVLOSENORD } from '@scout/prov-fixtur';
import { provaLosenord } from '../losenord.ts';

const sparat = await hashaLosenord(PROVLOSENORD);
/** Kortaste tiden av tre, i millisekunder. Då syns inte en tillfällig paus i datorn. */
async function tid(arbete: () => Promise<unknown>): Promise<number> {
  const tider: number[] = [];
  for (let varv = 0; varv < 3; varv += 1) {
    const start = performance.now();
    await arbete();
    tider.push(performance.now() - start);
  }
  return Math.min(...tider);
}

test('rätt lösenord stämmer, och inget annat', async () => {
  assert.equal(await provaLosenord(PROVLOSENORD, sparat), true);
  for (const fel of ['', ` ${PROVLOSENORD}`, PROVLOSENORD.toUpperCase(), `${PROVLOSENORD}1`, 'x'.repeat(257)]) {
    assert.equal(await provaLosenord(fel, sparat), false, JSON.stringify(fel));
  }
});

test('ett lösenord med 256 tecken går att logga in med', async () => {
  const langt = 'å'.repeat(256);
  assert.equal(await provaLosenord(langt, await hashaLosenord(langt)), true);
});

test('ett konto som saknas är alltid nej och kostar lika lång tid som ett fel lösenord', async () => {
  assert.equal(await provaLosenord(PROVLOSENORD, null), false);
  assert.equal(await provaLosenord('', null), false);
  const [fel, saknas] = [await tid(() => provaLosenord('fel ord', sparat)), await tid(() => provaLosenord('fel ord', null))];
  // Utan beräkningen är svaret klart på en bråkdels millisekund. scrypt tar tiotals.
  assert.ok(saknas > fel / 4, `${saknas} ms mot ${fel} ms`);
});
