// Kontraktets prövare: formen, längderna och fälten som aldrig får följa med.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FILTYPER, HANDELSER, LANGSTA_FRAGA, LANGSTA_SVAR, lasFilvag, provaFraga, provaSvar, STAMNINGAR } from '../kontrakt.ts';
import { FRAGA } from './hjalp.ts';

const CHATT = { ...FRAGA, handelse: 'chatt', text: 'Hej dealern!' };
const felet = (svar: ReturnType<typeof provaFraga> | ReturnType<typeof provaSvar>): string => (svar.ok ? assert.fail('Godtogs.') : svar.fel);

test('stämningarna är samma ord som spelets, i samma ordning', () => {
  // Sprites läser inget annat paket, så spelets lista läses som text. Spelet äger orden.
  const spelets = readFileSync(join(import.meta.dirname, '../../../spel/blackjack/kontrakt/onskan.ts'), 'utf8');
  const lista = /export const STAMNINGAR = \[([^\]]*)\] as const;/.exec(spelets)?.[1] ?? assert.fail('Spelets lista hittas inte.');
  assert.deepEqual([...lista.matchAll(/'([^']+)'/g)].map(([, ord]) => ord), [...STAMNINGAR]);
});

test('en hel fråga godtas, för varje händelse, och ger tillbaka precis kontraktets fält', () => {
  for (const handelse of HANDELSER) {
    const hel = handelse === 'chatt' ? CHATT : { ...FRAGA, handelse };
    assert.deepEqual(provaFraga(hel), { ok: true, varde: hel }, handelse);
  }
  for (const plats of [0, 6]) assert.equal(provaFraga({ ...FRAGA, plats }).ok, true, String(plats));
  assert.equal(provaFraga({ ...CHATT, text: 'x'.repeat(LANGSTA_FRAGA) }).ok, true);
});

test('fel form avvisas', () => {
  for (const inte of [null, undefined, 'text', 7, [], [FRAGA]]) assert.equal(felet(provaFraga(inte)), 'Inte ett objekt.');
  const fel: [string, object][] = [
    ['bord', { bord: undefined }], ['bord', { bord: '' }], ['bord', { bord: 'Bord 1' }], ['bord', { bord: 'x'.repeat(65) }], ['bord', { bord: 7 }],
    ['dealer', { dealer: undefined }], ['dealer', { dealer: 'Provdealer' }], ['dealer', { dealer: '../minne' }], ['dealer', { dealer: '-a' }], ['dealer', { dealer: 'a/b' }],
    ['plats', { plats: undefined }], ['plats', { plats: -1 }], ['plats', { plats: 7 }], ['plats', { plats: 1.5 }], ['plats', { plats: '2' }], ['plats', { plats: Number.NaN }],
    ['handelse', { handelse: undefined }], ['handelse', { handelse: 'utfall' }], ['handelse', { handelse: ['chatt'] }],
    ['text finns bara vid chatt', { text: 'Hej' }],
    ['text', { handelse: 'chatt' }], ['text', { handelse: 'chatt', text: '' }], ['text', { handelse: 'chatt', text: '   ' }], ['text', { handelse: 'chatt', text: 7 }],
    ['text', { handelse: 'chatt', text: 'rad ett\nrad två' }],
  ];
  for (const [borjan, andring] of fel) assert.ok(felet(provaFraga({ ...FRAGA, ...andring })).startsWith(borjan), JSON.stringify(andring));
});

test('en för lång text avvisas, från spelaren och från dealern', () => {
  assert.match(felet(provaFraga({ ...CHATT, text: 'x'.repeat(LANGSTA_FRAGA + 1) })), /^text ska vara en rad med 1 till 500 tecken/);
  assert.match(felet(provaSvar({ text: 'x'.repeat(LANGSTA_SVAR + 1) })), /^text ska vara en rad med 1 till 300 tecken/);
  assert.equal(provaSvar({ text: 'x'.repeat(LANGSTA_SVAR) }).ok, true);
});

