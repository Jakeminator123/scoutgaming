// Matrisen över rätter. Facit står här en gång till, skrivet för hand: en rad som ändras i roller.ts ska ändras här också.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATTER, scoutHarRatt, vyerFor, ytaFor, type Ratt, type Roll, type Vy } from '../roller.ts';

const CHEF: readonly Ratt[] = [
  'oversikt.lasa', 'rapport.lasa', 'rapport.lasa_alla', 'journal.lasa', 'publiceringar.lasa',
  'team.lasa', 'team.bjud_in', 'team.roll', 'team.lage', 'team.administrator',
  'bolag.lasa', 'bolag.skapa', 'bolag.andra', 'bolag.lage', 'bolag.tabort',
  'spel.lasa', 'spel.lasa_alla', 'spel.lage', 'spel.tabort', 'scen.lasa', 'scen.tilldela',
  'konto.lasa', 'konto.bjud_in', 'konto.roll', 'konto.tabort',
  'spelare.lasa', 'spelare.losenord', 'spelare.sparra', 'skobevis.lasa',
];
const UTVECKLARE: readonly Ratt[] = [
  'bolag.lasa', 'publiceringar.lasa', 'spel.lasa', 'spel.lasa_alla', 'spel.skapa', 'spel.publicera', 'spel.adress',
  'scen.lasa', 'scen.tilldela', 'innehall.lasa', 'innehall.skriva', 'jobb.kopa', 'person.radera',
];
const BARA_ADMIN: readonly Ratt[] = ['konto.bjud_in', 'konto.roll', 'jobb.kopa'];
const VYER: Readonly<Record<Vy, readonly Ratt[]>> = { chef: CHEF, utvecklare: UTVECKLARE };
const ROLLER: Readonly<Record<Roll, readonly Vy[]>> = {
  admin: ['chef', 'utvecklare'],
  chief: ['chef'],
  developer: ['utvecklare'],
  operator: [],
  player: [],
};

/** Sådant som inte är en roll, en vy eller en rätt, också ord som varje objekt har. */
const PAHITTADE: readonly unknown[] = [
  undefined, null, '', 'reader', 'superadmin', 'ADMIN', ' admin', 'Chef', 'constructor', '__proto__', 'toString', 'hasOwnProperty',
  3, true, {}, [], ['admin'], ['chef'], new String('admin'), Symbol('admin'),
];

test('varje rätt mot varje roll och vy: rollen har vyn och vyn har rätten, annars nej', () => {
  assert.equal(CHEF.length, 29);
  assert.equal(UTVECKLARE.length, 13);
  assert.deepEqual([...RATTER].sort(), [...new Set([...CHEF, ...UTVECKLARE])].sort(), 'en rätt saknas i facit');
  let ja = 0;
  for (const [roll, vyer] of Object.entries(ROLLER)) {
    assert.deepEqual(vyerFor(roll), vyer, roll);
    for (const [vy, ratter] of Object.entries(VYER)) {
      for (const ratt of RATTER) {
        const vantat = vyer.some((egen) => egen === vy) && ratter.includes(ratt) && (roll === 'admin' || !BARA_ADMIN.includes(ratt));
        assert.equal(scoutHarRatt(roll, vy, ratt), vantat, `${roll} i ${vy}: ${ratt}`);
        if (vantat) ja += 1;
      }
    }
  }
  // admin har allt i båda vyerna. chief saknar två av vyn Chefs rätter, developer en av vyn Utvecklares.
  assert.equal(ja, 29 + 13 + (29 - 2) + (13 - 1));
  // Chefens vy publicerar aldrig, inte ens för den som har båda vyerna.
  assert.equal(scoutHarRatt('admin', 'chef', 'spel.publicera'), false);
  assert.equal(scoutHarRatt('admin', 'utvecklare', 'spel.publicera'), true);
});

test('en okänd, ärvd eller omgjord roll får ingen yta, ingen vy och ingen rätt', () => {
  for (const varde of PAHITTADE) {
    assert.equal(ytaFor(varde), null, String(varde));
    assert.deepEqual(vyerFor(varde), [], String(varde));
    for (const ratt of RATTER) {
      for (const vy of ['chef', 'utvecklare']) assert.equal(scoutHarRatt(varde, vy, ratt), false, `${String(varde)} ${ratt}`);
      assert.equal(scoutHarRatt('admin', varde, ratt), false, `vyn ${String(varde)} ${ratt}`);
    }
    for (const vy of ['chef', 'utvecklare']) assert.equal(scoutHarRatt('admin', vy, varde), false, `rätten ${String(varde)}`);
  }
  // valfri är ett ord i kravet på en rutt, aldrig en vy.
  assert.equal(scoutHarRatt('admin', 'valfri', 'bolag.lasa'), false);
  assert.deepEqual(['admin', 'chief', 'developer', 'operator', 'player'].map(ytaFor), ['scout', 'scout', 'scout', 'operator', 'player']);
});

test('rätterna som rör andras konton och spelare finns bara i vyn Chef', () => {
  for (const ratt of ['konto.bjud_in', 'konto.roll', 'konto.tabort', 'spelare.losenord', 'spelare.sparra', 'team.administrator'] as const) {
    assert.equal(scoutHarRatt('admin', 'chef', ratt), true, ratt);
    for (const roll of Object.keys(ROLLER)) assert.equal(scoutHarRatt(roll, 'utvecklare', ratt), false, `${roll} ${ratt}`);
  }
});

test('en roll som inte går att dela ut kan aldrig göra en administratör', () => {
  for (const ratt of ['konto.bjud_in', 'konto.roll'] as const) {
    assert.equal(scoutHarRatt('admin', 'chef', ratt), true, ratt);
    for (const roll of ['chief', 'developer', 'operator', 'player']) {
      for (const vy of ['chef', 'utvecklare']) assert.equal(scoutHarRatt(roll, vy, ratt), false, `${roll} i ${vy}: ${ratt}`);
    }
  }
  assert.equal(scoutHarRatt('chief', 'chef', 'konto.lasa'), true);
});

test('bara admin får köpa', () => {
  assert.equal(scoutHarRatt('admin', 'utvecklare', 'jobb.kopa'), true);
  assert.equal(scoutHarRatt('admin', 'chef', 'jobb.kopa'), false);
  for (const roll of ['chief', 'developer', 'operator', 'player']) {
    for (const vy of ['chef', 'utvecklare']) assert.equal(scoutHarRatt(roll, vy, 'jobb.kopa'), false, `${roll} i ${vy}`);
  }
  // Utvecklaren har kvar allt annat i sin vy.
  assert.deepEqual(RATTER.filter((ratt) => scoutHarRatt('developer', 'utvecklare', ratt)).sort(), [
    'bolag.lasa', 'innehall.lasa', 'innehall.skriva', 'person.radera', 'publiceringar.lasa', 'scen.lasa', 'scen.tilldela',
    'spel.adress', 'spel.lasa', 'spel.lasa_alla', 'spel.publicera', 'spel.skapa',
  ]);
});

test('listorna i dörren går inte att ändra', () => {
  for (const lista of [RATTER, vyerFor('admin'), vyerFor('chief'), vyerFor('player'), vyerFor('okänd')] as unknown[][]) {
    assert.equal(Object.isFrozen(lista), true);
    assert.throws(() => lista.push('chef'), TypeError);
  }
  assert.equal(scoutHarRatt('player', 'chef', 'konto.lasa'), false);
});
