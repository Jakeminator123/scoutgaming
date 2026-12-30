// Skydd S2 och början på S3: i drift finns bara den säkra källan, och ett fel i den kastas vidare utan reserv.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createRng } from '../generator.ts';
import type { CreateRngOptions } from '../generator.ts';
import { secureRandom } from '../kalla.ts';
import { journaledDraw, RandomPortError } from '../kvitto.ts';
import type { RandomPort } from '../kvitto.ts';

const NEKAD = { name: 'RandomPortError', message: 'Deterministic game-rng modes are refused in production' };
const FORUTSAGBARA: CreateRngOptions[] = [
  { mode: 'seeded', seed: 'lab', allowDeterministic: true },
  { mode: 'seeded', seed: 'lab' },
  { mode: 'replay', samples: [1, 2, 3], allowDeterministic: true },
  { mode: 'replay', samples: [1, 2, 3] },
];
const nekas = (dragning: () => unknown): void => assert.throws(dragning, (fel) => {
  assert.ok(fel instanceof RandomPortError);
  assert.equal(fel.name, NEKAD.name);
  assert.equal(fel.message, NEKAD.message);
  return true;
});

// Läses en gång. t.after körs i den ordning de lades till, så ett värde läst vid varje byte vore fel vid det andra bytet.
const MILJO_FORE = process.env.NODE_ENV;
function medMiljo(t: TestContext, varde: string | undefined): void {
  const satt = (nytt: string | undefined): void => {
    if (nytt === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nytt;
  };
  t.after(() => satt(MILJO_FORE));
  satt(varde);
}

/** Byter Nodes källa mot en egen under ett prov. */
function medKalla(t: TestContext, fyll: (mal: Uint32Array) => void): { anrop: number[] } {
  const anrop: number[] = [];
  const byte = t.mock.method(crypto, 'randomFillSync', ((mal: Uint32Array) => {
    anrop.push(mal.length);
    fyll(mal);
    return mal;
  }) as typeof crypto.randomFillSync);
  syncBuiltinESMExports();
  t.after(() => {
    byte.mock.restore();
    syncBuiltinESMExports();
  });
  return { anrop };
}

test('medMiljo återställer NODE_ENV också när samma prov byter flera gånger', async (t) => {
  await t.test('två byten', (inre) => {
    medMiljo(inre, 'forsta');
    medMiljo(inre, 'andra');
    assert.equal(process.env.NODE_ENV, 'andra');
  });
  assert.equal(process.env.NODE_ENV, MILJO_FORE);
});

test('i produktion nekar createRng frö och inspelade ord, med och utan flagga', (t) => {
  medMiljo(t, 'production');
  for (const val of FORUTSAGBARA) nekas(() => createRng(val));
});

test('i produktion går den säkra källan', (t) => {
  medMiljo(t, 'production');
  assert.equal(createRng({ mode: 'secure' }).mode, 'secure');
  const { result, entry } = journaledDraw(secureRandom(), (rng) => rng.shuffle([1, 2, 3, 4]));
  assert.deepEqual([...result].sort((a, b) => a - b), [1, 2, 3, 4]);
  assert.equal(entry.mode, 'secure');
});

test('en förutsägbar port som kopplas in i produktion nekas i dragningen, också när porten är märkt', (t) => {
  medMiljo(t, 'production');
  for (const val of FORUTSAGBARA) {
    const port: RandomPort = {
      allowDeterministic: true, rng: (settings) => createRng({ ...val, ...settings }), nonce: () => '', uuid: () => '',
    };
    nekas(() => journaledDraw(port, (rng) => rng.int(0, 2)));
  }
});

test('utanför produktion går förutsägbara generatorer med flaggan', (t) => {
  for (const miljo of [undefined, 'test', 'development']) {
    medMiljo(t, miljo);
    for (const val of FORUTSAGBARA.filter((rad) => rad.allowDeterministic)) assert.equal(createRng(val).mode, val.mode);
  }
});

test('porten i drift tar inga val', () => {
  for (const val of [null, {}, { seed: 'lab' }, 'lab', 0, false]) {
    assert.throws(() => secureRandom(val as never), { name: 'TypeError', message: 'The production random port takes no seed or options' });
  }
  const port = secureRandom();
  assert.ok(Object.isFrozen(port));
  assert.ok(!('allowDeterministic' in port), 'porten i drift släpper aldrig fram en förutsägbar generator');
  for (const val of [{ seed: 'lab' }, { samples: [1] }, { allowDeterministic: true }, { mode: 'seeded' }]) {
    assert.throws(() => port.rng(val as never), { name: 'TypeError', message: 'The production generator takes only journal and recordSamples' });
  }
  assert.equal(port.rng().mode, 'secure');
  assert.match(port.nonce(), /^[0-9a-f]{64}$/);
  assert.notEqual(port.nonce(), port.nonce());
  assert.match(port.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('varje ord hämtas med ett eget anrop, så inga framtida utfall ligger i minnet', (t) => {
  let nasta = 0;
  const { anrop } = medKalla(t, (mal) => { mal[0] = nasta++; });
  const rng = createRng({ mode: 'secure' });
  assert.deepEqual([rng.int(0, 37), rng.int(0, 37), rng.int(0, 37)], [0, 1, 2]);
  assert.deepEqual(anrop, [1, 1, 1]);
});

test('ett fel i källan kastas vidare oförändrat, utan reservkälla och utan ny dragning', (t) => {
  const fel = new Error('entropin är slut');
  const { anrop } = medKalla(t, () => { throw fel; });
  const samma = (kastat: unknown): boolean => kastat === fel;
  const port = secureRandom();
  assert.throws(() => port.rng().shuffle([1, 2, 3]), samma);
  assert.equal(anrop.length, 1);
  assert.throws(() => journaledDraw(port, (rng) => rng.shuffle([1, 2, 3])), samma);
  assert.equal(anrop.length, 2);
  // Ett RangeError ur den säkra källan är också källans fel, inte ogiltig indata.
  const utanfor = new RangeError('utanför');
  assert.throws(() => journaledDraw(port, () => { throw utanfor; }), (kastat) => kastat === utanfor);
});
