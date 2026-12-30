import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  kontobrist, lasProfil, LOSENORD, losenordDuger, maskeraEpost, normaliseraEpost, normaliseraNamn, visningsnamn,
} from '../regler.ts';

/** Ett lösenord med rätt längd. Bara längden räknas här. */
const tecken = (antal: number): string => 'x'.repeat(antal);

test('visningsnamnet städas till en form och har 2 till 40 tecken', () => {
  for (const [in_, ut] of [
    ['  Spa\u0308dare\u00a0  Ett  ', 'Sp\u00e4dare Ett'],
    ['Ny', 'Ny'],
    [tecken(40), tecken(40)],
    // En emoji är ett tecken, också när den tar två platser i JavaScript.
    ['😀'.repeat(40), '😀'.repeat(40)],
    ['😀😀', '😀😀'],
    // Ett tecken och ett löst accenttecken blir ett, och hör ihop.
    ['a'.repeat(39) + 'e\u0301', 'a'.repeat(39) + '\u00e9'],
  ] as const) {
    assert.equal(visningsnamn(in_), ut, JSON.stringify(in_));
  }
  for (const nej of [
    '', '   ', 'N', ' N ', '😀', 'e\u0301', tecken(41), '😀'.repeat(41),
    'Ny\nEtt', 'Ny\tEtt', 'Ny\u0000', 'Ny\u0085Ett', 'Ny\u2028Ett', 'Ny\u2029Ett',
    // Osynliga tecken och tecken som vänder texten gör att två namn ser likadana ut.
    'Ny\u200bEtt', 'Ny\u200dEtt', 'Ny\u202eEtt', '\ufeffNy', 'Ny\u00adEtt', 'Ny\ud800',
    undefined, null, 42, {}, [], ['Ny'], new String('Ny'),
  ]) {
    assert.equal(visningsnamn(nej), null, JSON.stringify(nej));
  }
});

test('inloggningsnamnet: gemener, utan blanksteg i kanterna, och allt som inte är text blir tomt', () => {
  assert.equal(normaliseraNamn('  Ny.Spelare '), 'ny.spelare');
  assert.equal(normaliseraNamn('A\u030aTTA@Exempel.TEST'), '\u00e5tta@exempel.test');
  for (const varde of [undefined, null, 42, {}, [], ['namn'], new String('namn')]) assert.equal(normaliseraNamn(varde), '');
});

test('ett nytt spelarkonto: namnet har 3 till 32 tecken och lösenordet 12 till 128', () => {
  for (const namn of ['abc', '1ab', 'ny.spelare_1-x', `a${tecken(31)}`]) assert.equal(kontobrist(namn, tecken(12)), null, namn);
  for (const namn of ['', 'ab', `a${tecken(32)}`, '.abc', '-abc', 'Abc', 'a bc', ' abc', 'abc\n', 'åtta', 'a@b.test', 'a/bc']) {
    assert.equal(kontobrist(namn, tecken(12)), 'namn', JSON.stringify(namn));
  }
  for (const antal of [0, 1, 11, 129]) assert.equal(kontobrist('abc', tecken(antal)), 'losenord', String(antal));
  assert.equal(kontobrist('abc', tecken(128)), null);
  // Namnet prövas först. Värden ur en kropp kan vara vad som helst.
  assert.equal(kontobrist('ab', ''), 'namn');
  assert.equal(kontobrist(123 as unknown as string, tecken(12)), 'namn');
  assert.equal(kontobrist('abc', 123456789012 as unknown as string), 'losenord');
});

test('lösenordets gränser är olika för spelare och personal', () => {
  assert.deepEqual(LOSENORD, { player: { min: 12, max: 128 }, personal: { min: 8, max: 128 } });
  for (const [slag, min] of [['player', 12], ['personal', 8]] as const) {
    assert.deepEqual([min - 1, min, 128, 129].map((antal) => losenordDuger(tecken(antal), slag)), [false, true, true, false], slag);
    for (const nej of [undefined, null, 1234567890123, [tecken(20)], `${tecken(20)}\n`, `${tecken(20)}\u0000`]) {
      assert.equal(losenordDuger(nej, slag), false, JSON.stringify(nej));
    }
    assert.equal(losenordDuger('tre ord och å, ä, ö', slag), true);
  }
});

test('e-posten får samma form som inloggningsnamnet, annars är den null', () => {
  for (const epost of ['  Namn@Exempel.TEST ', 'n@e.test', `${tecken(244)}@exempel.s`, 'A\u030atta@exempel.test']) {
    const klar = normaliseraEpost(epost);
    assert.equal(klar, normaliseraNamn(epost), epost);
    assert.notEqual(klar, null);
  }
  for (const nej of [
    '', 'namn', '@exempel.test', 'namn@', 'namn@exempel', 'namn@.test@', 'a@b@c.test', 'a b@exempel.test', 'a@exem pel.se',
    'a@exempel.test\nBcc: b@exempel.test', 'a\u0000@exempel.test', 'a\u200b@exempel.test', `${tecken(245)}@exempel.s`, null, 42, ['a@exempel.test'],
  ]) {
    assert.equal(normaliseraEpost(nej), null, JSON.stringify(nej));
  }
});

test('en maskerad e-post visar högst ett tecken före @', () => {
  for (const [epost, mask] of [
    ['fornamn.efternamn@exempel.test', 'f***@exempel.test'],
    ['a@exempel.test', 'a***@exempel.test'],
    ['😀namn@exempel.test', '😀***@exempel.test'],
    // Trasiga värden visar inget av det som stod före det sista @.
    ['hemlig@namn@exempel.test', 'h***@exempel.test'],
    ['@exempel.test', '***'],
    ['hemligt', '***'],
    ['', '***'],
  ] as const) {
    assert.equal(maskeraEpost(epost), mask);
  }
});

test('profilen är exakt visningsnamn och språk', () => {
  assert.deepEqual(lasProfil({ visningsnamn: '  Ny  Ett ', sprak: 'sv' }), { visningsnamn: 'Ny Ett', sprak: 'sv' });
  assert.deepEqual(lasProfil({ sprak: 'en', visningsnamn: 'Ny' }), { visningsnamn: 'Ny', sprak: 'en' });
  const ratt = { visningsnamn: 'Ny', sprak: 'sv' };
  for (const nej of [
    undefined, null, 'Ny', [], [ratt], {}, { visningsnamn: 'Ny' }, { sprak: 'sv' },
    { ...ratt, sprak: 'de' }, { ...ratt, sprak: null }, { ...ratt, visningsnamn: 'N' }, { ...ratt, visningsnamn: 42 },
    // Ett fält till är aldrig ofarligt: någon trodde att det gjorde något.
    { ...ratt, saldo: 100 }, { ...ratt, roll: 'admin' }, { ...ratt, kontoId: '1' }, JSON.parse('{"visningsnamn":"Ny","sprak":"sv","__proto__":{}}'),
    Object.create(ratt),
  ]) {
    assert.equal(lasProfil(nej), null, JSON.stringify(nej));
  }
});
