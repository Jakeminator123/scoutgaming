import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRONT } from '../fasta.ts';
import type { Bakgrund } from '../format.ts';
import { filadress, provaBakgrund, provaBakgrundsvisning, provaEgenBakgrund, provaLicens } from '../kontroll.ts';
import type { EgenBakgrund } from '../lagring.ts';

const LJUS = { riktning: [0.6, 0, -0.8], andel: 0.04, bakom: 1.2, niva: 0.78 } as const;
const PLATT = { slag: 'platt', bild: '/filer/bild-1.jpg', telefonbild: null, horisont: -5.5, ljusstyrka: 0.8, oskarpa: 5, ljus: LJUS } as const;
const VISNING = { ...PLATT, slag: 'rum', vridning: -115, speglad: false } as const;
const URSPRUNG = { kalla: 'Gjord för spelet', licens: 'Egen bild' };
const RUM: Bakgrund = { id: 'rum-1', namn: 'Kasinosal', visning: VISNING, ursprung: URSPRUNG };
const FARG: Bakgrund = { id: 'gron', namn: 'Grön', visning: { slag: 'farg', farg: GRONT }, ursprung: null };
const STUDIO: Bakgrund = { id: 'studio', namn: 'Studio', visning: { slag: 'studio' }, ursprung: null };

test('en bakgrund av varje slag godkänns', () => {
  const platt: Bakgrund = { ...RUM, visning: { ...PLATT, telefonbild: 'https://filer.example/liten.jpg', ljus: null } };
  for (const bakgrund of [FARG, STUDIO, RUM, platt]) {
    assert.deepEqual(provaBakgrund(bakgrund), []);
    assert.deepEqual(provaBakgrundsvisning(bakgrund.visning), []);
  }
});

test('rum och platt bild kräver källa och licens', () => {
  for (const visning of [VISNING, PLATT]) {
    const bild = { ...RUM, visning };
    assert.deepEqual(provaBakgrund({ ...bild, ursprung: { kalla: 'Egen', licens: ' ' } }), ['Bakgrunden: licensen saknas.']);
    assert.deepEqual(provaBakgrund({ ...bild, ursprung: { licens: 'Egen' } }), ['Bakgrunden: källan saknas.']);
    for (const ursprung of [null, undefined, 'egen', []]) {
      assert.deepEqual(provaBakgrund({ ...bild, ursprung }), ['Bakgrunden: källan saknas.', 'Bakgrunden: licensen saknas.']);
    }
  }
});

test('gränserna är desamma som i databasen: namn 120, källa 500, licens 200', () => {
  const med = (extra: number) =>
    provaBakgrund({ ...RUM, namn: 'n'.repeat(120 + extra), ursprung: { kalla: 'k'.repeat(500 + extra), licens: 'l'.repeat(200 + extra) } });
  assert.deepEqual(med(0), []);
  assert.deepEqual(med(1), ['namnet', 'källan', 'licensen'].map((ord, i) => `Bakgrunden: ${ord} får ha högst ${[120, 500, 200][i]} tecken.`));
});

test('färg och studio har varken bild eller ursprung', () => {
  for (const bakgrund of [FARG, STUDIO]) {
    const brist = 'Bakgrunden: källa och licens hör bara till en bild och ska vara tomma.';
    assert.deepEqual(provaBakgrund({ ...bakgrund, ursprung: URSPRUNG }), [brist]);
    assert.deepEqual(provaBakgrundsvisning({ ...bakgrund.visning, bild: '/x.jpg' }), ['Bakgrunden: "bild" får inte finnas här.']);
  }
  assert.deepEqual(provaBakgrundsvisning({ slag: 'farg' }), ['Bakgrunden: färgen ska skrivas som #1a7f4b.']);
});

