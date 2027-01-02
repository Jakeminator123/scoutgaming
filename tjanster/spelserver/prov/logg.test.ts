// Bara de listade raderna och fälten når utskriften, med rätt typ och ett tak per timme. Siffran är raden i det gamla provet,
// ops/cloud/test/child-diagnostics.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { felkod, skapaGlesLogg, skapaLogg } from '../logg.ts';
import type { Logga } from '../typer.ts';
import { BORD, INGRESSMILJO, SKO, spelaren } from './hjalp.ts';

type Handelse = Parameters<Logga>[0];

const ANSLUTNING = 'v1.38657101-da59-4796-96e2-2dbf7e014c4b.62fe0cc0-912f-4a4d-8a56-819794c8b2c1';
const STANGD: Handelse = {
  slag: 'bord_stangd', anslutning: ANSLUTNING, av: 'server', kod: 1011, skal: 'bordet_otillgangligt', orsak: 'lasning_tid',
  alderMs: 90_600, ramar: 12, senasteLasningMs: 4_001, lasningMs: 3_900, lassteg: 'lage',
};
const LASNING: Handelse = {
  slag: 'bord_lasning', anslutning: ANSLUTNING, utfall: 'omforsok', orsak: 'lasning_tid', omforsok: 1, totalMs: 4_001,
  provaMs: 3_100, lageMs: 400, presentationMs: 380, vantandeMax: 5,
};
/** Det som aldrig får skrivas, vilket fält det än kommer i. */
const HEMLIGT = {
  aktor: spelaren().kontoId, session: 'a'.repeat(64), cookie: '__Host-spelare=hemlig-kaka', saldo: 125_000, insatsMinor: 5_000,
  adress: ['postgresql://spelserver', 'hemligt@db.example.test/spel'].join(':'), namn: 'Provkontot',
};

function samlare(nu: () => number = () => 1_000): { logga: Logga; rader: () => unknown[]; text: () => string } {
  const rader: string[] = [];
  return { logga: skapaLogg({ skriv: (rad) => void rader.push(rad), nu }), rader: () => rader.map((rad) => JSON.parse(rad)), text: () => rader.join('\n') };
}
/** Raden som skrevs, eller null. */
function skriven(handelse: unknown): unknown {
  const { logga, rader } = samlare();
  logga(handelse as Handelse);
  assert.ok(rader().length <= 1);
  return rader()[0] ?? null;
}

// child-diagnostics 21
test('en anslutnings rad har bara dess värde och tid, aldrig de extra fälten', () => {
  const rad = { slag: 'bord_ansluten', anslutning: ANSLUTNING, tidMs: 412 };
  const { logga, rader, text } = samlare();
  logga({ ...rad, ...HEMLIGT });
  logga({ ...HEMLIGT, ...rad });
  assert.deepEqual(rader(), [rad, rad]);
  for (const varde of Object.values(HEMLIGT)) assert.equal(text().includes(String(varde)), false, String(varde));
});

