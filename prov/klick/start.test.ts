// Startprogrammets flaggor, mappen som prövas före bygget och det som skrivs ut. Hela starten prövas i startat/sidan/start.test.ts.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MAPPFIL } from '@scout/innehall-dockor/mapp';
import { besked, lasFlaggor, startaAllt } from './start.ts';
import { brevtext } from './startprogram/brevladan.ts';
import { skrivDockmapp } from './startprogram/dockmapp.ts';

test('utan flaggor byggs webben och lobbyn är tom, och en okänd flagga stoppar starten', () => {
  assert.deepEqual(lasFlaggor([]), { bygg: true, medSpel: false });
  assert.deepEqual(lasFlaggor(['--med-spel']), { bygg: true, medSpel: true });
  assert.deepEqual(lasFlaggor(['--utan-bygge', '--med-spel']), { bygg: false, medSpel: true });
  assert.throws(() => lasFlaggor(['--med-spel', '--med-spell']), /--med-spell finns inte.*--med-spel och --utan-bygge/);
  // Kartan i studion visar dockan också utan spelen.
  assert.deepEqual(lasFlaggor(['--docka', 'dockan']), { bygg: true, medSpel: false, docka: 'dockan' });
});

test('mapparna och porten läses med sina värden, och ett värde som saknas eller är fel stoppar starten', () => {
  assert.deepEqual(lasFlaggor(['--filer', 'bordet', '--utan-bygge', '--bilder', 'rummen', '--docka', 'dockan', '--port', '4670']), {
    bygg: false, medSpel: false, filer: 'bordet', bilder: 'rummen', docka: 'dockan', port: 4670,
  });
  assert.deepEqual(lasFlaggor(['--med-spel', '--docka', 'dockan']), { bygg: true, medSpel: true, docka: 'dockan' });
  assert.throws(() => lasFlaggor(['--docka', '--med-spel']), /--docka ska ha en mapp efter sig/);
  assert.throws(() => lasFlaggor(['--filer']), /--filer ska ha en mapp efter sig/);
  assert.throws(() => lasFlaggor(['--docka']), /--docka ska ha en mapp efter sig/);
  // Annars hade nästa flagga blivit namnet på mappen.
  assert.throws(() => lasFlaggor(['--bilder', '--med-spel']), /--bilder ska ha en mapp efter sig/);
  assert.throws(() => lasFlaggor(['--port', '']), /--port ska ha ett nummer efter sig/);
  assert.throws(() => lasFlaggor(['--port', '4670', '--port', '4673']), /--port står två gånger/);
  assert.throws(() => lasFlaggor(['bordet']), /bordet finns inte/);
  for (const port of ['0', '80', '1023', '65532', '4670.5', '4e3', 'fyra']) assert.throws(() => lasFlaggor(['--port', port]), /heltal från 1024 till 65531/, port);
  for (const port of [1024, 65_531]) assert.equal(lasFlaggor(['--port', String(port)]).port, port);
});

test('med spelen stoppar en ofullständig dockmapp starten före bygget, och utan dem räcker den till kartan', async (t) => {
  const docka = await mkdtemp(join(tmpdir(), 'scout-start-'));
  t.after(() => rm(docka, { recursive: true, force: true }));
  await skrivDockmapp(docka);
  // Bygget är det första som ser avbrottet. Kommer starten dit är mappen godtagen, och inget byggs eller startas.
  const starta = (medSpel: boolean): Promise<unknown> => startaAllt({ medSpel, docka, avbryt: AbortSignal.abort() });
  const framTillBygget = { name: 'AbortError' };
  await assert.rejects(starta(true), framTillBygget);

  await rm(join(docka, (await readdir(docka)).find((namn) => namn.endsWith('.bakad'))!));
  await assert.rejects(starta(true), /ingen fil som stämmer med rörelsen/);
  await rm(join(docka, MAPPFIL));
  await assert.rejects(starta(true), /saknar uppgifterna om dockan/);
  await assert.rejects(starta(false), framTillBygget);
});

test('--paket är en mapp, och en som inte finns stoppar starten före bygget med en mening utan sökvägen', async (t) => {
  assert.deepEqual(lasFlaggor(['--paket', 'paketet', '--utan-bygge']), { bygg: false, medSpel: false, paket: 'paketet' });
  for (const fel of [['--paket'], ['--paket', '--med-spel']]) assert.throws(() => lasFlaggor(fel), /--paket ska ha en mapp efter sig/, fel.join(' '));
  assert.throws(() => lasFlaggor(['--paketet', 'paketet']), /--paketet finns inte\. Välj bland .*--paket,/);

  const paket = await mkdtemp(join(tmpdir(), 'scout-paket-'));
  t.after(() => rm(paket, { recursive: true, force: true }));
  const starta = (mapp: string): Promise<unknown> => startaAllt({ paket: mapp, avbryt: AbortSignal.abort() });
  await assert.rejects(starta(join(paket, 'finns-inte')), { message: 'Mappen i --paket finns inte.' });
  await assert.rejects(starta(paket), { name: 'AbortError' });
});