test('varje fält för en bild krävs, och talen har gränser', () => {
  for (const visning of [VISNING, PLATT]) for (const nyckel of Object.keys(visning)) {
    assert.equal(provaBakgrundsvisning({ ...visning, [nyckel]: undefined }).length, 1, nyckel);
  }
  for (const horisont of [-45, 0, 45]) assert.deepEqual(provaBakgrundsvisning({ ...VISNING, horisont }), []);
  for (const horisont of [-45.1, 46, Number.NaN, Infinity, '0']) {
    assert.deepEqual(provaBakgrundsvisning({ ...VISNING, horisont }), ['Bakgrunden: horisonten ska vara ett tal från -45 till 45.']);
  }
  for (const ljusstyrka of [0, -1, 4.1, Number.NaN]) {
    assert.deepEqual(provaBakgrundsvisning({ ...VISNING, ljusstyrka }), ['Bakgrunden: ljusstyrkan ska vara ett tal från 0.05 till 4.']);
  }
  for (const oskarpa of [-1, 31]) {
    assert.deepEqual(provaBakgrundsvisning({ ...VISNING, oskarpa }), ['Bakgrunden: oskärpan ska vara ett tal från 0 till 30.']);
  }
});

test('ett rum vrids och speglas, men inte en platt bild', () => {
  for (const vridning of [-180, 0, 140, 180]) assert.deepEqual(provaBakgrundsvisning({ ...VISNING, vridning, speglad: true }), []);
  for (const vridning of [-181, 181, '0']) {
    assert.deepEqual(provaBakgrundsvisning({ ...VISNING, vridning }), ['Bakgrunden: vridningen ska vara ett tal från -180 till 180.']);
  }
  assert.deepEqual(provaBakgrundsvisning({ ...VISNING, speglad: 1 }), ['Bakgrunden: speglingen ska vara ja eller nej.']);
  assert.deepEqual(provaBakgrundsvisning({ ...PLATT, vridning: 0, speglad: false }), [
    'Bakgrunden: "vridning" får inte finnas här.',
    'Bakgrunden: "speglad" får inte finnas här.',
  ]);
});

test('ljuset är null eller har alla fyra delarna inom gränserna', () => {
  const med = (ljus: unknown) => provaBakgrundsvisning({ ...VISNING, ljus });
  assert.deepEqual(med(null), []);
  for (const fel of ['neon', [], {}, { ...LJUS, namn: 'x' }, { ...LJUS, niva: undefined, extra: 1 }]) {
    assert.deepEqual(med(fel), ['Bakgrunden: ljuset ska ha riktning, andel, bakom och nivå, och inget mer.']);
  }
  for (const riktning of [[0, 1], [0, 0, 0], [1, 1, 0], [0, 2, 0], ['0', 1, 0], 'upp', undefined]) {
    assert.deepEqual(med({ ...LJUS, riktning }), ['Bakgrunden: ljuset ska ha en riktning med längden 1.'], String(riktning));
  }
  for (const fel of [{ andel: 1.1 }, { andel: -0.1 }, { bakom: 0 }, { bakom: 101 }, { niva: 0 }, { niva: Number.NaN }]) {
    assert.deepEqual(med({ ...LJUS, ...fel }), ['Bakgrunden: ljuset har ett tal utanför gränserna.'], JSON.stringify(fel));
  }
});

test('en adress är en egen väg eller https med värd och väg', () => {
  for (const ok of ['/filer/a.jpg', '/a', 'https://filer.example/rum/a%20b-1.jpg', 'https://filer.example:8443/a.jpg']) assert.equal(filadress(ok), null, ok);
  const fel = ['javascript:alert(1)', 'data:image/png;base64,AA', 'http://filer.example/a.jpg', '//annan.example/a.jpg'];
  fel.push('/\\annan.example', 'a.jpg', '/', '', 'https://', '/a b.jpg', '/a.jpg\n', '/\u0000a', `/${'a'.repeat(2000)}`);
  // En fil som bara finns i fliken.
  fel.push('blob:', 'blob:https://sida.example/1');
  // Det som kan bryta sig ur en stilmall eller en sida.
  fel.push('/a");x:url("//b', "/a'b", '/a(b)', '/<script>', 'https://"><script>');
  // Ingen värd, ingen väg, inloggning eller en fråga som kan bära en nyckel.
  fel.push('https:///a', 'https://?', 'https://#', 'https://filer.example', 'https://filer.example:99999/a', 'https://namn:ord@filer.example/a');
  fel.push('https://filer.example/a?token=x', '/a?token=x', '/a#b');
  for (const bild of fel) {
    assert.deepEqual(provaBakgrundsvisning({ ...VISNING, bild }), ['Bakgrunden: bilden saknar en adress som går att använda.'], bild);
  }
});