// child-diagnostics 31
test('en rad om en anslutning faller utan ett helt värde, och en omöjlig tid faller bort', () => {
  const [, process_, anslutning] = ANSLUTNING.split('.') as [string, string, string];
  for (const varde of [
    undefined, null, 1, {}, [], '', ANSLUTNING.toUpperCase(), `${ANSLUTNING}\n`, anslutning, `v2.${process_}.${anslutning}`,
    `v1.${process_}.${anslutning.replace('-4', '-1')}`, `v1.${process_}`, 'https://hemlig.example.test',
  ]) assert.equal(skriven({ slag: 'bord_ansluten', anslutning: varde, tidMs: 1 }), null, JSON.stringify(varde));
  for (const tidMs of [undefined, null, '412', true, {}, -1, Infinity, NaN, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(skriven({ slag: 'bord_ansluten', anslutning: ANSLUTNING, tidMs }), { slag: 'bord_ansluten', anslutning: ANSLUTNING }, String(tidMs));
  }
  assert.deepEqual(skriven({ slag: 'bord_ansluten', anslutning: ANSLUTNING, tidMs: 11.6 }), { slag: 'bord_ansluten', anslutning: ANSLUTNING, tidMs: 12 });
});

// child-diagnostics 44
test('en mottagare som kastar når aldrig den som loggar, och raden räknas ändå', () => {
  let skrivna = 0;
  const logga = skapaLogg({
    nu: () => 0,
    skriv: () => {
      skrivna++;
      throw new Error('mottagaren är borta');
    },
  });
  for (let nr = 0; nr < 60; nr++) logga({ slag: 'start', steg: 'miljo', utfall: 'klar', tidMs: nr });
  assert.equal(skrivna, 50);
  // En händelse som inte går att läsa är inte heller den som loggars bekymmer.
  const trasig = { slag: 'start', get steg(): string { throw new Error('går inte att läsa'); } };
  for (const handelse of [trasig, null, undefined, 'text']) assert.doesNotThrow(() => logga(handelse as unknown as Handelse));
});

// child-diagnostics 54
test('raden når utskriften från en riktig process', () => {
  // Windows startar ingen process utan SYSTEMROOT. Inget annat i datorns miljö följer med.
  const miljo = {
    SYSTEMROOT: process.env['SYSTEMROOT'], ...INGRESSMILJO, PORT: '4710', SPELSERVER_DATABAS_URL: ['postgresql://spelserver', 'hemligt-prov@db.example.test/spel?sslmode=verify-full'].join(':'),
  };
  const { stdout, stderr, status } = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'start.ts'), '--prova'], {
    env: miljo, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  assert.equal(status, 0, stderr);
  const { tidMs, ...rad } = JSON.parse(stdout) as { tidMs: number };
  assert.deepEqual(rad, { slag: 'start', steg: 'miljo', utfall: 'klar' });
  assert.ok(Number.isInteger(tidMs));
  assert.doesNotMatch(stdout + stderr, /hemligt-prov|example\.test|prov-ingress/);
});

// child-diagnostics 145
test('en okänd händelse, ett osäkert fält och en för lång text skrivs inte', () => {
  for (const handelse of [
    { slag: 'shared_room_socket_closed', anslutning: ANSLUTNING }, { slag: 'constructor', steg: 'miljo' }, { slag: '__proto__' }, { steg: 'miljo' }, {}, [],
  ]) assert.equal(skriven(handelse), null, JSON.stringify(handelse));

  const fel = { slag: 'kommando_fel', op: 'join', kod: 'spelet_stangt', status: 403, efterCommit: false };
  assert.deepEqual(skriven(fel), fel);
  assert.equal(skriven({ ...fel, kod: 'Bearer hemligt' }), null);
  for (const [falt, varden] of Object.entries({
    op: ['bet; drop', 'x'.repeat(64), HEMLIGT.aktor, HEMLIGT.session, HEMLIGT.cookie, HEMLIGT.adress, ['join']],
    status: ['403', 99, 600, 403.5],
    efterCommit: ['nej', 0, null],
  })) {
    const { [falt as keyof typeof fel]: _, ...utan } = fel;
    for (const varde of varden) assert.deepEqual(skriven({ ...fel, [falt]: varde }), utan, `${falt} ${JSON.stringify(varde)}`);
  }
  // Fältet är listat för ett annat slag, eller hör inte till händelsen själv.
  assert.deepEqual(skriven({ ...fel, bordId: BORD, rad: 'text' }), fel);
  assert.deepEqual(skriven(Object.assign(Object.create({ op: 'arvd' }), { slag: 'kommando_fel', kod: 'lagring' })), { slag: 'kommando_fel', kod: 'lagring' });
});

