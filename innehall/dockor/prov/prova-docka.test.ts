// Kommandot som bakar och mäter, utan paket och utan den riktiga dockan: allt byggs här eller är provdockan.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { baknyckel, skapaBakare } from '@scout/innehall-rigg/baka';
import { lasBakning, packaBakning, type Bakning } from '@scout/innehall-rigg/bakfil';
import { forScen, loadFigure } from '@scout/innehall-rigg/figur';
import type { Arm, Rorelse, Ruta, Spelkort } from '@scout/innehall-rorelser/format';
import { ankarversion, type Lista, type Mal, type Rad } from '@scout/innehall-rorelser/paket/format';
import { provdocka, PROVSPAR, type Provhand } from '@scout/prov-klick/provdocka';
import { lasMappfil, MAPPFIL } from '../mapp.ts';
import { brister, delUr, franSkon, kroppUr, lasNamnlista, lasOrd, mat, medNyckel, Nekat, provaDocka, provaNamn, skarvar, utanforGit, valjFilm, type Kalla, type Matning } from '../prova-docka.ts';

const arm = ({ axel, armbage, handled, punkter }: Provhand): Arm => ({ s: [...axel], e: [...armbage], w: [...handled], p: punkter.map((p) => [...p]) });
const { mitt, lang, ut } = skomynning(MATT);
const iSkon = (): Spelkort => ({ c: [...mitt], l: [...lang], n: ut.map((x) => -x) });

const sha256 = (fil: Uint8Array): string => createHash('sha256').update(fil).digest('hex');

