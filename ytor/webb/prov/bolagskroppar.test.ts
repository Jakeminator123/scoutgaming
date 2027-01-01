// Kropparna till rutterna som ändrar ett bolag, en spelare eller personalen. Ett fält för mycket är ett nej, aldrig något som tyst försvinner.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lasBolagsborttag, lasBolagslage, lasBolagsnamn, lasBolagsprov, lasChefsinbjudan, lasChefsspellage, lasInbjudan, lasMedlemsandring, lasNyttBolag,
  lasNyttSpel, lasPersonborttag, lasPersoninbjudan, lasScenborttag, lasSpelandring, lasSpelarlage, lasSpelborttag, lasSpellage, lasSpelprov,
} from '../app/api/bolagskroppar.ts';

const ID = '00000000-0000-4000-8000-000000000301';
const INBJUDAN = { epost: 'ny@prov.test', igen: null };
const FALL: readonly { las(ra: unknown): object | null; ratt: Record<string, unknown>; fel: readonly Record<string, unknown>[] }[] = [
  {
    las: lasNyttBolag,
    ratt: { namn: 'Norra Kasinot', adress: 'norra-kasinot' },
    // nytt är en egen sida, chef och lobby är webbens, och resten har fel form.
    fel: [{ namn: 1 }, ...['nytt', 'chef', 'lobby', '[bolag]', 'Norra', 'norra kasinot', '-norra', '', 'a'.repeat(64), null].map((adress) => ({ adress }))],
  },
  { las: lasScenborttag, ratt: { scen: ID }, fel: [{ scen: 'scen-1' }, { scen: null }, { scen: [ID] }, { far: true }, { far: false }] },
  { las: lasInbjudan, ratt: INBJUDAN, fel: [{ epost: ['ny@prov.test'] }, { igen: true }, { igen: false }, { igen: '7' }, { igen: -1 }, { igen: 1.5 }] },
  { las: lasInbjudan, ratt: { ...INBJUDAN, igen: 7 }, fel: [] },
  { las: lasChefsinbjudan, ratt: { ...INBJUDAN, roll: 'admin' }, fel: [{ roll: 'operator' }, { roll: 'toString' }, { roll: null }] },
  {
    las: lasMedlemsandring,
    ratt: { konto: ID, revision: 1, lage: 'suspended' },
    fel: [{ konto: 'jag' }, { revision: '1' }, { revision: 0 }, { revision: 1.5 }, { lage: 'removed' }, { lage: 'invited' }],
  },
  {
    las: lasNyttSpel,
    ratt: { nyckel: ID, namn: 'Nya bordet', sprak: 'sv', grans: 'prive', scen: ID, version: 1, bakgrund: null, bord: ID },
    // Gränsen är nivåns nyckel, aldrig ett belopp. En nivå som bara finns på alla objekt är ingen nivå.
    fel: [
      { nyckel: 'nyckel-1' }, { nyckel: null }, { namn: null }, { sprak: 'de' }, { grans: 500 }, { grans: 'constructor' }, { grans: ['prive'] },
      { scen: null }, { version: 0 }, { version: '1' }, { bakgrund: '' }, { bakgrund: 'gron' }, { bord: 1 },
    ],
  },
  {
    las: lasSpelandring,
    ratt: { revision: 3, namn: 'Nya namnet', sprak: 'en', grans: 'high', scen: ID, version: 1, bakgrund: ID, bord: null },
    // eget är formulärets ord för dealerns egen, och ska ha blivit null.
    fel: [
      { revision: 0 }, { revision: '3' }, { revision: null }, { namn: 1 }, { sprak: 'de' }, { grans: 500 }, { scen: 'scen-1' }, { version: 0 },
      { bakgrund: 'eget' }, { bord: 'eget' },
    ],
  },
  {
    las: lasSpellage,
    ratt: { revision: 3, lage: 'paused' },
    fel: [{ revision: 0 }, { revision: '3' }, { lage: 'removed' }, { lage: 'draft' }, { lage: 'pausat' }, { lage: null }],
  },
  {
    las: lasSpelarlage,
    ratt: { spelare: ID, lage: 'blocked', skal: 'Spelaren bad om det' },
    // Orsaken är redan städad av sidan. Den som ändrar läses aldrig ur kroppen.
    fel: [{ spelare: 'jag' }, { lage: 'suspended' }, { lage: 'toString' }, ...['', ' ', ' x', 'x\u0000', 'x'.repeat(501), null].map((skal) => ({ skal })), { aktorId: ID }],
  },
  { las: lasPersoninbjudan, ratt: { epost: 'ny@prov.test' }, fel: [{ epost: null }, { epost: ['ny@prov.test'] }, { roll: 'admin' }] },
  { las: lasPersonborttag, ratt: { konto: ID }, fel: [{ konto: 'jag' }, { konto: null }, { konto: [ID] }] },
  {
    las: lasChefsspellage,
    ratt: { spel: ID, revision: 1, lage: 'paused' },
    // removed sätts bara av borttagningen, som kräver namnet och kvittot.
    fel: [{ spel: 'spel-a1' }, { revision: 0 }, { revision: '1' }, { lage: 'removed' }, { lage: 'draft' }, { lage: 'suspended' }],
  },
  { las: lasSpelprov, ratt: { spel: ID }, fel: [{ spel: 'spel-a1' }, { spel: null }, { spel: [ID] }] },
  { las: lasSpelborttag, ratt: { spel: ID, namn: 'Spel A1', kvitto: 'abc' }, fel: [{ spel: 'spel-a1' }, { namn: null }, { kvitto: null }, { kvitto: ['abc'] }] },
  { las: lasBolagslage, ratt: { revision: 1, lage: 'suspended' }, fel: [{ revision: 0 }, { lage: 'removed' }, { lage: 'paused' }, { lage: null }] },
  { las: lasBolagsnamn, ratt: { namn: 'Bolag A', revision: 1 }, fel: [{ namn: null }, { namn: ['Bolag A'] }, { revision: 0 }, { revision: '1' }] },
  { las: lasBolagsborttag, ratt: { namn: 'Bolag A', kvitto: 'abc' }, fel: [{ namn: 1 }, { kvitto: true }] },
];

