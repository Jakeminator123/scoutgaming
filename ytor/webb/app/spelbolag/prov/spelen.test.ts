import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolagetsspel } from '../../../delar/spellage.ts';
import { start } from '../../../texter/spelbolag/start.ts';
import { knapparna, kortet, sparat, type Spelkortet, utlagt } from '../[bolag]/spelen.ts';

const spel = (andrat: Partial<Bolagetsspel> = {}): Bolagetsspel => ({
  id: 'spel-1', operatorId: 'bolag-1', spel: 'blackjack', namn: 'Kvällsbordet', adress: 'kvallsbordet', valuta: 'SEK',
  lage: 'live', pausadAv: null, version: 1, revision: 1,
  publicerat: {
    sceneId: 'scen-1', sceneVersion: 1, backgroundId: null, tableDesignId: null, ownTableDesignId: null, sprak: 'en',
    granser: { forval: 'casual', minMinor: 2_000, maxMinor: 70_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [5_000] },
    // Strax efter midnatt i Sverige, men dagen före i UTC.
    vid: new Date('2026-06-30T22:30:00Z'),
  },
  ...andrat,
});
const BOLAGET = { slug: 'bolag-a', hus: false };
const varde = ({ fakta }: Spelkortet, namn: string): string | undefined => fakta.find((rad) => rad.namn === namn)?.varde.replaceAll(/\s/g, ' ');

test('rundor som inte gick att läsa säger det, och ett spel utan rundor visar 0', () => {
  const rundor = (karta: ReadonlyMap<string, number> | null) => varde(kortet(spel(), BOLAGET, karta), start.kort.rundor);
  assert.equal(rundor(null), 'Kunde inte läsas');
  assert.equal(rundor(new Map([['spel-2', 7]])), '0');
  assert.equal(rundor(new Map([['spel-1', 1_204]])), '1 204');
});

test('bara ett öppet spel är en länk, till sitt eget kort i bolagets lobby', () => {
  assert.equal(kortet(spel(), BOLAGET, null).href, '/bolag-a?bord=kvallsbordet');
  assert.equal(kortet(spel(), { slug: 'scout', hus: true }, null).href, '/lobby?bolag=scout&bord=kvallsbordet');
  for (const andrat of [
    { lage: 'paused', pausadAv: 'operator' }, { lage: 'paused', pausadAv: 'scout' }, { lage: 'paused', pausadAv: 'erasure' }, { lage: 'draft' },
  ] as const) {
    const { href, lage } = kortet(spel(andrat), BOLAGET, null);
    assert.equal(href, null, lage);
    assert.notEqual(start.lage[lage], start.lage.oppet);
  }
});

test('beskedet efter en utläggning gäller bara ett öppet spel som sidan själv har läst', () => {
  const spelen = [spel({ id: 'spel-2', namn: 'Ett annat', adress: 'ett-annat' }), spel()];
  assert.deepEqual(utlagt(spelen, BOLAGET, 'kvallsbordet'), { namn: 'Kvällsbordet', href: '/bolag-a?bord=kvallsbordet' });
  for (const adress of [null, '', 'finns-inte', 'Kvällsbordet']) assert.equal(utlagt(spelen, BOLAGET, adress), null, String(adress));
  assert.equal(utlagt([spel({ lage: 'paused', pausadAv: 'scout' })], BOLAGET, 'kvallsbordet'), null);
});

test('gräns, språk och dag kommer ur det som är publicerat, och utan det visas inget påhittat', () => {
  const klart = kortet(spel(), BOLAGET, null);
  assert.equal(varde(klart, start.kort.grans), '20,00 kr till 700,00 kr');
  assert.equal(varde(klart, start.kort.sprak), 'Engelska');
  assert.equal(varde(klart, start.kort.publicerat), '1 juli 2026');

  const utkast = kortet(spel({ lage: 'draft', version: null, publicerat: null }), BOLAGET, new Map());
  assert.deepEqual(utkast.fakta.map(({ varde: ett }) => ett), ['0', 'Inte än']);
});