test('bordets fel bär koden och bordet, och kontonas egen rad kortas', () => {
  const fel = { slag: 'korning_fel', kod: 'bord', bordId: BORD, orsak: '40P01' };
  assert.deepEqual(skriven(fel), fel);
  assert.deepEqual(skriven({ ...fel, bordId: BORD.toUpperCase(), orsak: 'duplicate key value (id)=(1)' }), { slag: 'korning_fel', kod: 'bord' });

  const rad = JSON.stringify({ kod: 'lagring', status: 503 });
  assert.deepEqual(skriven({ slag: 'konto_fel', rad }), { slag: 'konto_fel', rad });
  assert.deepEqual(skriven({ slag: 'konto_fel', rad: 'x'.repeat(4_001) }), { slag: 'konto_fel', rad: 'x'.repeat(4_000) });
  assert.equal(skriven({ slag: 'konto_fel', rad: '' }), null);
  // En radbrytning i kontonas rad blir aldrig en egen rad i loggen.
  const { logga, text } = samlare();
  logga({ slag: 'konto_fel', rad: 'ett\n{"slag":"start"}' });
  assert.equal(text().includes('\n'), false);
});

test('raden om kärnans summa bär bara felets kod', () => {
  const rad = { slag: 'karnsumma_saknas', kod: 'ENOENT' };
  assert.deepEqual(skriven({ ...rad, ...HEMLIGT, path: '/srv/scout/grund/slump' }), rad);
  assert.equal(skriven({ ...rad, kod: "ENOENT: no such file or directory, scandir '/srv'" }), null);
});

test('raden om bokföringen har utfallet och antalet, aldrig vem eller hur mycket', () => {
  const rad = { slag: 'bokforing', utfall: 'avviker', avvikelser: 3, tidMs: 41 };
  assert.deepEqual(skriven({ ...rad, ...HEMLIGT, spelarId: HEMLIGT.aktor, rundaId: BORD, vantat: 100, fanns: 200 }), rad);
  const fallen = { slag: 'bokforing', utfall: 'gick_inte', kod: '57014', tidMs: 15_000 };
  assert.deepEqual(skriven({ ...fallen, ...HEMLIGT }), fallen);
  assert.equal(skriven({ ...rad, utfall: HEMLIGT.aktor }), null);
});

test('raderna om glömskan har slaget, bolaget och dealern, aldrig spelaren eller referensen', () => {
  const klar = { slag: 'glomska', form: 'hos_dealern', bolagId: SKO, dealerId: BORD, forsok: 3, tidMs: 12 };
  const fel = { slag: 'glomska_fel', orsak: 'nyckeln_nekas', kod: 'ECONNREFUSED', status: 401, form: 'helt', bolagId: SKO, dealerId: BORD, forsok: 3, tidMs: 12, antal: 4 };
  for (const rad of [klar, fel]) {
    assert.deepEqual(skriven({ ...rad, ...HEMLIGT, spelare: HEMLIGT.session, referens: HEMLIGT.session, text: 'glöm mig' }), rad);
  }
  // Referensen är 64 tecken, och går inte in i något av fälten.
  assert.equal(skriven({ ...klar, form: HEMLIGT.session }), null);
  assert.equal(skriven({ ...fel, orsak: HEMLIGT.session }), null);
  const { kod: _kod, form: _form, ...kvar } = fel;
  assert.deepEqual(skriven({ ...fel, kod: HEMLIGT.session, form: HEMLIGT.session }), kvar);
});

test('den glesa loggen skriver en rad per orsak och minut, och säger hur många som samlats', () => {
  let nu = 0;
  const { logga, rader } = samlare();
  const skriv = skapaGlesLogg('glomska_fel', { logga, klocka: { nu: () => nu }, sallanMs: 60_000 });
  for (; nu < 130_000; nu += 10_000) for (const orsak of ['status', 'tidsgrans']) skriv(orsak, {});
  assert.deepEqual(rader(), [1, 6, 6].flatMap((antal) => ['status', 'tidsgrans'].map((orsak) => ({ slag: 'glomska_fel', orsak, antal }))));
});

test('raden om bordsbilden har orsaken och bordet, aldrig en spelare, en referens eller ett belopp', () => {
  const rad = { slag: 'bordsbild', orsak: 'bilden_nekad', kod: 'ECONNREFUSED', falt: 'platser_0_namn', status: 503, bordId: BORD, bolagId: SKO, tidMs: 12, antal: 3 };
  assert.deepEqual(skriven({ ...rad, ...HEMLIGT, spelare: 'a1'.repeat(32), kort: ['A♠'], netto: -500, text: 'hej' }), rad);
  assert.deepEqual(skriven({ ...rad, falt: 'a1'.repeat(32), kod: HEMLIGT.adress, bolagId: HEMLIGT.session }), { slag: 'bordsbild', orsak: rad.orsak, status: 503, bordId: BORD, tidMs: 12, antal: 3 });
  assert.equal(skriven({ ...rad, orsak: 'platser[0].namn är fel' }), null);
});

