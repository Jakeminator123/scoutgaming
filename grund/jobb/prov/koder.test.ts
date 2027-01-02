// Payload, recept, framsteg och felkod: bara id:n, avtryck, tal och koder. Ett namn eller fri text kommer aldrig in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JobbFel } from '../fel.ts';
import { KODFALT, MALORD, provaFelkod, provaFramsteg, provaKoder, provaMal } from '../koder.ts';
import { FELKODER } from '../typer.ts';
import { nyttId } from './hjalp.ts';

const AVTRYCK = 'a1'.repeat(32);
const HEMLIGT = 'Förnamn Efternamn';

/** Felet pekar på fältet. Värdet finns varken i texten, i JSON eller i orsaken. */
const felPa = (falt: string, varde?: string) => (fel: unknown): boolean => {
  assert.ok(fel instanceof JobbFel);
  assert.deepEqual([fel.kod, fel.status, fel.falt], ['felformad', 400, falt]);
  if (varde !== undefined) {
    for (const text of [String(fel.stack), JSON.stringify(fel), String(fel.cause)]) assert.ok(!text.includes(varde), text);
  }
  return true;
};

test('id:n, avtryck, tal och koder i sina fält godtas, och svaret är en egen kopia', () => {
  const inne = {
    rorelser: [{ rorelseId: nyttId(901), version: 2, handling: 'ge-kort', ankare: 'A3P1C1' }],
    dockaId: nyttId(902),
    avtryck: AVTRYCK,
    plats: null,
    spegla: false,
    skala: -0.25,
    steg: ['baka', 'spara'],
  };
  const ut = provaKoder(inne);
  assert.deepEqual(ut, inne);
  inne.rorelser[0]!.handling = HEMLIGT;
  assert.equal((ut.rorelser as { handling: string }[])[0]!.handling, 'ge-kort');
  assert.deepEqual(provaKoder({}), {});
});

test('ett namn, fri text och en kod i fel fält nekas, och felet bär fältet men aldrig värdet', () => {
  const nekade: [falt: string, varde: string][] = [
    ['handling', HEMLIGT],
    ['handling', 'ge kort'],
    ['handling', 'gå-hem'],
    ['handling', 'GÖR'],
    ['handling', 'ge-kort\n'],
    ['handling', ''],
    ['handling', 'a'.repeat(41)],
    ['handling', 'person@prov.test'],
    // Rätt form, men fältet får inte bära en kod.
    ['etikett', 'ge-kort'],
    ['mal', 'A3P1C1'],
    // Nästan ett id och nästan ett avtryck.
    ['dockaId', nyttId(901).slice(1)],
    ['dockaId', `${nyttId(901)} `],
    ['avtryck', 'a1'.repeat(31)],
    ['avtryck', 'g1'.repeat(32)],
  ];
  for (const [falt, varde] of nekade) {
    const vad = `${falt}: ${JSON.stringify(varde)}`;
    const dolt = varde.length > 3 ? varde : undefined;
    assert.throws(() => provaKoder({ [falt]: varde }), felPa(`payload.${falt}`, dolt), vad);
    assert.throws(() => provaKoder({ val: [1, { [falt]: varde }] }, 'recept'), felPa(`recept.val[1].${falt}`, dolt), vad);
    assert.throws(() => provaKoder({ [falt]: [varde] }), felPa(`payload.${falt}[0]`, dolt), vad);
  }
});

test('ett fältnamn med fel form nekas utan att skrivas ut', () => {
  for (const namn of [HEMLIGT, 'Handling', 'fält', 'ett falt', 'a-b', '1a', '', 'a'.repeat(41)]) {
    assert.throws(() => provaKoder({ yttre: { [namn]: 1 } }), felPa('payload.yttre', namn === HEMLIGT ? namn : undefined), namn);
  }
});

test('det som inte är ett objekt av enkla värden nekas', () => {
  for (const varde of [null, undefined, 1, 'ge-kort', nyttId(901), [], [1], new Date(0), new Map(), () => 1]) {
    assert.throws(() => provaKoder(varde), felPa('payload'));
  }
  const cykel: Record<string, unknown> = {};
  cykel.sig = cykel;
  for (const del of [Number.NaN, Number.POSITIVE_INFINITY, undefined, 1n, new Date(0), cykel]) assert.throws(() => provaKoder({ del }), felPa('payload'));
  for (const i of [null, true, [1]]) assert.throws(() => provaKoder({ del: [i] }), felPa('payload.del[0]'));
});

