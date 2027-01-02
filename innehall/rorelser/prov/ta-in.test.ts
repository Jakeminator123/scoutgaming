import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Kvitto, Lista } from '../paket/format.ts';
import { KVITTOFIL, lasNamnlista, lasOrd, LISTFIL, taIn } from '../ta-in.ts';
import { FILMER, minipaket, type Andring, type Filer, type Kalla } from './minipaket.ts';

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
const UTAN_LISTA = { rader: ['Inget är skrivet: --skriv kräver --namnlista <fil utanför Git>, så att inget namn kommer in i repot.'], kod: 2 };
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

  for (const val of [m.filer, { ...m.filer, namnlista: m.namnlista }, { ...m.filer, namnlista: m.namnlista, skriv: true }]) {
    assert.deepEqual(await taIn(paket, val), { rader: ['Inget skiljer.'], kod: 0 });
  }
  assert.deepEqual(await taIn(paket, { ...m.filer, skriv: true }), UTAN_LISTA, 'nekas också när inget skiljer');
  assert.equal(m.kvitto().namnlista, true, 'en körning utan namnlista tar inte bort uppgiften när inget skiljer');
  assert.deepEqual(readdirSync(paket, { recursive: true }), fore);
});

test('kvittot bär styrkodens avtryck när paketet har mappen, och inget fält när den saknas', async (t) => {
  const m = mal(t);
  const skriv = { ...m.filer, namnlista: m.namnlista, skriv: true };
  // Två minipaket är lika byte för byte, så bara mappen styrkod skiljer dem åt.
  const [utan, med] = [minipaket(t), minipaket(t)];
  const filer = { 'a.ts': 'ett\r\ntvå\r\n', [`${NAMN}/b.ts`]: 'ett\ntvå\n', [`${NAMN}/djupt/${NAMN}.json`]: '{"tre": 3}\n' };
  for (const [fil, text] of Object.entries(filer)) {
    mkdirSync(join(med, 'styrkod', fil, '..'), { recursive: true });
    writeFileSync(join(med, 'styrkod', fil), text);
  }
  const lf = (text: string) => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');

  const SAKNAS = 'Paketet har ingen mapp styrkod. Kvittot får inget fält styrkod, och provet som binder riggen och listan blir rött.';
  const forst = await taIn(utan, skriv);
  assert.deepEqual([forst.kod, forst.rader.includes(SAKNAS)], [0, true], forst.rader.join('\n'));
  assert.ok(!Object.hasOwn(m.kvitto(), 'styrkod') && !m.text().includes('styrkod'), 'fältet skrivs inte när mappen saknas');

  assert.deepEqual(await taIn(med, m.filer), { rader: ['Kvittot skiljer i: styrkod.', 'Kör igen med --namnlista och --skriv för att skriva om listan och kvittot.'], kod: 1 });
  const { rader, kod } = await taIn(med, skriv);
  assert.deepEqual([kod, rader], [0, ['Kvittot skiljer i: styrkod.', 'Listan och kvittot är omskrivna.']]);
  assert.deepEqual(m.kvitto().styrkod, Object.values(filer).map(lf).toSorted(), 'sorterade, med radslutet LF');
  assert.equal(new Set(m.kvitto().styrkod).size, 2, 'samma text med två radslut är samma avtryck');
  assert.deepEqual(Object.keys(m.kvitto()).slice(4, 6), ['basdocka', 'styrkod']);
  utanNamn(m.text() + rader.join('\n'));
  assert.deepEqual(await taIn(med, m.filer), { rader: ['Inget skiljer.'], kod: 0 });

  // Ett paket utan mappen mot ett kvitto som har fältet: det som föll bort är också en skillnad.
  assert.deepEqual((await taIn(utan, m.filer)).rader.slice(0, 2), ['Kvittot skiljer i: styrkod.', SAKNAS]);
});