test('ett okänt fel blir sin kod eller namnet på sin typ, aldrig sin text', () => {
  const text = Object.values(HEMLIGT).join(' ');
  const med = (falt: object): Error => Object.assign(new Error(text), falt);
  for (const [fel, vantad] of [
    [med({ code: '23505', detail: text }), '23505'], [med({ kod: 'lagring', code: 'P0001' }), 'lagring'], [new TypeError(text), 'TypeError'],
    [new Error(text), 'Error'], [med({ code: text, kod: HEMLIGT.aktor }), 'Error'], [med({ name: HEMLIGT.session }), 'okant_fel'],
    [new AggregateError([med({ code: 'ECONNREFUSED' })], text), 'ECONNREFUSED'], [new AggregateError([], text), 'okant_fel'],
    [text, 'okant_fel'], [undefined, 'okant_fel'], [null, 'okant_fel'], [{ code: 23505 }, 'okant_fel'],
  ] as const) assert.equal(felkod(fel), vantad);
});

// child-diagnostics 391
test('taket gäller per slag och timme, och en klocka som hoppar bakåt börjar om', () => {
  let nu = 1_000;
  const { logga, rader } = samlare(() => nu);
  const skriv = (slag: 'start' | 'stopp', antal: number): number => {
    const fore = rader().length;
    for (let nr = 0; nr < antal; nr++) logga({ slag, steg: 'allt', utfall: 'klar' });
    return rader().length - fore;
  };
  assert.equal(skriv('start', 60), 50);
  assert.equal(skriv('stopp', 1), 1, 'ett annat slag har sitt eget tak');
  nu += 3_600_000 - 1;
  assert.equal(skriv('start', 1), 0, 'samma timme');
  nu += 1;
  assert.equal(skriv('start', 60), 50, 'nästa timme');
  nu = 5;
  assert.equal(skriv('start', 1), 1, 'klockan gick bakåt');
});

// child-diagnostics 445
test('stängningen och läsningen bär koder och tider, och webbläsarens eget skäl skrivs aldrig', () => {
  assert.deepEqual(skriven({ ...STANGD, ...HEMLIGT }), STANGD);
  assert.deepEqual(skriven({ ...LASNING, ...HEMLIGT }), LASNING);

  const { skal: _skal, ...utanSkal } = STANGD;
  assert.deepEqual(skriven({ ...STANGD, av: 'motpart', kod: 4_000, skal: 'provkontot_privat' }), { ...utanSkal, av: 'motpart', kod: 4_000 });
  const { av: _av, ...utanAv } = utanSkal as typeof STANGD;
  assert.deepEqual(skriven({ ...STANGD, av: 'klienten' }), utanAv, 'utan avsändare går skälet inte att lita på');

  for (const [falt, varden] of Object.entries({
    kod: [999, 5_000, '1011', null], orsak: ['select * from play', null], ramar: [-1, 1.5], alderMs: [-1], lassteg: ['sql text'], lasningMs: ['3900'],
  })) {
    const { [falt]: _, ...utan } = STANGD;
    for (const varde of varden) assert.deepEqual(skriven({ ...STANGD, [falt]: varde }), utan, `${falt} ${JSON.stringify(varde)}`);
  }
  const { utfall: _utfall, ...utanUtfall } = LASNING;
  assert.deepEqual(skriven({ ...LASNING, utfall: 'något annat' }), utanUtfall);
});

test('kommandots rad har tiderna men varken spelare eller belopp', () => {
  const rad = { slag: 'kommando', op: 'doubleBets', provaMs: 310, transaktionMs: 820, omforsok: false };
  assert.deepEqual(skriven({ ...rad, ...HEMLIGT }), rad);
  assert.equal(skriven({ ...rad, op: 'bet; drop' }), null);
});