const UTKAST = { lage: 'draft', version: null, publicerat: null } as const;

test('bara administratören får knappar: Pausa på ett öppet, Öppna på bolagets egen paus, och Välj dealer men ingen Öppna när dealern är borttagen', () => {
  const fall = [
    ['öppet', {}, 'paused'],
    ['pausat av bolaget', { lage: 'paused', pausadAv: 'operator' }, 'live'],
    ['pausat av Scout', { lage: 'paused', pausadAv: 'scout' }, null],
    ['dealern är borttagen', { lage: 'paused', pausadAv: 'erasure' }, null],
    ['utlagt men inte öppnat', { lage: 'draft' }, 'live'],
  ] as const;
  for (const [namn, andrat, till] of fall) {
    const ett = spel({ ...andrat, revision: 7 });
    // Ändra finns kvar också när läget inte går att byta.
    const vantat = { andra: '/spelbolag/bolag-a/spel/kvallsbordet', valjDealer: namn === 'dealern är borttagen', lage: till && { till, revision: 7 } };
    assert.deepEqual(knapparna(ett, 'bolag-a', true), vantat, namn);
    assert.equal(knapparna(ett, 'bolag-a', false), null, `en läsare, ${namn}`);
  }
  assert.equal(knapparna(spel(UTKAST), 'bolag-a', true), null, 'aldrig utlagt');
});

test('Kontrollera kortleken finns vid varje spel som har lagts ut, också ett pausat och för en läsare, men inte vid ett utkast', () => {
  for (const andrat of [{}, { lage: 'paused', pausadAv: 'scout' }, { lage: 'paused', pausadAv: 'erasure' }, { lage: 'draft' }] as const) {
    const ett = spel(andrat);
    // Länken hör till kortet och inte till knapparna, som en läsare saknar.
    assert.equal(knapparna(ett, 'bolag-a', false), null);
    assert.equal(kortet(ett, BOLAGET, null).kortleken, '/spelbolag/bolag-a/spel/kvallsbordet/kortleken');
  }
  assert.equal(kortet(spel(UTKAST), BOLAGET, null).kortleken, null);
});

test('beskedet efter Spara säger om spelet är pausat, och gäller bara ett utlagt spel som sidan själv har läst', () => {
  const [oppet, pausat] = [spel(), spel({ id: 'spel-2', namn: 'Nattbordet', adress: 'nattbordet', lage: 'paused', pausadAv: 'scout' })];
  const spelen = [oppet, pausat, spel({ id: 'spel-3', adress: 'utkastet', ...UTKAST })];
  assert.deepEqual(sparat(spelen, 'kvallsbordet'), { namn: 'Kvällsbordet', pausat: false });
  assert.deepEqual(sparat(spelen, 'nattbordet'), { namn: 'Nattbordet', pausat: true });
  for (const adress of [null, '', 'finns-inte', 'Kvällsbordet', 'utkastet']) assert.equal(sparat(spelen, adress), null, String(adress));
});

test('kortet säger att bordet är bytt när versionen har bolagets bord sparat, men inte för ett utkast eller när dealern är borttagen, och aldrig vilket bord', () => {
  const grund = spel().publicerat!;
  const medBord = { publicerat: { ...grund, ownTableDesignId: 'bord-eget' } };
  for (const [vantat, andrat] of [
    [true, medBord], [true, { ...medBord, lage: 'paused', pausadAv: 'operator' }], [true, { ...medBord, lage: 'paused', pausadAv: 'scout' }],
    [false, { ...medBord, lage: 'paused', pausadAv: 'erasure' }], [false, {}], [false, { publicerat: { ...grund, tableDesignId: 'bord-eget' } }], [false, UTKAST],
  ] as const) {
    const kort = kortet(spel(andrat), BOLAGET, null);
    assert.equal(kort.bordBytt, vantat, JSON.stringify(andrat));
    assert.ok(!JSON.stringify(kort).includes('bord-eget'));
  }
});