test('okända fält, okända slag och annat än en post nekas', () => {
  assert.deepEqual(provaBakgrund({ ...RUM, prompt: 'x' }), ['Bakgrunden: "prompt" får inte finnas här.']);
  assert.deepEqual(provaBakgrund({ ...RUM, ursprung: { ...URSPRUNG, person: 'x' } }), ['Bakgrunden: "person" får inte finnas här.']);
  assert.deepEqual(provaBakgrundsvisning({ ...VISNING, licens: 'x' }), ['Bakgrunden: "licens" får inte finnas här.']);
  for (const slag of ['film', 'constructor', undefined, ['rum']]) {
    assert.deepEqual(provaBakgrundsvisning({ ...VISNING, slag }), ['Bakgrunden: slaget ska vara färg, studio, rum eller platt bild.']);
  }
  for (const v of [undefined, null, 'rum', 1, [RUM]]) {
    assert.deepEqual(provaBakgrund(v), ['Bakgrunden saknas eller har fel form.']);
    assert.deepEqual(provaBakgrundsvisning(v), ['Bakgrunden saknas eller har fel form.']);
  }
});

test('en egen bakgrund är ett rum eller en platt bild, med källa men kanske utan licens', () => {
  const { bild: _, telefonbild: _t, ...platt } = PLATT;
  const rum = { ...platt, slag: 'rum', vridning: 30, speglad: true } as const;
  const egen: EgenBakgrund = { id: 'egen-1', namn: 'Min sal', visning: rum, ursprung: { kalla: 'Egen', licens: null } };
  for (const visning of [rum, platt]) for (const licens of [null, 'Egen bild']) {
    assert.deepEqual(provaEgenBakgrund({ ...egen, visning, ursprung: { kalla: 'Egen', licens } }), []);
  }
  for (const licens of ['', ' ', undefined]) {
    assert.deepEqual(provaEgenBakgrund({ ...egen, ursprung: { kalla: 'Egen', licens } }), ['Bakgrunden: licensen saknas.']);
  }
  assert.deepEqual(provaEgenBakgrund({ ...egen, ursprung: { kalla: ' ', licens: null } }), ['Bakgrunden: källan saknas.']);
  assert.equal(provaEgenBakgrund({ ...egen, ursprung: null }).length, 2);
  for (const visning of [FARG.visning, STUDIO.visning, { slag: 'constructor' }, undefined]) {
    assert.deepEqual(provaEgenBakgrund({ ...egen, visning }), ['Bakgrunden: en egen bakgrund ska vara ett rum eller en platt bild.']);
  }
  assert.deepEqual(provaEgenBakgrund({ ...egen, visning: VISNING }), ['bild', 'telefonbild'].map((falt) => `Bakgrunden: "${falt}" får inte finnas här.`));
  assert.deepEqual(provaEgenBakgrund({ ...egen, visning: { ...rum, vridning: 181 } }), ['Bakgrunden: vridningen ska vara ett tal från -180 till 180.']);
  assert.deepEqual(provaEgenBakgrund({ ...egen, namn: '' }), ['Bakgrunden: namnet saknas.']);
  assert.deepEqual(provaEgenBakgrund({ ...egen, skapadAv: 'x' }), ['Bakgrunden: "skapadAv" får inte finnas här.']);
  assert.deepEqual(provaEgenBakgrund(null), ['Bakgrunden saknas eller har fel form.']);
});

test('licensen som fylls i efteråt är 1 till 200 tecken', () => {
  for (const licens of ['C', 'l'.repeat(200)]) assert.deepEqual(provaLicens(licens), []);
  for (const licens of ['', '  ', null, undefined]) assert.deepEqual(provaLicens(licens), ['Bakgrunden: licensen saknas.']);
  assert.deepEqual(provaLicens('l'.repeat(201)), ['Bakgrunden: licensen får ha högst 200 tecken.']);
  assert.deepEqual(provaLicens(7), ['Bakgrunden: licensen ska vara text.']);
});