test('en payload över databasens gräns nekas', () => {
  // Varje id tar 40 tecken i databasens text: citattecken, komma och blanksteg.
  const lista = (antal: number) => ({ ids: Array.from({ length: antal }, () => nyttId(901)) });
  assert.ok(provaKoder(lista(409)));
  assert.throws(() => provaKoder(lista(410)), felPa('payload'));
});

test('listan över kodfält är kort och har inget fält som en människa fyller i', () => {
  assert.deepEqual([...KODFALT], ['steg', 'handling', 'riktning', 'ankare', 'ankarversion', 'kamera', 'handprofil']);
});

test('målet är id:n, avtryck, tal och ord ur listan, aldrig ett namn', () => {
  assert.deepEqual([...MALORD], ['person', 'dealer', 'version', 'fil', 'rorelse', 'kop', 'tagning', 'klipp', 'bygge']);
  for (const mal of [`dealer/${nyttId(901)}/3`, `dealer:${nyttId(901)}:version:3`, `fil/${AVTRYCK}`, `dealer/${nyttId(901)}/kop/${nyttId(902)}`, `dealer/${nyttId(901)}/tagning/${nyttId(902)}`, `dealer/${nyttId(901)}/klipp/${nyttId(902)}`, `dealer/${nyttId(901)}/bygge/${nyttId(902)}`, nyttId(901), '123456789', 'version/0']) assert.equal(provaMal(mal), mal);
  const nekade = [
    'Fornamn-Efternamn', 'fornamn', `dealer/fornamn-efternamn/${nyttId(901)}`, `person:${nyttId(901)}:fornamn`, 'fornamn.efternamn', HEMLIGT,
    // Tio siffror kan vara ett personnummer.
    '1234567890', 'Dealer/1', 'dealer/', '/1', 'dealer//1', 'dealer/1\n', 'dealer-1', 'toString', nyttId(901).slice(1),
    // Samma mål skrivet på ett annat sätt hade gett ett jobb till.
    `dealer/${nyttId(901)}/03`, 'version/00', `dealer/${nyttId(901)}:3`, `dealer:${nyttId(901)}/3`,
  ];
  for (const mal of nekade) assert.throws(() => provaMal(mal), felPa('mal', mal.length > 8 ? mal : undefined), JSON.stringify(mal));
  const langt = Array.from({ length: 6 }, () => nyttId(901)).join('/');
  for (const varde of ['', langt, null, undefined, 1, ['dealer']]) assert.throws(() => provaMal(varde), felPa('mal'));
});

test('framsteget är ett steg och tal', () => {
  const framsteg = { steg: 'bakar', tal: { klara: 3, av: 71 } };
  assert.deepEqual(provaFramsteg(framsteg), framsteg);
  assert.deepEqual(provaFramsteg({ steg: 'bakar', tal: {} }), { steg: 'bakar', tal: {} });
  const nekade: [unknown, string][] = [
    [{ steg: HEMLIGT, tal: {} }, 'framsteg.steg'],
    [{ steg: 1, tal: {} }, 'framsteg.steg'],
    [{ tal: {} }, 'framsteg.steg'],
    [{ steg: 'bakar' }, 'framsteg.tal'],
    [{ steg: 'bakar', tal: [1] }, 'framsteg.tal'],
    [{ steg: 'bakar', tal: { klara: nyttId(901) } }, 'framsteg.tal'],
    [{ steg: 'bakar', tal: { klara: HEMLIGT } }, 'framsteg.tal.klara'],
    [{ steg: 'bakar', tal: {}, mer: 1 }, 'framsteg'],
    [null, 'framsteg'],
  ];
  for (const [varde, falt] of nekade) assert.throws(() => provaFramsteg(varde), felPa(falt, HEMLIGT), JSON.stringify(varde));
});

test('en felkod är ett ord ur listan', () => {
  for (const kod of FELKODER) assert.equal(provaFelkod(kod), kod);
  for (const varde of ['Avbruten', 'avbruten ', 'toString', HEMLIGT, '', null, undefined, 0]) assert.throws(() => provaFelkod(varde), felPa('kod', HEMLIGT));
});
