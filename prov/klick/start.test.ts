// Startprogrammets flaggor och det som skrivs ut. Hela starten prövas i startat/sidan/start.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { besked, lasFlaggor } from './start.ts';

test('utan flaggor byggs webben och lobbyn är tom, och en okänd flagga stoppar starten', () => {
  assert.deepEqual(lasFlaggor([]), { bygg: true, medSpel: false });
  assert.deepEqual(lasFlaggor(['--med-spel']), { bygg: true, medSpel: true });
  assert.deepEqual(lasFlaggor(['--utan-bygge', '--med-spel']), { bygg: false, medSpel: true });
  assert.throws(() => lasFlaggor(['--med-spel', '--med-spell']), /--med-spell finns inte.*--med-spel och --utan-bygge/);
  assert.throws(() => lasFlaggor(['--docka', 'dockan']), /--docka behöver --med-spel/);
});

test('mapparna och porten läses med sina värden, och ett värde som saknas eller är fel stoppar starten', () => {
  assert.deepEqual(lasFlaggor(['--filer', 'bordet', '--utan-bygge', '--bilder', 'rummen', '--port', '4670']), {
    bygg: false, medSpel: false, filer: 'bordet', bilder: 'rummen', port: 4670,
  });
  assert.deepEqual(lasFlaggor(['--med-spel', '--docka', 'dockan']), { bygg: true, medSpel: true, docka: 'dockan' });
  assert.throws(() => lasFlaggor(['--docka', '--med-spel']), /--docka ska ha en mapp efter sig/);
  assert.throws(() => lasFlaggor(['--filer']), /--filer ska ha en mapp efter sig/);
  // Annars hade nästa flagga blivit namnet på mappen.
  assert.throws(() => lasFlaggor(['--bilder', '--med-spel']), /--bilder ska ha en mapp efter sig/);
  assert.throws(() => lasFlaggor(['--port', '']), /--port ska ha ett nummer efter sig/);
  assert.throws(() => lasFlaggor(['--port', '4670', '--port', '4673']), /--port står två gånger/);
  assert.throws(() => lasFlaggor(['bordet']), /bordet finns inte/);
  for (const port of ['0', '80', '1023', '65532', '4670.5', '4e3', 'fyra']) assert.throws(() => lasFlaggor(['--port', port]), /heltal från 1024 till 65531/, port);
  for (const port of [1024, 65_531]) assert.equal(lasFlaggor(['--port', String(port)]).port, port);
});

test('utskriften säger var båda lobbyerna är, och hur de fylls när de är tomma', () => {
  const igang = { adress: 'http://localhost:4440', konton: [{ namn: 'prov', losenord: 'hittepå', vad: 'Scout' }], filer: { provbord: true, provrum: true } };
  for (const medSpel of [false, true]) {
    const text = besked(igang, medSpel);
    for (const ord of ['http://localhost:4440/lobby', 'http://localhost:4440/provbolaget', 'prov', 'hittepå']) assert.ok(text.includes(ord), ord);
    assert.equal(text.includes('--med-spel'), !medSpel);
  }
});

test('utskriften säger var studions scen är, och när bordet eller rummen inte är de riktiga', () => {
  for (const [provbord, provrum] of [[true, true], [true, false], [false, true], [false, false]] as const) {
    const text = besked({ adress: 'http://localhost:4670', konton: [], filer: { provbord, provrum } }, true);
    assert.ok(text.includes('http://localhost:4670/studio/4-gra-studio'));
    assert.deepEqual([/provbord.*--filer/.test(text), /provrum.*--bilder/.test(text)], [provbord, provrum]);
  }
});

test('med spelen säger utskriften var Dealerbordet är, och att dealern är en provdocka när --docka saknas', () => {
  const igang = { adress: 'http://localhost:4440', konton: [], filer: { provbord: true, provrum: true } };
  const text = (medSpel: boolean, docka?: string) => {
    const allt = besked(igang, medSpel, docka);
    assert.ok(!allt.includes('min-mapp'), 'mappens namn skrivs aldrig ut');
    return [allt.includes('http://localhost:4440/provbolaget/blackjack/dealerbordet'), /provdocka.*--docka/.test(allt)];
  };
  assert.deepEqual([text(false), text(true), text(true, 'min-mapp')], [[false, false], [true, true], [true, false]]);
});