/** En tillfällig mapp med en namnlista, dockan och en tom mapp för paketet. Tas bort efter provet. */
function mappen(t: TestContext) {
  const mapp = mkdtempSync(join(tmpdir(), 'prova-docka-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const [namnlista, docka, paket] = [join(mapp, 'namn.txt'), join(mapp, 'docka.glb'), join(mapp, 'Paket')];
  writeFileSync(namnlista, 'provnamnet');
  writeFileSync(docka, provdocka());
  mkdirSync(paket);
  return { mapp, namnlista, docka, paket };
}

/** Några rutor ur provspåret, med kortet i skon i första och sista rutan. */
function rorelse(): Rorelse {
  const frames = PROVSPAR['ge-kort'].rutor.slice(16, 22).map(({ hoger, vanster, huvud, blick }): Ruta => ({ R: arm(hoger), L: arm(vanster), h: [...huvud], g: [...blick], card: iSkon() }));
  frames[2]!.card!.c[1]! += 0.05;
  const ankare = (n: number) => ({ namn: 'A2.3', version: ankarversion(frames.at(n)!) });
  return {
    id: '0123456789ab-dra-kort-A2.3-A2.3', version: 1, namn: 'Prov', handling: 'dra-kort', plats: null, hand: null, kort: null, riktning: null,
    bordsform: MATT.form, fran: ankare(0), till: ankare(-1), bilderPerSekund: 30, landning: null, handbyte: null, gjordUr: null,
    spar: { hip: [...PROVSPAR['ge-kort'].hoft], frames, synligt: frames.map((_, n) => n > 0) },
  };
}

function lista(...rader: readonly (Mal & { avtryck: string; kategori?: string; till?: string })[]): Lista {
  const poser = { redo: { ankare: 'A2.3', version: 'a' }, byte: { ankare: 'A2M', version: 'b' }, lagt: { ankare: 'A3', version: 'c' } };
  const rad = ({ avtryck, kategori = 'giv', till = 'lagt', ...mal }: (typeof rader)[number]): Rad =>
    ({ avtryck, kategori, mapp: 'L1', fran: 'byte', till, rutor: 2, handling: 'ge-kort', mal, segment: [] });
  return { bilderPerSekund: 30, bild: MATT.kamera.bild, poser, rader: rader.map(rad) };
}

test('en film väljs på handling, mål och ankare, och given ska börja och sluta med kortet i skon', () => {
  const [ratt, annat] = ['1', '2'].map((x) => x.repeat(64)) as [string, string];
  const mal = { plats: 4, hand: 1, kort: 1 } as const;
  const vag = { handling: 'ge-kort', fran: 'A2M', till: 'A3', mal };
  const alla = lista({ ...mal, avtryck: ratt }, { ...mal, kort: 2, avtryck: annat }, { ...mal, till: 'redo', avtryck: annat }, { ...mal, kategori: 'slask', avtryck: annat });
  assert.equal(valjFilm(alla, vag).avtryck, ratt);
  assert.throws(() => valjFilm(lista(), vag), { message: 'Listan har 0 filmer för ge-kort, plats 4, kort 1, från A2M till A3. Det ska vara en.' });
  assert.throws(() => valjFilm(lista({ ...mal, avtryck: ratt }, { ...mal, avtryck: annat }), vag), /har 2 filmer/);

  assert.ok(franSkon(rorelse()));
  for (const [n, ord] of [[0, /börjar inte/], [-1, /slutar inte/]] as const) {
    const flyttat = rorelse();
    flyttat.spar.frames.at(n)!.card!.c[0]! += 0.002;
    assert.throws(() => franSkon(flyttat), ord);
    const vridet = rorelse();
    vridet.spar.frames.at(n)!.card!.l = [...ut];
    assert.throws(() => franSkon(vridet), ord);
    const utan = rorelse();
    utan.spar.frames.at(n)!.card = null;
    assert.throws(() => franSkon(utan), ord);
  }
});

test('en film som lägger ett kort har landningen bara när kortet har ett nummer', () => {
  const [avtryck, { spar }] = ['1'.repeat(64), rorelse()];
  const blev = (mal: Mal) => {
    const film = lista({ ...mal, avtryck });
    const { landning, spar: { rests } } = medNyckel(delUr(film, { ...spar, rests: 5 }, film.rader[0]!, 'Provet')).rorelse;
    return [landning, rests];
  };
  assert.deepEqual(blev({ plats: 4, hand: 1, kort: 1 }), [5, 5]);
  assert.deepEqual(blev({}), [null, undefined]);
});

test('en mapp i en arbetskopia nekas, också en som inte finns än, och inget skrivs', async (t) => {
  const { mapp, namnlista, docka } = mappen(t);
  assert.ok(utanforGit(join(mapp, 'ny', 'ut'), 'Mappen').endsWith(join('ny', 'ut')));
  assert.throws(() => utanforGit(join(import.meta.dirname, 'ny', 'ut'), 'Mappen'), { message: 'Mappen ligger i en arbetskopia. Välj en plats utanför Git.' });
  // En annan arbetskopia har en fil med namnet .git i stället för en mapp.
  mkdirSync(join(mapp, 'kopia'));
  writeFileSync(join(mapp, 'kopia', '.git'), 'gitdir: någon annanstans');
  assert.throws(() => utanforGit(join(mapp, 'kopia', 'ut'), 'Mappen'), Nekat);

  const ut = join(import.meta.dirname, 'ut');
  const iRepot = await provaDocka({ docka, paket: mapp, ut, namnlista });
  assert.deepEqual(iRepot, { kod: 2, rader: ['Mappen för utdata ligger i en arbetskopia. Välj en plats utanför Git.', 'Inget är skrivet.'] });
  assert.equal(existsSync(ut), false);
  const annanDocka = await provaDocka({ docka, paket: join(mapp, 'paket'), ut: join(mapp, 'ut'), namnlista });
  assert.deepEqual(annanDocka, { kod: 2, rader: ['Det är en annan docka än den som paketet är gjort med.', 'Inget är skrivet.'] });
  // Ett fel från datorn bär filens namn, och det visas inte.
  const saknas = await provaDocka({ docka: 'finns-inte.glb', paket: join(mapp, 'paket'), ut: join(mapp, 'ut'), namnlista });
  assert.deepEqual(saknas, { kod: 2, rader: ['Det gick inte att läsa dockan (Error).', 'Inget är skrivet.'] });
});

test('en mapp inne i paketet nekas, också när den är skriven med andra bokstäver', async (t) => {
  const { mapp, namnlista, docka, paket } = mappen(t);
  // I Windows är Paket och PAKET samma mapp. På en dator som skiljer på dem finns bara den ena.
  const andra = join(mapp, 'PAKET');
  for (const vag of [paket, ...(existsSync(andra) ? [andra] : [])]) {
    for (const ut of [vag, join(vag, 'ut'), join(vag, 'ny', 'ut')]) {
      const svar = await provaDocka({ docka, paket, ut, namnlista });
      assert.deepEqual(svar, { kod: 2, rader: ['Mappen för utdata ligger i paketet. Välj en annan mapp.', 'Inget är skrivet.'] });
    }
  }
  assert.deepEqual(readdirSync(paket), []);
  // En mapp bredvid som börjar på samma ord är en annan mapp. Då är det dockan som nekas.
  const bredvid = await provaDocka({ docka, paket, ut: `${paket}-ut`, namnlista });
  assert.match(bredvid.rader[0]!, /en annan docka/);
});

test('kommandots ord: tre platser och en namnlista, annars går det inte att köra', () => {
  const [ord, lista] = [['docka.glb', 'paket', 'ut'], ['--namnlista', 'namn.txt']];
  const val = { docka: 'docka.glb', paket: 'paket', ut: 'ut', namnlista: 'namn.txt' };
  assert.deepEqual(lasOrd([...ord, ...lista]), val);
  assert.deepEqual(lasOrd([...lista, ...ord]), val);
  for (const fel of [ord, [...ord, 'namn.txt'], [...ord, '--namnlista'], [...ord, '--namnlista', '--annat'], [...ord, 'till', ...lista], [...ord.slice(1), ...lista]]) {
    assert.equal(lasOrd(fel), null, fel.join(' '));
  }
});

/** En rörelse på provdockan för varje handling. Handlingen står i den bakade filen och i dess namn. */
const kallan = (...handlingar: readonly string[]): Kalla => ({
  basdocka: sha256(provdocka()),
  lasProv: async () => handlingar.map((handling) => {
    const [avtryck, en] = ['0123456789ab'.padEnd(64, 'f'), { ...rorelse(), handling }];
    return { vad: 'provkortet', avtryck, rorelse: { ...en, id: baknyckel(avtryck, en) } };
  }),
});

test('hela kommandot: filerna skrivs och mäts, men inget skrivs när ett namn är planterat', async (t) => {
  const { mapp, namnlista, docka, paket } = mappen(t);
  const [ut, tom] = [join(mapp, 'ut'), join(mapp, 'tom')];
  const klart = await provaDocka({ docka, paket, ut, namnlista }, kallan('dra-kort', 'fran-skon'));
  assert.deepEqual([klart.kod, klart.rader.at(-1)], [0, 'Allt är inom gränserna.']);
  // En fil per rörelse, den lätta dockan och docka.json, och inget annat.
  const filer = readdirSync(ut);
  assert.deepEqual(filer.map((namn) => namn.split('.').at(-1)).sort(), ['bakad', 'bakad', 'glb', 'json']);
  const { rad } = await (await bakaren()).bakad(rorelse());
  // Provdockan är 1 720 mm hög i sin fil. Figurmodellen visar henne lite mindre, så att armarna blir grunddockans.
  assert.ok(rad.scene_height_mm < 1720);
  assert.deepEqual(lasMappfil(readFileSync(join(ut, MAPPFIL), 'utf8')), { form: 1, basdocka: sha256(provdocka()), kallhojdMm: 1720, rad });

  const planterat = await provaDocka({ docka, paket, ut: tom, namnlista }, kallan('provnamnet'));
  assert.deepEqual(planterat, { kod: 2, rader: ['Namnlistan träffar filen för provkortet.', 'Inget är skrivet.'] });
  assert.equal(existsSync(tom), false);

  // Den bakade filen skrivs efter den lätta dockan. Går det inte säger svaret det, och en gammal docka.json är borta.
  mkdirSync(join(tom, filer.find((namn) => namn.includes('dra-kort'))!), { recursive: true });
  writeFileSync(join(tom, MAPPFIL), readFileSync(join(ut, MAPPFIL)));
  const halvt = await provaDocka({ docka, paket, ut: tom, namnlista }, kallan('dra-kort'));
  assert.deepEqual(halvt, { kod: 2, rader: ['Det gick inte att skriva filerna (Error).', 'Det kan ligga filer i mappen för utdata. De är inte mätta.'] });
  assert.equal(readdirSync(tom).length, 2);
});

test('namnlistan i UTF-8 träffar med och utan BOM, och en annan teckenkodning nekas', async (t) => {
  const { mapp, namnlista, docka, paket } = mappen(t);
  const ut = join(mapp, 'ut');
  const [ren, prickar] = ['provnamnet\r\nett\r\n', 'provnamnet\r\npåhittat\r\n'];
  const le = (text: string) => Buffer.from(text, 'utf16le');
  const be = (text: string) => le(text).swap16();
  const traff = 'Namnlistan träffar filen för provkortet.';
  const nekas = 'Namnlistan är inte hel text i UTF-8. Spara om den som UTF-8.';
  const fall: [vad: string, fil: Buffer, mening: string][] = [
    ['UTF-8', Buffer.from(prickar), traff],
    ['UTF-8 med BOM', Buffer.from(`\uFEFF${prickar}`), traff],
    ['UTF-16LE med BOM', le(`\uFEFF${ren}`), nekas],
    ['UTF-16LE utan BOM', le(ren), nekas],
    ['UTF-16BE med BOM', be(`\uFEFF${ren}`), nekas],
    ['UTF-16BE utan BOM', be(ren), nekas],
    ['UTF-8 med en rad till i UTF-16LE', Buffer.concat([Buffer.from('ett\r\n'), le(ren)]), nekas],
    ['Latin-1', Buffer.from(prickar, 'latin1'), nekas],
  ];
  for (const [vad, fil, mening] of fall) {
    writeFileSync(namnlista, fil);
    const svar = await provaDocka({ docka, paket, ut, namnlista }, kallan('provnamnet'));
    assert.deepEqual(svar, { kod: 2, rader: [mening, 'Inget är skrivet.'] }, vad);
    assert.equal(existsSync(ut), false, vad);
  }
});

test('ett planterat namn hittas i den uppackade filen och i den lätta dockan, och skrivs inte ut', async () => {
  const uttryck = lasNamnlista('# förklaring\n\n\\bprovnamnet\\b\n');
  const { bakning } = await (await bakaren()).bakad(rorelse());
  const packad = async (handling: string) => packaBakning({ ...bakning, huvud: { ...bakning.huvud, handling } });
  const fil = async (handling: string, namn = 'fil.bakad') => ({ vad: 'plats 1', namn, fil: await packad(handling) });
  provaNamn(uttryck, [await fil('dra-kort'), { vad: 'dockan', namn: 'docka.glb', fil: provdocka() }]);

  const utanNamn = (fel: unknown): boolean => fel instanceof Nekat && !/provnamnet/i.test(fel.message) && /plats 1|dockan/.test(fel.message);
  // Ordgränsen ska hålla också intill en siffra och ett understreck.
  for (const handling of ['Provnamnet', 'klipp_provnamnet7']) {
    const planterad = await fil(handling);
    assert.ok(!Buffer.from(planterad.fil).toString('latin1').includes(handling), 'filen är packad');
    assert.throws(() => provaNamn(uttryck, [planterad]), utanNamn);
  }
  assert.throws(() => provaNamn(uttryck, [{ vad: 'dockan', namn: 'docka.glb', fil: Buffer.concat([provdocka(), Buffer.from('{"name":"provnamnet 1"}')]) }]), utanNamn);
  assert.throws(() => provaNamn(uttryck, [{ vad: 'dockan', namn: 'docka-provnamnet.glb', fil: provdocka() }]), utanNamn);
  assert.throws(() => lasNamnlista('# bara en förklaring'), Nekat);
  assert.throws(() => lasNamnlista('provnamnet\n(provnamnet'), (fel: Error) => fel.message.startsWith('Rad 2 ') && !fel.message.includes('provnamnet'));
});

test('mätningen släpper en rätt fil och fäller en flyttad docka, ett flyttat kort och ett fel ankare', async () => {
  const figur = () => loadFigure(forScen(provdocka()));
  const dockor = { figur: await figur(), bakad: kroppUr((await figur()).root), latt: kroppUr((await figur()).root) };
  const spelad = rorelse();
  const { bakning, matt } = await (await bakaren()).bakad(spelad);
  const bristerna = (matning: Matning) => brister('Prov', matning, matt);
  const las = async (b: Bakning) => mat(await lasBakning(await packaBakning(b)), spelad, dockor);
  const ratt = await las(bakning);
  assert.deepEqual(bristerna(ratt), []);
  assert.equal(ratt.rutor, spelad.spar.frames.length);
  assert.ok(ratt.hand > 0 && Number.isFinite(ratt.hand) && Number.isFinite(ratt.mellan), 'en hand är över filten');

  // Roten 0,3 mm åt sidan, och sedan så långt ned att handen är 1 mm under filten.
  const flyttad = (d: readonly number[]): Bakning => {
    const flytta = (tal: readonly number[]) => tal.map((x, i) => x + d[i]!);
    const arRoten = ({ led, slag }: { led: string; slag: string }) => led === '' && slag === 'lage';
    const { kanaler, stilla } = bakning.huvud;
    assert.equal([...kanaler, ...stilla].filter(arRoten).length, 1);
    return {
      ...bakning,
      huvud: {
        ...bakning.huvud,
        kanaler: kanaler.map((k) => (arRoten(k) ? { ...k, minst: flytta(k.minst) } : k)),
        stilla: stilla.map((k) => (arRoten(k) ? { ...k, varde: flytta(k.varde) } : k)),
      },
    };
  };
  const bredvid = await las(flyttad([0.0003, 0, 0]));
  assert.ok(Math.abs(bredvid.ifran - 0.3) < 0.02);
  assert.match(bristerna(bredvid).join(), /^Prov: 0,\d+ mm från figurmodellen/);
  const nere = bristerna(await las(flyttad([0, -(Math.min(ratt.hand, ratt.mellan) + 1) / 1000, 0]))).join('\n');
  for (const ord of [/under filten i en ruta/, /under filten mellan två rutor/, /lätta dockan är .* under filten/]) assert.match(nere, ord);

  assert.match(bristerna(await las({ ...bakning, synligt: bakning.synligt.map(() => 1) })).join(), /kortet ligger inte som i spåret/);
  const { huvud } = bakning;
  assert.match(bristerna(await las({ ...bakning, huvud: { ...huvud, fran: { ...huvud.fran, version: 'en annan' } } })).join(), /ankarets version/);

  // Bakningen har inget eget tak för lyftet i källans rutor.
  assert.deepEqual(brister('Prov', ratt, { storstaLyftMm: 5 }), []);
  assert.deepEqual(brister('Prov', ratt, { storstaLyftMm: 5.8 }), ['Prov: handen är lyft 5,800 mm i en av källans rutor, och gränsen är 5.']);

  // Två klipp i samma ankare: lika när de är samma, och 0,3 mm isär när det ena är flyttat.
  assert.deepEqual(skarvar([ratt, ratt]).map(({ klipp, mm }) => [klipp, mm]), [[2, 0], [2, 0]]);
  for (const { mm } of skarvar([ratt, bredvid])) assert.ok(Math.abs(mm - 0.3) < 0.02);
});

const bakaren = () => {
  const fil = provdocka();
  return skapaBakare({ fil, avtryck: sha256(fil), lage: 'docka' });
};