test('kvittot får games-commit, scenhöjd och hållningsversion bara när manifestet säger dem, och listan är densamma', async (t) => {
  const m = mal(t);
  const skriv = { ...m.filer, namnlista: m.namnlista, skriv: true };
  const med = (falt: Record<string, unknown>) => minipaket(t, { filer: ({ manifest }) => Object.assign(manifest, falt) });
  const FALT = ['gamesCommit', 'scenCm', 'hallningsversion'] as const;
  for (const falt of [{}, { gamesCommit: null, scenCm: null, hallningsversion: null }]) {
    assert.equal((await taIn(med(falt), skriv)).kod, 0);
    assert.ok(FALT.every((namn) => !Object.hasOwn(m.kvitto(), namn)), 'inget fält skrivs');
  }
  const lista = m.lista();

  const sagt = { gamesCommit: '0123456789abcdef'.repeat(3).slice(0, 40), scenCm: 181.5, hallningsversion: 3 };
  const paket = med(sagt);
  const { rader, kod } = await taIn(paket, skriv);
  assert.deepEqual([kod, rader[0]], [0, `Kvittot skiljer i: paket, ${FALT.join(', ')}.`]);
  const { gamesCommit, scenCm, hallningsversion } = m.kvitto();
  assert.deepEqual({ gamesCommit, scenCm, hallningsversion }, sagt);
  assert.deepEqual(m.lista(), lista);
  assert.deepEqual(await taIn(paket, m.filer), { rader: ['Inget skiljer.'], kod: 0 });
  assert.equal((await taIn(med({ scenCm: 181.5 }), skriv)).kod, 0);
  assert.deepEqual(FALT.filter((namn) => Object.hasOwn(m.kvitto(), namn)), ['scenCm'], 'vart och ett för sig');

  const fore = m.text();
  for (const [falt, varden, mening] of [
    ['gamesCommit', ['abc', 'A'.repeat(40), 'g'.repeat(40), 7], 'Manifestets commit i games har fel form.'],
    ['scenCm', ['181.5', 1.815, 99, 251, 1815], 'Manifestets höjd i scenen har fel form.'],
    ['hallningsversion', ['3', 0, 1.5], 'Manifestets hållningsversion har fel form.'],
  ] as const) {
    for (const varde of varden) assert.deepEqual(await taIn(med({ [falt]: varde }), skriv), { rader: [mening], kod: 2 }, String(varde));
  }
  assert.equal(m.text(), fore, 'ett nekat paket skriver inget');
});