test('--egen-docka går bara ihop med --med-spel, och stoppar annars starten före bygget', async () => {
  assert.deepEqual(lasFlaggor(['--med-spel', '--egen-docka']), { bygg: true, medSpel: true, egenDocka: true });
  assert.deepEqual(lasFlaggor(['--egen-docka', '--utan-bygge', '--med-spel', '--port', '4720']), { bygg: false, medSpel: true, egenDocka: true, port: 4720 });
  for (const fel of [['--egen-docka'], ['--egen-docka', '--utan-bygge']]) assert.throws(() => lasFlaggor(fel), { message: 'Flaggan --egen-docka går bara ihop med --med-spel.' });
  assert.throws(() => lasFlaggor(['--med-spel', '--egen-dockan']), /--egen-dockan finns inte\. Välj bland .*--egen-docka,/);
  await assert.rejects(startaAllt({ egenDocka: true, avbryt: AbortSignal.abort() }), { message: 'Flaggan --egen-docka går bara ihop med --med-spel.' });
});

test('utskriften säger var båda lobbyerna är, och hur de fylls när de är tomma', () => {
  const igang = { adress: 'http://localhost:4440', konton: [{ namn: 'prov', losenord: 'hittepå', vad: 'Scout' }], filer: { provbord: true, provrum: true, provdocka: true } };
  for (const medSpel of [false, true]) {
    const text = besked(igang, medSpel);
    for (const ord of ['http://localhost:4440/lobby', 'http://localhost:4440/provbolaget', 'prov', 'hittepå']) assert.ok(text.includes(ord), ord);
    assert.equal(text.includes('--med-spel'), !medSpel);
  }
});

test('utskriften säger var studions scen och karta är, och när bordet, rummen eller dockan inte är de riktiga', () => {
  for (const [provbord, provrum, provdocka] of [[true, true, true], [true, false, false], [false, true, false], [false, false, true], [false, false, false]] as const) {
    const text = besked({ adress: 'http://localhost:4670', konton: [], filer: { provbord, provrum, provdocka } }, true);
    for (const steg of ['4-gra-studio', '3-rorelser']) assert.ok(text.includes(`http://localhost:4670/studio/${steg}`), steg);
    assert.deepEqual([/provbord.*--filer/.test(text), /provrum.*--bilder/.test(text), /provdocka.*--docka/.test(text)], [provbord, provrum, provdocka]);
  }
});

test('med spelen säger utskriften var Dealerbordet är, och att dealern där är en provdocka när --docka saknas', () => {
  const text = (provdocka: boolean, ...val: [medSpel: boolean, dealerbordet?: boolean]) => {
    const allt = besked({ adress: 'http://localhost:4440', konton: [], filer: { provbord: true, provrum: true, provdocka } }, ...val);
    return [allt.includes('http://localhost:4440/provbolaget/blackjack/dealerbordet'), /Dealern vid Dealerbordet .*provdocka.*--docka/.test(allt)];
  };
  assert.deepEqual([text(true, false), text(true, true), text(false, true)], [[false, false], [true, true], [true, false]]);
  // Demospelet har spelbord men lägger inte ut Dealerbordet.
  assert.deepEqual(text(true, true, false), [false, false]);
});

test('utskriften säger hur Glömt lösenordet provas, och länken säger vem den är till och hur länge den gäller', () => {
  for (const medSpel of [false, true]) {
    const text = besked({ adress: 'http://localhost:4440', konton: [], filer: { provbord: false, provrum: false, provdocka: false } }, medSpel);
    assert.match(text, /bolagets användarnamn\. Länken skrivs ut här, och inget mejl skickas\.\nScouts provkonto har ingen e-postadress/);
  }
  const adress = 'http://localhost:4440/logga-in/valj-losenord?t=prov';
  const rader = brevtext({ typ: 'lokalt-brev', till: 'bolag@prov.test', adress }).split('\n');
  // Ensam på sin rad: annars följer ett skiljetecken med när den markeras.
  assert.ok(rader.includes(adress));
  assert.match(rader.join(' '), /bolag@prov\.test.*2 timmar och en gång/);
});
