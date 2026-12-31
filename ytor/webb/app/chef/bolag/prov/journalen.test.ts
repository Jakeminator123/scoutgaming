// Journalens sidmärke, besked och rader, utan databas. Vem som når vilka rader, och 25 åt gången, prövas i bolagsgrans.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Journalpost } from '@scout/grund-bolag';
import { SakertFel } from '@scout/grund-databas';
import { adressUr, aldrelank, journalbesked, lasFore, somHandelser } from '../journalen.ts';

const VID = new Date('2026-12-31T12:00:00Z');
const post = (nr: number, val: Partial<Journalpost>): Journalpost => ({
  nr, vid: VID, operatorId: 'bolag-a', aktorId: 'chefen', handling: 'game.paused', slag: 'game', id: 'spel-1', fore: 1, efter: 2, detalj: {}, ...val,
});
const NAMNEN: Parameters<typeof somHandelser>[1] = {
  bolagId: null,
  konton: new Map([
    ['chefen', { visningsnamn: 'Chefen' }], ['mejlnamn', { visningsnamn: 'kollega@scout.test' }], ['inbjuden', { visningsnamn: 'Inbjuden' }],
    ['bolagets', { visningsnamn: 'Inbjuden' }], ['okand', { visningsnamn: 'Inbjuden' }], ['spelaren', { visningsnamn: 'Spelaren' }],
  ]),
  namnlosa: new Map([['inbjuden', 'i***@scout.test'], ['bolagets', 'b***@bolaget.test']]),
  spelen: new Map([['spel-1', 'Kvällsbordet']]),
  bolagen: new Map([['bolag-a', { namn: 'Bolag A' }]]),
};

test('sidmärket bär vidare till äldre rader, och ett trasigt ger första sidan', () => {
  const fore = (varde: string) => lasFore(new URLSearchParams({ fore: varde }));
  assert.equal(lasFore(new URLSearchParams()), undefined);
  for (const trasigt of ['', '0', '-1', '1.5', '01', '1e3', ' 7', 'x', '9007199254740993', '99999999999999999999']) assert.equal(fore(trasigt), undefined, trasigt);
  assert.equal(fore('9007199254740991'), Number.MAX_SAFE_INTEGER);
  const lank = aldrelank('/chef/bolag/journal', 41);
  assert.equal(lank, '/chef/bolag/journal?fore=41#journal');
  assert.equal(lasFore(new URL(lank, 'https://scout.test').searchParams), 41);
});

test('en journal som inte gick att läsa blir aldrig en tom', () => {
  assert.deepEqual(journalbesked(null), { fel: true, rubrik: 'Kunde inte läsas', rad: 'Vänta en stund och ladda om sidan.' });
  assert.deepEqual(journalbesked({ rader: [], nasta: null }), { fel: false, rubrik: 'Inga händelser att visa', rad: null });
  assert.equal(journalbesked({ rader: somHandelser([post(1, {})], NAMNEN), nasta: null }), null);
});

test('raden säger tid, vem, vad och vilket spel eller bolag, och aldrig detaljerna eller vem den gällde', () => {
  const MARKORD = 'markord-ur-detaljerna';
  const rader = [
    post(9, { detalj: { namn: MARKORD } }),
    post(8, { slag: 'operator', id: 'bolag-a', handling: 'operator.removed', aktorId: 'mejlnamn' }),
    post(7, { slag: 'player', id: 'spelaren', handling: 'player.blocked', aktorId: 'inbjuden', detalj: { reason: MARKORD } }),
    // Spelaren registrerade sig själv. Då är den som gjorde det också den som raden gäller.
    post(6, { slag: 'player', id: 'spelaren', handling: 'player.created', aktorId: 'spelaren' }),
    post(5, { slag: 'member', id: 'mejlnamn', handling: 'member.invited', aktorId: 'bolagets', detalj: { epost: `${MARKORD}@bolaget.test` } }),
    post(4, { operatorId: null, slag: 'account', id: 'mejlnamn', handling: 'okand.handling' as Journalpost['handling'], aktorId: 'finns-inte' }),
    post(3, { operatorId: null, slag: 'account', id: 'mejlnamn', handling: 'toString' as Journalpost['handling'] }),
    post(2, { aktorId: 'okand' }),
  ];
  const svaret = somHandelser(rader, NAMNEN);
  assert.deepEqual(svaret.map(({ nr, vem, vad, om, bolag }) => [nr, vem, vad, om, bolag]), [
    [9, 'Chefen', 'Spelet pausades', 'Kvällsbordet', 'Bolag A'],
    [8, 'k***@scout.test', 'Bolaget togs bort', 'Bolag A', 'Bolag A'],
    [7, 'i***@scout.test', 'Ett spelarkonto spärrades', null, 'Bolag A'],
    [6, 'Personen själv', 'Ett spelarkonto skapades', null, 'Bolag A'],
    [5, 'b***@bolaget.test', 'En person bjöds in till teamet', null, 'Bolag A'],
    [4, null, 'Annan ändring', null, null],
    [3, 'Chefen', 'Annan ändring', null, null],
    [2, 'Utan namn', 'Spelet pausades', 'Kvällsbordet', 'Bolag A'],
  ]);
  const text = JSON.stringify(svaret);
  for (const ord of [MARKORD, 'Spelaren', 'kollega@', 'mejlnamn', 'spelaren']) assert.ok(!text.includes(ord), ord);
  assert.deepEqual([...new Set(svaret.flatMap((rad) => Object.keys(rad)))].sort(), ['bolag', 'nr', 'om', 'vad', 'vem', 'vid']);

  // I ett enda bolags journal står inte bolaget på varje rad, och ett annat bolags rad stoppar hela sidan.
  const hosA = (egna: readonly Journalpost[]) => somHandelser(egna, { ...NAMNEN, bolagId: 'bolag-a' });
  assert.deepEqual(hosA([post(2, {})]).map(({ om, bolag }) => [om, bolag]), [['Kvällsbordet', null]]);
  for (const operatorId of ['bolag-b', null]) assert.throws(() => hosA([post(2, {}), post(1, { operatorId })]), SakertFel);
});

test('adressen till den utan namn är alltid maskerad, och kommer bara ur raderna om en inbjudan eller en borttagning', () => {
  const ur = (handling: string, detalj: object) => adressUr({ handling: handling as Journalpost['handling'], detalj });
  for (const handling of ['member.invited', 'member.added']) {
    // En hel adress ska aldrig stå i journalen. Skulle den göra det maskeras den här.
    for (const epost of ['b***@bolaget.test', 'bertil@bolaget.test']) assert.equal(ur(handling, { epost, roll: 'admin' }), 'b***@bolaget.test', handling);
  }
  for (const handling of ['account.invited', 'account.removed']) assert.equal(ur(handling, { epost: 'k***@scout.test' }), 'k***@scout.test (borttagen)', handling);
  for (const detalj of [{}, { epost: null }, { epost: 7 }]) assert.equal(ur('account.removed', detalj), null);
  for (const handling of ['player.blocked', 'account.role', 'toString']) assert.equal(ur(handling, { epost: 'k***@scout.test' }), null, handling);
});