test('--skriv utan namnlista nekar före allt annat, och inget skrivs', async (t) => {
  const m = mal(t);
  assert.deepEqual(await taIn(minipaket(t), { ...m.filer, skriv: true }), UTAN_LISTA);
  assert.deepEqual(m.skrivna(), []);
  assert.deepEqual(await taIn(join(m.mapp, 'finns-inte'), { ...m.filer, skriv: true }), UTAN_LISTA);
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
  const { rader, kod } = await taIn(annat, { ...m.filer, namnlista: m.namnlista, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  const text = rader.join('\n');
  // Bildfrekvensen byter varje films avtryck, så vägarna som är kvar är ändrade, och serien är en ny film.
  assert.match(text, /^Vägar: tillkomna 2, borttagna 3, ändrade 8\.$/m);
  assert.match(text, /^ {2}Tillkommen: utan handling, filmen [0-9a-f]{12} i nysort, från A1 till B7$/m);
  assert.match(text, /^ {2}Borttagen: dela P2H2, från A1 till A2\.3$/m);
  assert.match(text, /^Ankarversioner: tillkomna 1, borttagna 0, ändrade 1\.\n {2}Tillkommen: B7\n {2}Ändrad: A1$/m);
  assert.match(text, /^Kvittot skiljer i: paket, .*bilderPerSekund, bild, .*uppgivet/m);

  const lista = m.lista();
  assert.deepEqual([lista.bilderPerSekund, lista.bild], [25, { bredd: 1280, hojd: 720 }]);
  assert.notEqual(lista.poser['A1']!.version, forra.poser['A1']!.version);
  const ny = lista.rader.find((rad) => rad.kategori === 'nysort')!;
  assert.deepEqual([ny.mapp, ny.niva, ny.handling, ny.till], ['Extra', undefined, undefined, 'B7']);
  assert.equal(m.kvitto().uppgivet['nytt-antal'], 5);
  assert.deepEqual(m.kvitto().uppgivetOtolkat, { antal: 0, slag: {} });
});

test('en delning från en annan hand är en egen väg i utskriften och står sist i listan, och ett brutet paket skriver inget', async (t) => {
  const m = mal(t);
  const med = (id: string) => minipaket(t, {
    kalla: (kalla) => {
      const dela = filmen(kalla, FILMER.dela);
      dela.id = 'split-P2H3';
      // Kategorin kommer först i ordningen, så utan regeln hade den här filmen stått före den vanliga.
      kalla.filmer.unshift({ ...dela, fil: 'L1/prov/film-0.mp4', kategori: 'a-forst', id });
    },
  });
  const val = { ...m.filer, namnlista: m.namnlista, skriv: true };
  const nekat = await taIn(med('split-P2H3-fran-H3'), val);
  assert.deepEqual([nekat.kod, nekat.rader.length, m.skrivna()], [2, 1, []]);
  assert.match(nekat.rader[0]!, /^Filmen [0-9a-f]{12}: handen som kortet tas från ska vara lägre än handen som får det\./);

  const { rader, kod } = await taIn(med('split-P2H3-fran-H1'), val);
  assert.equal(kod, 0, rader.join('\n'));
  assert.deepEqual(rader.filter((rad) => rad.includes('dela ')), ['  Tillkommen: dela P2H3, från A1 till A2.3', '  Tillkommen: dela P2H3 ur hand 1, från A1 till A2.3']);
  const lista = m.lista();
  assert.deepEqual(lista.rader.flatMap(({ handling, mal: ett }) => (handling === 'dela' ? [ett] : [])), [{ plats: 2, hand: 3 }, { plats: 2, hand: 3, franHand: 1 }]);
  assert.equal(lista.rader.at(-1)!.kategori, 'a-forst');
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
    ['kvittot.uppgivetOtolkat.slag (en nyckel)', (kalla) => { (kalla.antal as Record<string, unknown>)[NAMN] = null; }],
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

test('ett namn med å, ä och ö i listan träffar också när det står utan prickar', async (t) => {
  const paket = minipaket(t, { kalla: (kalla) => { filmen(kalla, FILMER.okand).kategori = 'x_azorblax2'; } });
  for (const form of ['NFC', 'NFD']) {
    const m = mal(t, [String.raw`\bÅzörbläx\b`.normalize(form)]);
    const { rader, kod } = await taIn(paket, { ...m.filer, namnlista: m.namnlista, skriv: true });
    assert.deepEqual([kod, rader[0]], [2, 'Namnlistan träffar fältet listan.rader.kategori.'], form);
    assert.doesNotMatch(rader.join('\n'), /azorblax|åzörbläx/i);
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
  assert.deepEqual(lasNamnlista('\uFEFF# a\r\n\r\n  ett \r\ntvå|tre'), [/ett/i, /två|tre/i, /tva|tre/i], 'också utan prickar');
  const fall: [rader: string[], svar: string][] = [
    [['ett', '# två', `(${NAMN}`], 'Rad 3 i namnlistan är inget uttryck som går att använda.'],
    [['ett', `${NAMN}|`], 'Rad 2 i namnlistan är inget uttryck som går att använda.'],
    // Går att läsa som den står, men inte utan prickar: då går intervallet baklänges.
    [['ett', `${NAMN}[z-ö]`], 'Rad 2 i namnlistan är inget uttryck som går att använda.'],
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

test('namnlistan i UTF-8 träffar med och utan BOM, och en annan teckenkodning nekas', async (t) => {
  const paket = minipaket(t, { kalla: (kalla) => { filmen(kalla, FILMER.okand).kategori = NAMN; } });
  const m = mal(t);
  const [ren, prickar] = [`${NAMN}\r\nett\r\n`, `${NAMN}\r\npåhittat\r\n`];
  const le = (text: string) => Buffer.from(text, 'utf16le');
  const be = (text: string) => le(text).swap16();
  const traff = ['Namnlistan träffar fältet listan.rader.kategori.', 'Namnlistan träffar fältet kvittot.perKategori (en nyckel).', 'Inget är skrivet.'];
  const nekas = ['Namnlistan är inte hel text i UTF-8. Spara om den som UTF-8.'];
  const fall: [vad: string, fil: Buffer, rader: string[]][] = [
    ['UTF-8', Buffer.from(prickar), traff],
    ['UTF-8 med BOM', Buffer.from(`\uFEFF${prickar}`), traff],
    ['UTF-16LE med BOM', le(`\uFEFF${ren}`), nekas],
    ['UTF-16LE utan BOM', le(ren), nekas],
    ['UTF-16BE med BOM', be(`\uFEFF${ren}`), nekas],
    ['UTF-16BE utan BOM', be(ren), nekas],
    ['UTF-8 med en rad till i UTF-16LE', Buffer.concat([Buffer.from('ett\r\n'), le(ren)]), nekas],
    ['Latin-1', Buffer.from(prickar, 'latin1'), nekas],
  ];
  for (const [vad, fil, rader] of fall) {
    writeFileSync(m.namnlista, fil);
    assert.deepEqual(await taIn(paket, { ...m.filer, namnlista: m.namnlista, skriv: true }), { rader, kod: 2 }, vad);
    assert.deepEqual(m.skrivna(), [], vad);
  }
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
  const { rader, kod } = await taIn(paket, { ...m.filer, namnlista: m.namnlista, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  assert.deepEqual(m.kvitto().bordet.kamerafalt, ['brannvidd']);
  assert.match(rader.join('\n'), /^Paketet och bordet är inte överens: 0 av \d+ kort ligger fel, .* 1 av kamerans fält skiljer\.$/m);
});

test('kommandots ord, och slutkoden från en riktig körning', (t) => {
  assert.deepEqual(lasOrd(['a', '--namnlista', 'n', '--skriv']), { mapp: 'a', val: { skriv: true, namnlista: 'n' } });
  assert.deepEqual(lasOrd(['--skriv', 'a']), { mapp: 'a', val: { skriv: true } });
  for (const ord of [[], ['a', 'b'], ['a', '--tvinga'], ['a', '--namnlista'], ['a', '--namnlista', '--skriv']]) assert.equal(lasOrd(ord), null, ord.join(' '));

  const fore = [LISTFIL, KVITTOFIL].map((fil) => readFileSync(fil, 'utf8'));
  const kor = (...ord: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, '..', 'ta-in.ts'), ...ord], { encoding: 'utf8' });
  assert.equal(kor().status, 2);
  const saknas = join(tmpdir(), NAMN, 'finns-inte');
  for (const [ord, svar] of [
    [['--skriv'], UTAN_LISTA.rader[0]],
    [['--skriv', '--namnlista', mal(t).namnlista], 'Mappen med paketet finns inte.'],
  ] as const) {
    const { status, stdout, stderr } = kor(saknas, ...ord);
    assert.deepEqual([status, stdout, stderr], [2, '', `${svar}\n`]);
  }
  assert.deepEqual([LISTFIL, KVITTOFIL].map((fil) => readFileSync(fil, 'utf8')), fore);
});

/** Samma värde med nycklarna i omvänd ordning, på alla nivåer. Listornas ordning är kvar. */
const omvanda = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(omvanda)
  : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).toReversed().map(([k, x]) => [k, omvanda(x)]))
  : v;

/** Samma paket skrivet bakifrån: filmerna, ställningarna, antalen, underlagets listor, nycklarna och spårets rader. */
function bakifran(filer: Filer): void {
  filer.manifest.filmer.reverse();
  filer.manifest.bilder.reverse();
  filer.rorelser.filmer.reverse();
  filer.delar.reverse();
  filer.spar.reverse();
  Object.assign(filer, omvanda({ ...filer }));
}

const TVA_NAMN = (kalla: Kalla): void => { kalla.poser['A1.3'] = kalla.poser['A1.2']!; };
for (const [vad, kalla] of [['', () => {}], [', också med två namn på en bild', TVA_NAMN]] as const) {
  test(`samma paket i en annan ordning ger samma lista, byte för byte${vad}`, async (t) => {
    const [ett, tva] = [mal(t), mal(t)];
    const paket = [minipaket(t, { kalla }), minipaket(t, { kalla, filer: bakifran })];
    assert.notEqual(avtryckAv(paket[0]!, 'manifest.json'), avtryckAv(paket[1]!, 'manifest.json'));
    for (const [i, m] of [ett, tva].entries()) {
      const { rader, kod } = await taIn(paket[i]!, { ...m.filer, namnlista: m.namnlista, skriv: true });
      assert.equal(kod, 0, rader.join('\n'));
    }
    assert.ok(readFileSync(ett.filer.listfil).equals(readFileSync(tva.filer.listfil)), 'listan skiljer');
    assert.deepEqual(ett.lista().rader.find((rad) => rad.avtryck === avtryckAv(paket[0]!, FILMER.vantan))!.skarvar, [[2, 4, 'A1.2']]);
    // Avtrycken av paketets egna filer ska skilja. Resten av kvittot är detsamma, också ordningen.
    const resten = (kvitto: Kvitto): string => JSON.stringify({ ...kvitto, paket: '', underlag: {} });
    assert.equal(resten(tva.kvitto()), resten(ett.kvitto()));
  });
}

test('en ställning med ett av dealerns kort kommer in som den är', async (t) => {
  const m = mal(t);
  const paket = minipaket(t, {
    kalla: (kalla) => {
      const { A2M: fran, A3P2C1: forebild } = kalla.poser;
      const ny = kalla.poster.at(-1)!.id + 1;
      for (const [i, synlig] of [true, false].entries()) {
        const post = structuredClone(kalla.poster.find(({ id }) => id === forebild)!);
        const [x, , z] = kortplats('DC1').mitt;
        post.f.card!.c = [x, post.f.card!.c[1]!, z];
        kalla.poster.push({ ...post, id: ny + i, synlig });
      }
      kalla.poser['A3DC1'] = ny + 1;
      kalla.filmer.push({ fil: 'L1/prov/film-12.mp4', kategori: 'klipp', id: 'DC1', fran: 'A2M', till: 'A3DC1', bilder: [fran!, ny, ny + 1] });
    },
    filer: ({ rorelser }) => { rorelser.a3s['A3DC1'] = { kort: 1 }; },
  });
  const { rader, kod } = await taIn(paket, { ...m.filer, namnlista: m.namnlista, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  assert.ok(rader.includes('  Tillkommen: ge-kort C1, från A2M till A3 C1'), rader.join('\n'));
  const { ankare, mal: malet } = m.lista().poser['A3DC1']!;
  assert.deepEqual([ankare, malet], ['A3', { kort: 1 }]);
  const rad = m.lista().rader.find(({ till }) => till === 'A3DC1')!;
  assert.deepEqual([rad.handling, rad.mal, rad.kort!.at(-1)!.lagger], ['ge-kort', { kort: 1 }, 'DC1']);
  assert.equal(m.kvitto().bordet.utanfor, 0);
});

test('ett värde i antal som inte är ett antal stoppar inte: kvittot säger nyckeln och slaget, aldrig värdet', async (t) => {
  const m = mal(t);
  const nya = {
    'z-minus': -73_911, 'b-del': 0.73911, 'c-text': NAMN, 'd-svar': true, 'e-lista': [NAMN, 73_911], 'f-post': { [NAMN]: 73_911 }, 'a-tomt': null, 'g-antal': 3,
  };
  const { rader, kod } = await taIn(minipaket(t, { filer: ({ manifest }) => { Object.assign(manifest.antal, nya); } }), { ...m.filer, namnlista: m.namnlista, skriv: true });
  assert.equal(kod, 0, rader.join('\n'));
  const { uppgivet, uppgivetOtolkat } = m.kvitto();
  assert.equal(
    JSON.stringify(uppgivetOtolkat),
    JSON.stringify({ antal: 7, slag: { 'a-tomt': 'tomt', 'b-del': 'tal', 'c-text': 'text', 'd-svar': 'ja-nej', 'e-lista': 'lista', 'f-post': 'post', 'z-minus': 'tal' } }),
  );
  assert.deepEqual(Object.keys(nya).filter((nyckel) => Object.hasOwn(uppgivet, nyckel)), ['g-antal']);
  const allt = m.text() + rader.join('\n');
  utanNamn(allt);
  assert.ok(!allt.includes('73911'), 'värdet står i filerna eller i utskriften');
});
