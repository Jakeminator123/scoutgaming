// Startprogrammets flaggor och det som skrivs ut. Hela starten prövas i startat/sidan/start.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { besked, lasFlaggor } from './start.ts';

test('utan flaggor byggs webben och lobbyn är tom, och en okänd flagga stoppar starten', () => {
  assert.deepEqual(lasFlaggor([]), { bygg: true, medSpel: false });
  assert.deepEqual(lasFlaggor(['--med-spel']), { bygg: true, medSpel: true });
  assert.deepEqual(lasFlaggor(['--utan-bygge', '--med-spel']), { bygg: false, medSpel: true });
  assert.throws(() => lasFlaggor(['--med-spel', '--med-spell']), /--med-spell finns inte.*--med-spel och --utan-bygge/);
});

test('utskriften säger var båda lobbyerna är, och hur de fylls när de är tomma', () => {
  const igang = { adress: 'http://localhost:4440', konton: [{ namn: 'prov', losenord: 'hittepå', vad: 'Scout' }] };
  for (const medSpel of [false, true]) {
    const text = besked(igang, medSpel);
    for (const ord of ['http://localhost:4440/lobby', 'http://localhost:4440/provbolaget', 'prov', 'hittepå']) assert.ok(text.includes(ord), ord);
    assert.equal(text.includes('--med-spel'), !medSpel);
  }
});