test('ett okänt fält avvisas: frågan bär aldrig sko, dolt kort, saldo, namn eller konto', () => {
  for (const falt of ['sko', 'doltKort', 'saldo', 'namn', 'kontoId', 'spelare', '__proto__']) {
    const fraga: unknown = JSON.parse(`{ "bord": "bord-1", "dealer": "provdealer", "plats": 2, "handelse": "satt_sig", "${falt}": 1 }`);
    assert.equal(felet(provaFraga(fraga)), `Okänt fält: ${falt}.`);
  }
  assert.equal(felet(provaSvar({ text: 'Hej', utfall: 'vinst' })), 'Okänt fält: utfall.');
});

test('ett svar godtas med bara text, och med stämning och vägar till färdiga filer', () => {
  assert.deepEqual(provaSvar({ text: 'Välkommen.' }), { ok: true, varde: { text: 'Välkommen.' } });
  const helt = { text: 'Välkommen.', stamning: 'glad', ljud: '/filer/tal/abc123.mp3', mun: '/filer/mun/abc123.json', klipp: '/filer/klipp/provdealer/glad.mp4' };
  assert.deepEqual(provaSvar(helt), { ok: true, varde: helt });
  for (const stamning of STAMNINGAR) assert.equal(provaSvar({ text: 'Hej', stamning }).ok, true, stamning);
});

test('ett svar med fel form avvisas', () => {
  for (const inte of [null, 'Hej', ['Hej']]) assert.equal(felet(provaSvar(inte)), 'Inte ett objekt.');
  const fel: [string, object][] = [
    ['text', { text: undefined }], ['text', { text: '' }], ['text', { text: 7 }],
    ['stamning', { stamning: 'arg' }], ['stamning', { stamning: null }],
    ['ljud', { ljud: 'https://example.test/filer/tal/a.mp3' }], ['ljud', { ljud: '/filer/klipp/provdealer/glad.mp4' }], ['ljud', { ljud: 7 }],
    ['mun', { mun: '/filer/tal/a.mp3' }], ['mun', { mun: '/filer/mun/../minne/a.json' }],
    ['klipp', { klipp: '/filer/klipp/provdealer/glad.exe' }], ['klipp', { klipp: '/klipp/provdealer/glad.mp4' }],
  ];
  for (const [borjan, andring] of fel) assert.ok(felet(provaSvar({ text: 'Hej', ...andring })).startsWith(borjan), JSON.stringify(andring));
});

test('vägen till en fil läses bara i de tre mapparna, med kända filtyper och utan väg ut', () => {
  assert.deepEqual(lasFilvag('/filer/klipp/provdealer/glad.mp4'), { mapp: 'klipp', delar: ['provdealer', 'glad.mp4'], typ: 'video/mp4' });
  assert.deepEqual(lasFilvag('/filer/tal/abc_1-2.mp3'), { mapp: 'tal', delar: ['abc_1-2.mp3'], typ: 'audio/mpeg' });
  assert.deepEqual(Object.keys(FILTYPER).sort(), ['klipp', 'mun', 'tal']);
  const nekas = [
    '/filer/minne/bord-1.json', '/filer/chatt/provdealer.json', '/filer/tal/a.json', '/filer/klipp/a.mp3', '/filer/klipp/a.txt', '/filer/klipp/a',
    '/filer/klipp/../minne/a.json', '/filer/klipp/..%2fminne/a.mp4', '/filer/klipp/%2e%2e/a.mp4', '/filer/klipp/.dold.mp4', '/filer/klipp/a\\b.mp4',
    '/filer/klipp//a.mp4', '/filer/klipp/a/b/c/d.mp4', '/filer/klipp/A.mp4', '/filer/klipp/a.mp4/', '/filer/klipp/a.mp4?x=1', 'filer/klipp/a.mp4', '/filer/klipp/',
    `/filer/klipp/${'a'.repeat(65)}.mp4`,
  ];
  for (const vag of nekas) assert.equal(lasFilvag(vag), null, vag);
});