test('varje kropp är exakt sina fält med rätt sorts värde, annars null', () => {
  for (const { las, ratt, fel } of FALL) {
    const namn = Object.keys(ratt).join();
    assert.deepEqual(las(ratt), ratt, namn);
    for (const byt of fel) assert.equal(las({ ...ratt, ...byt }), null, JSON.stringify(byt));
    for (const falt of Object.keys(ratt)) assert.equal(las(Object.fromEntries(Object.entries(ratt).filter(([en]) => en !== falt))), null, `utan ${falt}`);
    for (const ra of [null, undefined, 'text', [], [ratt], {}]) assert.equal(las(ra), null, namn);
  }
});

test('ett fält för mycket är ett nej: rollen från bolaget, valutan, och ett bolag i kroppen', () => {
  assert.equal(lasInbjudan({ ...INBJUDAN, roll: 'admin' }), null);
  assert.equal(lasInbjudan({ ...INBJUDAN, roll: 'member' }), null);
  // Vem som har pausat kommer ur kontot, och en ändring rör aldrig läget.
  assert.equal(lasSpellage({ revision: 3, lage: 'live', pausadAv: 'scout' }), null);
  for (const { las, ratt } of FALL) {
    for (const extra of [{ valuta: 'EUR' }, { operatorId: ID }, { bolag: 'bolag-b' }]) assert.equal(las({ ...ratt, ...extra }), null, JSON.stringify(extra));
  }
});

test('kontrollen före borttagningen av ett bolag tar bara en tom kropp', () => {
  assert.deepEqual(lasBolagsprov({}), {});
  for (const ra of [null, undefined, '', [], { bolag: 'bolag-b' }, { kvitto: 'abc' }]) assert.equal(lasBolagsprov(ra), null, JSON.stringify(ra));
});
