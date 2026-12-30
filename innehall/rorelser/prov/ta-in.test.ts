import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Kvitto, Lista } from '../paket/format.ts';
import { KVITTOFIL, lasNamnlista, lasOrd, LISTFIL, taIn } from '../ta-in.ts';
import { FILMER, minipaket, type Andring, type Kalla } from './minipaket.ts';

/** Ett påhittat ord som spelar namnet ingen får se. */
const NAMN = 'Zorblax';

/** Målfiler och en namnlista i en egen mapp. */
function mal(t: TestContext, namnrader = ['# ett påhittat namn', '', NAMN.toLowerCase()]) {
  const mapp = mkdtempSync(join(tmpdir(), 'ta-in-paket-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const namnlista = join(mapp, 'namn.txt');
  writeFileSync(namnlista, namnrader.join('\r\n'));
  const filer = { listfil: join(mapp, 'lista.json'), kvittofil: join(mapp, 'kvitto.ts') };
  return {
    mapp,
    filer,
    namnlista,
    lista: () => JSON.parse(readFileSync(filer.listfil, 'utf8')) as Lista,
    kvitto: () => JSON.parse(/= (\{[^]*\});\n$/.exec(readFileSync(filer.kvittofil, 'utf8'))![1]!) as Kvitto,
    skrivna: () => [filer.listfil, filer.kvittofil].filter((fil) => existsSync(fil)),
    text: () => [filer.listfil, filer.kvittofil].map((fil) => readFileSync(fil, 'utf8')).join('\n'),
  };
}

const filmen = (kalla: Kalla, fil: string) => kalla.filmer.find((film) => film.fil === fil)!;
const avtryckAv = (paket: string, fil: string) => createHash('sha256').update(readFileSync(join(paket, fil))).digest('hex');
const utanNamn = (text: string) => assert.doesNotMatch(text, new RegExp(NAMN, 'i'));

test('hela vägen: visar, skriver, och säger sedan att inget skiljer', async (t) => {
  const paket = minipaket(t);
  const fore = readdirSync(paket, { recursive: true });
  const m = mal(t);

  const visat = await taIn(paket, m.filer);
  assert.equal(visat.kod, 1, visat.rader.join('\n'));
  assert.equal(visat.rader[0], 'Repot har ingen lista som går att läsa.');
  assert.ok(visat.rader.includes('  Tillkommen: ge-kort P2H1C1, från A2M till A3 P2H1C1'), visat.rader.join('\n'));
  assert.deepEqual(m.skrivna(), [], 'utan --skriv skrivs inget');

  const skrivet = await taIn(paket, { ...m.filer, namnlista: m.namnlista, skriv: true });
  assert.equal(skrivet.kod, 0, skrivet.rader.join('\n'));
  assert.equal(skrivet.rader.at(-1), 'Listan och kvittot är omskrivna.');
  const { rader, poser } = m.lista();
  assert.deepEqual(rader.map((rad) => rad.avtryck).toSorted(), Object.values(FILMER).map((fil) => avtryckAv(paket, fil)).toSorted());
  assert.deepEqual(rader.find((rad) => rad.avtryck === avtryckAv(paket, FILMER.vantan))!.skarvar, [[2, 4, 'A1.2']]);
  assert.deepEqual(poser['A3P2C1']!.mal, { plats: 2, hand: 1, kort: 1 });
  assert.equal(m.text().split('\n').filter((rad) => rad.startsWith('{"avtryck"')).length, rader.length, 'en rad per film');

  const kvitto = m.kvitto();
  assert.equal(kvitto.paket, avtryckAv(paket, 'manifest.json'));
  assert.equal(kvitto.underlag['delar.json'], avtryckAv(paket, 'underlag/delar.json'));
  assert.deepEqual(kvitto.perMapp, { L1: 8, L2: 1, Slask: 2 });
  assert.equal(kvitto.otolkade, 2, 'serien och den okända');
  assert.equal(kvitto.spar.utanFilm, 1, 'kontrollbilden');
  assert.deepEqual([kvitto.bordet.utanfor, kvitto.bordet.kamerafalt, kvitto.namnlista], [0, [], true]);

  for (const val of [m.filer, { ...m.filer, namnlista: m.namnlista }, { ...m.filer, skriv: true }]) {
    assert.deepEqual(await taIn(paket, val), { rader: ['Inget skiljer.'], kod: 0 });
  }
  assert.equal(m.kvitto().namnlista, true, 'en körning utan namnlista tar inte bort uppgiften när inget skiljer');
  assert.deepEqual(readdirSync(paket, { recursive: true }), fore);
});

test('ett paket med annan form går igenom utan ändrad kod, och skillnaden räknas upp', async (t) => {
  const m = mal(t);
  assert.equal((await taIn(minipaket(t), { ...m.filer, namnlista: m.namnlista, skriv: true })).kod, 0);
  const forra = m.lista();
  const annat = minipaket(t, {
    kalla: (kalla) => {
      kalla.bilderPerSekund = 25;
      kalla.bild = { bredd: 1280, hojd: 720 };
      kalla.antal['nytt-antal'] = 5;
      const okand = filmen(kalla, FILMER.okand);
      kalla.poser['B7'] = okand.bilder[2]!;
      kalla.filmer = kalla.filmer.filter((film) => film !== okand && film.fil !== FILMER.dela);
      kalla.filmer.push({ fil: 'Extra/ny.mp4', kategori: 'nysort', id: 'nytt-slag', fran: 'A1', till: 'B7', bilder: okand.bilder.slice(0, 3) });
      // Höjer huvudet i vilan, så att den ställningen får en ny version.
      kalla.poster.find((post) => post.id === kalla.poser['A1'])!.f.h[1]! += 0.01;
    },
  });
  const { rader, kod } = await taIn(annat, { ...m.filer, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  const text = rader.join('\n');
  // Bildfrekvensen byter varje films avtryck, så vägarna som är kvar är ändrade, och serien är en ny film.
  assert.match(text, /^Vägar: tillkomna 2, borttagna 3, ändrade 8\.$/m);
  assert.match(text, /^ {2}Tillkommen: utan handling, filmen [0-9a-f]{12} i nysort, från A1 till B7$/m);
  assert.match(text, /^ {2}Borttagen: dela P2H2, från A1 till A2\.3$/m);
  assert.match(text, /^Ankarversioner: tillkomna 1, borttagna 0, ändrade 1\.\n {2}Tillkommen: B7\n {2}Ändrad: A1$/m);
  assert.match(text, /^Kvittot skiljer i: paket, .*bilderPerSekund, bild, .*uppgivet/m);
  assert.match(text, /Namnlistan är inte körd/);

  const lista = m.lista();
  assert.deepEqual([lista.bilderPerSekund, lista.bild], [25, { bredd: 1280, hojd: 720 }]);
  assert.notEqual(lista.poser['A1']!.version, forra.poser['A1']!.version);
  const ny = lista.rader.find((rad) => rad.kategori === 'nysort')!;
  assert.deepEqual([ny.mapp, ny.niva, ny.handling, ny.till], ['Extra', undefined, undefined, 'B7']);
  assert.equal(m.kvitto().uppgivet['nytt-antal'], 5);
  assert.equal(m.kvitto().namnlista, false);
});

/** Ett namn i id och filnamn, som i paketets parkerade filmer. */
const medNamn = (kalla: Kalla): void => {
  const film = filmen(kalla, FILMER.parkerad);
  film.id = `${NAMN}-prov`;
  film.fil = `Slask/prov/${NAMN}-prov.mp4`;
};

test('ett namn i ett id och ett filnamn når varken filerna, utskriften eller ett fel', async (t) => {
  const m = mal(t);
  const { rader, kod } = await taIn(minipaket(t, { kalla: medNamn }), { ...m.filer, namnlista: m.namnlista, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  utanNamn(m.text() + rader.join('\n'));

  const trasiga: Andring[] = [
    { lador: (film) => ({ stss: film.fil.includes(NAMN) }) },
    { filer: ({ manifest }) => { manifest.filmer.find((film: { fil: string }) => film.fil.includes(NAMN)).sha256 = 'a'.repeat(64); } },
    { filer: ({ manifest }) => { for (const film of manifest.filmer) film.fil = film.fil.replace('Slask/', 'Borta/'); } },
    { filer: ({ manifest }) => { manifest.schema = NAMN; } },
    { filer: ({ rorelser }) => { rorelser.poses[`${NAMN} vid bordet`] = 0; } },
    { filer: ({ spar }) => { spar[3] = `{"${NAMN}": `; } },
  ];
  for (const [i, andring] of trasiga.entries()) {
    const svar = await taIn(minipaket(t, { kalla: medNamn, ...andring }), m.filer);
    assert.equal(svar.kod, 2, `ändring ${i}`);
    utanNamn(svar.rader.join('\n'));
  }
});

test('en träff på namnlistan nekar, säger fältet men inte texten, och skriver inget', async (t) => {
  const fall: [falt: string, kalla: (kalla: Kalla) => void][] = [
    ['listan.rader.kategori', (kalla) => { filmen(kalla, FILMER.okand).kategori = `x_${NAMN}2`; }],
    ['listan.rader.mapp', (kalla) => { filmen(kalla, FILMER.okand).fil = `${NAMN}/a.mp4`; }],
    ['kvittot.uppgivet (en nyckel)', (kalla) => { kalla.antal[NAMN] = 1; }],
    ['kvittot.spar.utanMottagare (en nyckel)', (kalla) => { kalla.poster[0]!.f[NAMN] = 1; }],
    ['listan.poser (en nyckel)', (kalla) => {
      kalla.poser[NAMN] = kalla.poser['A1.2']!;
      delete kalla.poser['A1.2'];
    }],
  ];
  // Med ordgränser, för att se att _ och siffror intill namnet inte gömmer det.
  const m = mal(t, [String.raw`\b${NAMN}\b`]);
  for (const [falt, kalla] of fall) {
    const { rader, kod } = await taIn(minipaket(t, { kalla }), { ...m.filer, namnlista: m.namnlista, skriv: true });
    assert.equal(kod, 2, falt);
    assert.ok(rader.includes(`Namnlistan träffar fältet ${falt}.`), `${falt}: ${rader.length} rader`);
    utanNamn(rader.join('\n'));
    assert.deepEqual(m.skrivna(), []);
  }
});

test('ett fel pekar ut filmen, men bara med tolv tecken när namnlistan träffar kategorin', async (t) => {
  const m = mal(t);
  const trasig = (kategori: string) =>
    minipaket(t, { kalla: (kalla) => { filmen(kalla, FILMER.okand).kategori = kategori; }, lador: (film) => ({ stss: film.fil === FILMER.okand }) });
  for (const [kategori, visas] of [['slask', true], [NAMN, false]] as const) {
    const paket = trasig(kategori);
    const { rader: [rad], kod } = await taIn(paket, { ...m.filer, namnlista: m.namnlista });
    assert.equal(kod, 2);
    assert.ok(rad!.startsWith(`Filmen ${avtryckAv(paket, FILMER.okand).slice(0, 12)}: `), 'filmen pekas ut');
    assert.equal(rad!.endsWith(' Den hör till slask och går från A1 till A1.'), visas);
    utanNamn(rad!);
  }
});

test('namnlistan: kommentarer hoppas över, och en trasig eller tom lista nekas utan att visas', async (t) => {
  assert.deepEqual(lasNamnlista('\uFEFF# a\r\n\r\n  ett \r\ntvå|tre'), [/ett/i, /två|tre/i]);
  const fall: [rader: string[], svar: string][] = [
    [['ett', '# två', `(${NAMN}`], 'Rad 3 i namnlistan är inget uttryck som går att använda.'],
    [['ett', `${NAMN}|`], 'Rad 2 i namnlistan är inget uttryck som går att använda.'],
    [['# bara en kommentar'], 'Namnlistan är tom.'],
  ];
  const paket = minipaket(t);
  for (const [rader, svar] of fall) {
    const m = mal(t, rader);
    assert.deepEqual(await taIn(paket, { ...m.filer, namnlista: m.namnlista, skriv: true }), { rader: [svar], kod: 2 });
    assert.deepEqual(m.skrivna(), []);
  }
  const m = mal(t);
  assert.deepEqual(await taIn(paket, { ...m.filer, namnlista: join(m.mapp, `${NAMN}.txt`) }), { rader: ['Det gick inte att läsa namnlistan (Error).'], kod: 2 });
});

test('en trasig manifestfil och ett oväntat fel visar varken text, sökväg eller stack', async (t) => {
  const m = mal(t);
  const paket = minipaket(t);
  // Listans plats är en mapp, så den går inte att läsa.
  const mapp = join(m.mapp, NAMN);
  mkdirSync(mapp);
  assert.deepEqual(await taIn(paket, { ...m.filer, listfil: mapp }), { rader: ['Det gick inte att jämföra med repots lista (Error).'], kod: 2 });

  writeFileSync(join(paket, 'manifest.json'), `{"${NAMN}": ${NAMN}}`);
  const { rader, kod } = await taIn(paket, m.filer);
  assert.equal(kod, 2);
  assert.match(rader.join('\n'), /^manifest\.json /);
  utanNamn(rader.join('\n'));
});

test('en kamera som inte är bordets stoppar inte, men syns i kvittot och utskriften', async (t) => {
  const m = mal(t);
  const paket = minipaket(t, { filer: ({ profiler }) => { profiler.kamera.focalPx += 1; } });
  const { rader, kod } = await taIn(paket, { ...m.filer, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  assert.deepEqual(m.kvitto().bordet.kamerafalt, ['brannvidd']);
  assert.match(rader.join('\n'), /^Paketet och bordet är inte överens: 0 av \d+ kort ligger fel, .* 1 av kamerans fält skiljer\.$/m);
});

test('kommandots ord, och slutkoden från en riktig körning', () => {
  assert.deepEqual(lasOrd(['a', '--namnlista', 'n', '--skriv']), { mapp: 'a', val: { skriv: true, namnlista: 'n' } });
  assert.deepEqual(lasOrd(['--skriv', 'a']), { mapp: 'a', val: { skriv: true } });
  for (const ord of [[], ['a', 'b'], ['a', '--tvinga'], ['a', '--namnlista'], ['a', '--namnlista', '--skriv']]) assert.equal(lasOrd(ord), null, ord.join(' '));

  const fore = [LISTFIL, KVITTOFIL].map((fil) => readFileSync(fil, 'utf8'));
  const kor = (...ord: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, '..', 'ta-in.ts'), ...ord], { encoding: 'utf8' });
  assert.equal(kor().status, 2);
  const { status, stdout, stderr } = kor(join(tmpdir(), NAMN, 'finns-inte'), '--skriv');
  assert.deepEqual([status, stdout, stderr], [2, '', 'Mappen med paketet finns inte.\n']);
  assert.deepEqual([LISTFIL, KVITTOFIL].map((fil) => readFileSync(fil, 'utf8')), fore);
});
