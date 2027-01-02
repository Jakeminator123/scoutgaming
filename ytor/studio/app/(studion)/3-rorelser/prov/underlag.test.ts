// Det som kartan skickar till webbläsaren, och vem som läser listan.
import assert from 'node:assert/strict';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Kartfilm } from '@scout/innehall-filmklipp/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Kartklipp, Klippkort, Klippref, Kortrad, Schemarad, Valrad } from '@scout/innehall-rorelsescheman/format';
import { rorelseId } from '@scout/innehall-rorelsescheman/rorelse-id';
import { klippnyckeln } from '../../../../delar/klippforsok.ts';
import { forstaVagen, grannarna } from '../grannar.ts';
import { arEgetOgjort, arNytt, arOgjort, halskal, harFil, type Klipp, laget, type Ruta, STADIER, type Urval } from '../karta.ts';
import { filnamn, planera } from '../leden.ts';
import { flyttmal, kartanFor, kartunderlag, medFilmerna, somKarta } from '../underlag.ts';

const STUDION = join(import.meta.dirname, '../../../..');

/** Alla texter och alla fältnamn, var de än ligger. */
function samla(varde: unknown): { texter: string[]; falt: string[] } {
  if (typeof varde === 'string') return { texter: [varde], falt: [] };
  if (typeof varde !== 'object' || varde === null) return { texter: [], falt: [] };
  const under = Object.values(varde).map(samla);
  return { texter: under.flatMap(({ texter }) => texter), falt: [...(Array.isArray(varde) ? [] : Object.keys(varde)), ...under.flatMap(({ falt }) => falt)] };
}

test('inget avtryck, segment, kategori eller mapp skickas, och varje film utan handling är med', () => {
  const underlag = kartunderlag();
  const { texter, falt } = samla(underlag);
  const [skickat, namnen] = [new Set(texter), new Set(falt)];
  // En kategori heter som ett stadium, så det ordet säger inget. Fältnamnet prövas nedanför.
  const stadier: readonly string[] = STADIER;
  const hemligt = LISTA.rader.flatMap(({ avtryck, segment, kategori, mapp, ur }) => [avtryck, ...segment, kategori, mapp, ...(ur ? [ur] : [])])
    .filter((text) => !stadier.includes(text));
  assert.ok(hemligt.length > 0);
  // Felet säger bara hur många, aldrig vad.
  assert.equal(hemligt.filter((text) => skickat.has(text)).length, 0);
  assert.deepEqual(['avtryck', 'segment', 'kategori', 'mapp', 'kedja', 'version'].filter((namn) => namnen.has(namn)), []);
  assert.doesNotMatch(JSON.stringify(underlag), /[0-9a-f]{12}/);
  assert.ok(underlag.utanRuta.length === LISTA.rader.filter(({ handling }) => handling === undefined).length);
  assert.ok(underlag.utanRuta.every(({ ms }) => ms > 0));
});

// Dealerns klipp, som lagringen svarar ----------------------------------------------------------------------------------

const DOCKAN = { id: '00000000-0000-4000-8000-000000000001', namn: 'Docka', slag: 'docka' } as const;
const FILMDEALERN = { id: '00000000-0000-4000-8000-000000000002', namn: 'Provdealer 1', slag: 'film' } as const;
let antal = 0;
const nyttId = (): string => `00000000-0000-4000-8000-${String(++antal).padStart(12, '0')}`;
const AVTRYCK = 'ab'.repeat(32);

/** Raden ur listan som ett klipp i databasen, med rörelsens eget id. */
function inlagt(raden: Schemarad, falt: Partial<Kartklipp> = {}): Kartklipp {
  const { handling, mal, fran, till, rutor } = raden;
  const klipp: Klippref = { slag: 'rorelse', id: rorelseId(raden), version: 1 };
  return {
    klipp, kort: { handling, mal, fran: fran.namn, till: till.namn }, granskning: 'godkand', val: 'forval', listans: 'forval', viker: false, rad: null, foljerMed: true,
    garAttValja: true,
    uppgift: { slag: 'rorelse', handling, mal, fran, till, rutor, bilderPerSekund: LISTA.bilderPerSekund, bordsform: 'provform', kamera: null, rattighet: 'cleared' }, ...falt,
  };
}
/** En egen rörelse, som en exakt kopia av listans. */
const eget = (rad: Schemarad, falt: Partial<Kartklipp> = {}): Kartklipp =>
  inlagt(rad, { klipp: { slag: 'rorelse', id: nyttId(), version: 1 }, granskning: 'ny', val: 'bortvald', listans: null, foljerMed: false, ...falt });
const sparad = ({ klipp, kort }: Kartklipp, falt: Partial<Valrad> = {}): Valrad => ({
  klipp, kort, avtryck: AVTRYCK, val: 'variant', hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null, vilande: false, lage: 'kvar', revision: 1, ...falt,
});

const TEXTEN = 'Lägg kortet mjukt.';
const direktiv = (kort: Klippkort, falt: Partial<Kortrad> = {}): Kortrad => ({ kort, beskrivning: TEXTEN, stamning: null, lugn: false, revision: 1, ...falt });

const ALLT: Urval = { bara: 'allt', hogstaNiva: null };
const INLAGDA = FORSTA_RADERNA.map((rad) => inlagt(rad));
const GIVEN = FORSTA_RADERNA.find(({ handling, mal }) => handling === 'ge-kort' && mal.plats === 2 && mal.kort === 1)!;
const GIVENS_RUTA = 'ge-kort.p2.h1.k1';
const rutan = (rutor: readonly Ruta[], id: string): Ruta => rutor.find((ruta) => ruta.id === id)!;
const klippen = (rutor: readonly Ruta[]): readonly Klipp[] => rutor.flatMap(({ vagar }) => vagar.flatMap(({ klipp }) => klipp));
const namnen = (ruta: Ruta): readonly (string | undefined)[] => ruta.vagar.flatMap(({ klipp }) => klipp.map(({ rad }) => rad?.namn));

test('utan dealer, och med en docka utan egna val, är kartan som i dag, och bara det som är inlagt går att välja', () => {
  assert.equal(kartanFor(null), kartunderlag());
  const { rutor, utanRuta } = kartanFor(somKarta(DOCKAN, INLAGDA));
  assert.deepEqual(rutor.map((ruta) => ({ ...ruta, vagar: ruta.vagar.map((vag) => ({ ...vag, klipp: vag.klipp.map(({ rad: _rad, ...klipp }) => klipp) })) })), kartunderlag().rutor);
  assert.deepEqual(utanRuta, kartunderlag().utanRuta);
  const medRad = klippen(rutor).filter(({ rad }) => rad);
  assert.equal(medRad.length, INLAGDA.length);
  // Varje inlagt förval spelas ur vägens egen fil.
  for (const ruta of rutor) for (const vag of ruta.vagar) for (const { rad } of vag.klipp) if (rad) assert.equal(rad.fil, filnamn({ ruta, vag }));
});

test('ett eget klipp står på sitt kort bredvid listans, också när det är en kopia, och namnen skiljer dem åt', () => {
  const karta = somKarta(DOCKAN, [...INLAGDA, eget(GIVEN), eget(GIVEN, { val: 'variant', granskning: 'godkand', foljerMed: true })]);
  const ruta = rutan(kartanFor(karta).rutor, GIVENS_RUTA);
  assert.deepEqual(namnen(ruta).filter((namn) => namn), ['Klipp 1', 'Klipp 3', 'Klipp 2']);
  const [listans, varianten, nytt] = ruta.vagar.find(({ klipp }) => klipp.some(({ rad }) => rad))!.klipp.map(({ rad }) => rad!);
  assert.deepEqual([listans!.valt, listans!.listans, typeof listans!.fil], [true, 'forval', 'string']);
  assert.deepEqual([varianten!.valt, varianten!.fil], [true, null]);
  // Ingen har valt bort det nya. Det har bara inte fått något val.
  assert.deepEqual([nytt!.granskning, nytt!.val, nytt!.valt, nytt!.fil, nytt!.revision], ['ny', 'bortvald', false, null, null]);
});

test('en rörelse ur den låsta listan vars film är utbytt står på kartan som en rörelse listan inte har, och får aldrig den nya filmens fil', () => {
  // Samma väg, ankarversioner och rutor. Bara filmen är en annan, och därför id:t.
  const gammal = inlagt(GIVEN, { klipp: { slag: 'rorelse', id: rorelseId({ ...GIVEN, kedja: GIVEN.kedja.map((bit) => ({ ...bit, avtryck: AVTRYCK })) }), version: 1 }, garAttValja: false });
  const karta = somKarta(DOCKAN, INLAGDA.map((ett, nr) => (FORSTA_RADERNA[nr] === GIVEN ? gammal : ett)));
  const nr = karta.rader.findIndex(({ klipp }) => klipp.id === gammal.klipp.id);
  assert.deepEqual([karta.kallor[nr]!.listrad, karta.rader[nr]!.fil], [null, null]);
  assert.ok(karta.kallor.every(({ listrad }, i) => i === nr || listrad !== null), 'de andra har sina rader');

  // Den står bredvid listans nya rad, som inte är inlagd än, och lånar inget av den.
  const { rutor } = kartanFor(karta);
  assert.equal(klippen(rutor).length, STANDARD_1.length + 1);
  const pa = rutan(rutor, GIVENS_RUTA).vagar.find(({ klipp }) => klipp.some(({ rad }) => rad))!.klipp;
  assert.deepEqual(pa.map(({ rad, val }) => [rad?.klipp.id, val]).toSorted(([a], [b]) => (a ?? '').localeCompare(b ?? '')), [[undefined, 'bortvald'], [gammal.klipp.id, 'forval']]);
  assert.ok(!flyttmal(karta, rutor).some(({ klipp }) => klipp === klippnyckeln(gammal)), 'servern nekar den på varje kort');
});

test('väljer dealern bort allt på ett kort är det ett hål, fast listan har fler vägar dit som inte är inlagda', () => {
  const med = (falt: Partial<Kartklipp>, ...egna: readonly Kartklipp[]) =>
    halskal(rutan(kartanFor(somKarta(DOCKAN, [...FORSTA_RADERNA.map((rad) => inlagt(rad, rad === GIVEN ? falt : {})), ...egna])).rutor, GIVENS_RUTA), ALLT);
  assert.ok(rutan(kartunderlag().rutor, GIVENS_RUTA).vagar.length > 1);
  assert.equal(med({}), null);
  assert.equal(med({ val: 'bortvald', foljerMed: false }), 'bortvald');
  assert.equal(med({ val: 'variant' }), 'utan-forval');
  assert.equal(med({ val: 'bortvald', foljerMed: false }, eget(GIVEN)), 'utan-forval');
});

test('ett flyttat klipp står på sitt nya kort med sin egen fil, och inte kvar på det gamla', () => {
  const nyaKortet = { handling: 'titta', mal: {}, fran: 'A2.3', till: 'A2.3' };
  const flyttade = INLAGDA.map((ett, nr) => {
    if (FORSTA_RADERNA[nr] !== GIVEN) return ett;
    const flyttat = { ...ett, kort: nyaKortet, val: 'variant' as const };
    return { ...flyttat, rad: sparad(flyttat, { hurOfta: 'ofta', slutord: 'nick', revision: 4 }) };
  });
  const { rutor } = kartanFor(somKarta(DOCKAN, flyttade));
  const klippet = klippen([rutan(rutor, 'titta')]).find(({ rad }) => rad?.revision === 4)!;
  assert.deepEqual([klippet.val, klippet.hurOfta, klippet.slutord, klippet.rad!.fil], ['variant', 'ofta', 'nick', `${GIVENS_RUTA}.A2.3-A2.3`]);
  assert.ok(klippen([rutan(rutor, GIVENS_RUTA)]).every(({ rad }) => !rad));
  assert.equal(klippen(rutor).length, STANDARD_1.length);
});

test('ett flyttat klipp spelas med sin egen fil också som granne till ett annat', () => {
  const vilan = FORSTA_RADERNA.find(({ handling, fran, till }) => handling === 'vila' && fran.namn === 'A1' && till.namn === 'A1')!;
  const { rutor } = kartanFor(somKarta(DOCKAN, INLAGDA.map((ett, nr) => {
    const { handling } = FORSTA_RADERNA[nr]!;
    if (handling === 'vand-kort') return { ...ett, val: 'variant' as const };
    return FORSTA_RADERNA[nr] === vilan ? { ...ett, kort: { ...ett.kort!, handling: 'vand-kort' } } : ett;
  })));
  const fore = rutan(rutor, 'fran-skon');
  const { efter } = grannarna(rutor, { ruta: fore, vag: forstaVagen(fore, ALLT)! }, ALLT);
  assert.equal(efter?.ruta.id, 'vand-kort');
  const [led] = planera([efter]).led;
  assert.deepEqual([led!.fil, led!.lagger?.id, led!.tar], ['vila.A1-A1', 'DC2', ['DC2']]);
});

test('grannarna hoppar över en ruta som dealern har valt bort, och spelar aldrig listans väg när hon har en egen', () => {
  const foljden = (falt: Partial<Kartklipp>, slut = 'A2.3') => {
    const { rutor } = kartanFor(somKarta(DOCKAN, FORSTA_RADERNA.map((rad) => inlagt(rad, rad === GIVEN ? falt : {}))));
    const [ettan, trean] = ['ge-kort.p1.h1.k1', 'ge-kort.p3.h1.k1'].map((id) => rutan(rutor, id)) as [Ruta, Ruta];
    const vald = { ruta: ettan, vag: ettan.vagar.find(({ fran, till }) => fran === slut && till === slut)! };
    const { efter } = grannarna(rutor, vald, ALLT);
    return {
      granne: efter!.ruta.id, inlagd: efter!.vag.klipp.some(({ rad }) => rad), lagger: planera([vald, efter!]).led.map(({ lagger }) => lagger?.id),
      foreTrean: grannarna(rutor, { ruta: trean, vag: forstaVagen(trean, ALLT)! }, ALLT).fore!.ruta.id,
    };
  };
  const over = { granne: 'ge-kort.p3.h1.k1', inlagd: true, lagger: ['P1H1C1', 'P3H1C1'], foreTrean: 'ge-kort.p1.h1.k1' };
  assert.deepEqual(foljden({ val: 'bortvald', foljerMed: false }), over);
  assert.deepEqual(foljden({ val: 'variant' }), over);
  const med = { granne: GIVENS_RUTA, inlagd: true, lagger: ['P1H1C1', 'P2H1C1'], foreTrean: GIVENS_RUTA };
  assert.deepEqual(foljden({}), med);
  // Det valda slutar vid handbytet, där bara listans vägar till nästa kort börjar. Dealerns egen spelas ändå.
  assert.deepEqual(foljden({}, 'A2M'), med);
});

test('grannen är aldrig ett bortvalt klipp i stället för ett förval utan rörelse', () => {
  const hemat = FORSTA_RADERNA.find(({ handling }) => handling === 'fran-skon')!;
  /** Klippet före vändningen, när dealern har ett eget förval utan rörelse på vägen från skon. */
  const grannen = (falt: Partial<Kartklipp>) => {
    const { rutor } = kartanFor(somKarta(DOCKAN, [
      ...FORSTA_RADERNA.map((rad) => inlagt(rad, rad === hemat ? falt : {})), eget(hemat, { val: 'forval', granskning: 'godkand', foljerMed: true }),
    ]));
    assert.equal(laget(rutan(rutor, 'fran-skon'), ALLT), 'finns');
    const vandningen = rutan(rutor, 'vand-kort');
    const { fore } = grannarna(rutor, { ruta: vandningen, vag: forstaVagen(vandningen, ALLT)! }, ALLT);
    return [fore!.ruta.id, planera([fore!]).led[0]!.fil];
  };
  assert.notEqual(grannen({ val: 'bortvald', foljerMed: false })[0], 'fran-skon');
  // Är listans kvar som variant spelas den så länge, som i steg 4.
  assert.deepEqual(grannen({ val: 'variant' }), ['fran-skon', 'fran-skon.A2.3-A1']);
});

test('dealerns eget förval går före listans på ett kort som inte är inlagt', () => {
  const rad = STANDARD_1.find(({ val, mal }) => val === 'forval' && mal.hand === 2)!;
  const { rutor } = kartanFor(somKarta(DOCKAN, [...INLAGDA, eget(rad, { val: 'forval', granskning: 'godkand', foljerMed: true })]));
  const vag = rutor.flatMap(({ vagar }) => vagar).find(({ klipp }) => klipp.some(({ rad: dess }) => dess?.listans === null))!;
  assert.deepEqual(vag.klipp.filter(({ val }) => val === 'forval').map(({ rad: dess }) => dess?.namn), ['Klipp 1']);
  assert.ok(vag.klipp.length > 1);
});

test('en filmdealer har bara sina egna klipp, och ett klipp med okänd handling eller utan plats stoppar inte sidan', () => {
  const film = (falt: Partial<Kartklipp> = {}): Kartklipp => eget(GIVEN, { klipp: { slag: 'film', id: nyttId() }, ...falt });
  const okand = { handling: 'okand-handling', mal: {}, fran: 'A1', till: 'A1' };
  const karta = somKarta(FILMDEALERN, [film({ kort: okand }), film(), film({ kort: null }), film({ kort: { ...okand, handling: 'toString' } })]);
  assert.equal(karta.rader.length, 1);
  const { rutor, utanRuta } = kartanFor(karta);
  assert.deepEqual([namnen(rutan(rutor, GIVENS_RUTA)), klippen(rutor).length, utanRuta.length], [['Klipp 1'], 1, 0]);
  assert.equal(klippen(rutor)[0]!.metod, 'film');
  // Alla andra rutor är hål, för dockans rörelser är inte hennes.
  assert.ok(rutor.every((ruta) => laget(ruta, ALLT) === 'saknas'));
});

const SKON = { namn: 'A2.3', version: '1' } as const;
const kartfilm = (id: string, falt: Partial<Kartfilm> = {}): Kartfilm => ({
  id, dealer: FILMDEALERN.id, handling: 'ge-kort', plats: 2, hand: 1, kort: 1, riktning: null, fran: SKON, till: SKON, rutor: 48, bilderPerSekund: 24,
  bild: { bredd: 960, hojd: 540 }, utsnitt: { x: 0, y: 0, bredd: 960, hojd: 540 }, genomskinlighet: 'mask', handbyte: null, slappruta: 30,
  film: `filmklipp/${id}/film.webm`, spar: `filmklipp/${id}/spar.json`, tagning: nyttId(), version: 3, ...falt,
});

test('kartan har ingen films adress förrän filmerna läggs på, och då får varje klipp sin egen, också ett ogranskat', () => {
  const film = (falt: Partial<Kartklipp>): Kartklipp => eget(GIVEN, { klipp: { slag: 'film', id: nyttId() }, ...falt });
  const [ny, underkand, utan] = [film({}), film({ granskning: 'underkand' }), film({ granskning: 'godkand', val: 'forval' })];
  const karta = somKarta(FILMDEALERN, [ny, underkand, utan]);
  assert.deepEqual(karta.rader.map((rad) => rad.film), [null, null, null]);
  assert.ok(klippen(kartanFor(karta).rutor).every((klipp) => !harFil(klipp)));

  const [filmA, filmB] = [kartfilm(ny.klipp.id), kartfilm(underkand.klipp.id, { spar: null, tagning: null })];
  // En film till ett klipp som inte står på kartan hamnar ingenstans.
  const med = medFilmerna(karta, [kartfilm(nyttId()), filmB, filmA]);
  const utanId = ({ id: _id, dealer: _dealer, version: _version, ...resten }: Kartfilm) => resten;
  // Exakt lika: dealerns id, klippets id och snittets version är underlag och följer inte med.
  assert.deepEqual(med.rader.map((rad) => rad.film), [utanId(filmA), utanId(filmB), null]);
  assert.deepEqual(med.rader.map(({ film: _film, ...rad }) => rad), karta.rader.map(({ film: _film, ...rad }) => rad));
  const spelbara = klippen(kartanFor(med).rutor).filter(harFil).map(({ rad }) => rad!.granskning);
  assert.deepEqual(spelbara.toSorted(), ['ny', 'underkand']);
  // Dockans klipp får aldrig en film, vad som än skickas in.
  assert.ok(medFilmerna(somKarta(DOCKAN, INLAGDA), INLAGDA.map(({ klipp }) => kartfilm(klipp.id))).rader.every((rad) => rad.film === null));
});

test('bara kartan i steg 3 läser var ogranskade filmer ligger: aldrig steg 4, en scen eller en spelare', () => {
  const REPOT = join(STUDION, '../..');
  const filer = globSync('{innehall,spel,tjanster,visning,ytor}/**/*.{ts,tsx}', { cwd: REPOT, exclude: ['**/node_modules', '**/.next'] })
    .map((fil) => fil.replaceAll('\\', '/')).filter((fil) => !/\/prov\/|\.test\.ts$/.test(fil));
  const hamtar = (namn: string) => filer.filter((fil) => new RegExp(`^import [^;]*\\b${namn}\\b`, 'm').test(readFileSync(join(REPOT, fil), 'utf8')));
  const kartan = ['ytor/studio/app/(studion)/3-rorelser/page.tsx'];
  assert.deepEqual([hamtar('lasDealernsKartfilmer'), hamtar('medFilmerna')], [kartan, kartan]);
  // Samma sökning hittar steg 4 i läsningen av de godkända. Steg 3 läser den också, bara för att säga om steg 4 har något att spela.
  assert.deepEqual(hamtar('lasFilmdealrarnasKlipp').toSorted(), [...kartan, 'ytor/studio/app/(studion)/4-gra-studio/page.tsx']);
});

test('dealerns rader bär varken avtryck, ankarnas versioner eller något annat underlag', () => {
  const egna = [eget(GIVEN), eget(GIVEN, { val: 'variant', granskning: 'godkand' })].map((ett) => ({ ...ett, rad: sparad(ett) }));
  const karta = somKarta(DOCKAN, [...INLAGDA, ...egna]);
  // Också med en sparad text, och med ett val på ett kort som inget klipp ligger på.
  const sparat = somKarta(DOCKAN, [...INLAGDA, ...egna], { kort: [direktiv(egna[0]!.kort!)], val: egna.map(({ rad }) => rad) });
  assert.ok(samla(kartanFor(sparat)).texter.includes(TEXTEN));
  for (const skickat of [karta.rader, kartanFor(karta), sparat.rader, kartanFor(sparat)]) {
    const { texter, falt } = samla(skickat);
    assert.deepEqual(['avtryck', 'kedja', 'kallor', 'sparade', 'uppgift', 'listrad', 'bordsform', 'rattighet', 'segment', 'mapp'].filter((namn) => falt.includes(namn)), []);
    // Klippens egna id:n är det enda som får likna ett avtryck.
    const resten = texter.filter((text) => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)).join(' ');
    assert.doesNotMatch(resten, /[0-9a-f]{12}/);
    assert.ok(!texter.includes(AVTRYCK));
  }
});

test('direktiven följer med sin revision, också på ett hål och när de är tömda, men aldrig för en handling som spelet inte har', () => {
  const given: Klippkort = { handling: 'ge-kort', mal: GIVEN.mal, fran: GIVEN.fran.namn, till: GIVEN.till.namn };
  const skrivna = [direktiv(given, { stamning: 'glad', revision: 3 }), direktiv({ ...given, handling: 'titta', mal: {} }, { beskrivning: null, revision: 2 })];
  for (const dealer of [DOCKAN, FILMDEALERN]) {
    const karta = somKarta(dealer, [], { kort: [...skrivna, direktiv({ ...given, handling: 'okand-handling' })], val: [] });
    assert.deepEqual(kartanFor(karta).skrivna, skrivna);
    // Hålets kort är detsamma för båda, så texten hamnar där den andra letar.
    assert.deepEqual(rutan(kartanFor(karta).rutor, GIVENS_RUTA).fast, { fran: given.fran, till: given.till });
  }
  assert.deepEqual(kartanFor(null).skrivna, []);
});

test('en variant bär fälten ur sin sparade rad, tomma utan rad, och inget annat klipp har dem', () => {
  const falt = { hurOfta: 'ofta', slutord: 'nick', styrs: true, beskrivning: TEXTEN, stamning: 'glad' } as const;
  const [med, utan, bortvalt] = [eget(GIVEN, { val: 'variant' }), eget(GIVEN, { val: 'variant' }), eget(GIVEN)];
  const { rader } = somKarta(DOCKAN, [inlagt(GIVEN), { ...med, rad: sparad(med, falt) }, utan, { ...bortvalt, rad: sparad(bortvalt, { ...falt, val: 'bortvald' }) }]);
  assert.deepEqual(rader.map(({ variant }) => variant), [
    undefined, falt, { hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null }, undefined,
  ]);
});

test('ett kort med ankare som listan inte har är låst tills dealern har en rad på det', () => {
  const kort: Klippkort = { handling: 'ge-kort', mal: GIVEN.mal, fran: 'PROV1', till: 'PROV1' };
  const klipp = eget(GIVEN, { klipp: { slag: 'film', id: nyttId() }, kort });
  const last = (sparat?: Parameters<typeof somKarta>[2], ett = klipp) => rutan(kartanFor(somKarta(FILMDEALERN, [ett], sparat)).rutor, GIVENS_RUTA).vagar.map((vag) => vag.last);
  assert.deepEqual(last(), [true]);
  assert.deepEqual(last({ kort: [direktiv(kort)], val: [] }), [undefined]);
  assert.deepEqual(last({ kort: [], val: [sparad(klipp)] }), [undefined]);
  assert.deepEqual(last(undefined, eget(GIVEN)), [undefined]);
  assert.ok(kartanFor(somKarta(DOCKAN, INLAGDA)).rutor.every(({ vagar }) => vagar.every((vag) => !vag.last)));
});

// En egen docka ----------------------------------------------------------------------------------------------------------------

const EGEN_DOCKA = { id: '00000000-0000-4000-8000-000000000003', namn: 'Provdocka 1', slag: 'docka' } as const;
const filnyckel = ({ klipp }: Kartklipp): string => `${klipp.id} ${klipp.slag === 'rorelse' ? klipp.version : ''}`;
const JOBBET = { id: nyttId(), typ: 'baka-rorelser', lage: 'queued', framsteg: null, fel: null, avbryts: false, skapad: '2027-01-02T10:00:00.000Z', slut: null } as const;

test('en egen docka spelar varje klipp ur filen som är gjord för henne, och det som inte är färdigt har ingen fil men sitt jobb', () => {
  const vilan = INLAGDA[FORSTA_RADERNA.findIndex(({ handling, fran, till }) => handling === 'vila' && fran.namn === 'A1' && till.namn === 'A1')]!;
  const ofardigt = INLAGDA[FORSTA_RADERNA.indexOf(GIVEN)]!;
  const [gors, orort] = [eget(GIVEN), eget(GIVEN)];
  const filer = new Map(INLAGDA.filter((ett) => ett !== ofardigt).map((ett) => [filnyckel(ett), nyttId()]));
  const telefon = nyttId();
  const hennes = { filer, jobb: new Map([[gors.klipp.id, JOBBET]]), telefon, harDocka: true };
  const karta = somKarta(EGEN_DOCKA, [...INLAGDA, gors, orort], undefined, hennes);

  const raden = (ett: Kartklipp) => karta.rader.find(({ klipp }) => klipp.id === ett.klipp.id)!;
  // Det som är färdigt har sin egen fil, aldrig vägens namn som hos Scouts docka.
  for (const ett of INLAGDA.filter((den) => den !== ofardigt)) assert.deepEqual([raden(ett).fil, raden(ett).ofardig], [filer.get(filnyckel(ett)), undefined]);
  assert.deepEqual([raden(ofardigt).fil, raden(ofardigt).ofardig, raden(ofardigt).listans], [null, { jobb: null }, 'forval']);
  assert.deepEqual([raden(gors).fil, raden(gors).ofardig, raden(gors).listans], [null, { jobb: JOBBET }, null]);
  assert.deepEqual(raden(orort).ofardig, { jobb: null });
  assert.deepEqual(karta.egen, { harDocka: true, telefon, vila: filer.get(filnyckel(vilan)), fardiga: filer.size });

  // På kartan: listans klipp går att välja som förut, men det egna går varken att granska eller välja förrän det är färdigt.
  const { rutor } = kartanFor(karta);
  const givens = klippen([rutan(rutor, GIVENS_RUTA)]).filter(({ rad }) => rad);
  assert.deepEqual(givens.map(arOgjort), [true, true, true]);
  assert.deepEqual(givens.map(arEgetOgjort), [false, true, true]);
  assert.deepEqual(givens.map(arNytt), [false, false, false]);
  assert.ok(klippen(rutor).filter(({ rad }) => rad && !rad.ofardig).every(harFil));
  // Inget annat än det som rutten för ett jobb svarar följer med, och inget av serverns underlag.
  const { falt } = samla([karta.rader, kartanFor(karta)]);
  assert.deepEqual(Object.keys(raden(gors).ofardig!.jobb!).toSorted(), ['avbryts', 'fel', 'framsteg', 'id', 'lage', 'skapad', 'slut', 'typ']);
  assert.deepEqual(['personId', 'skapadAv', 'payload', 'bestallningId', 'recept', 'notering', 'filer', 'telefon', 'egen', 'kallor'].filter((namn) => falt.includes(namn)), []);

  // Scouts docka har aldrig något som inte är färdigt, och ingen egen fil.
  const scouts = somKarta(DOCKAN, [...INLAGDA, eget(GIVEN)]);
  assert.deepEqual(['egen' in scouts, scouts.rader.filter(({ ofardig }) => ofardig)], [false, []]);
});

test('en egen rörelse som inte är färdig går inte att flytta, för servern nekar den på varje kort, och listans går som förut', () => {
  const ofardigt = INLAGDA[FORSTA_RADERNA.indexOf(GIVEN)]!;
  const [ogjort, fardigt] = [eget(GIVEN, { granskning: 'godkand' }), eget(GIVEN, { granskning: 'godkand' })];
  const filer = new Map([...INLAGDA.filter((ett) => ett !== ofardigt), fardigt].map((ett) => [filnyckel(ett), nyttId()]));
  const karta = somKarta(EGEN_DOCKA, [...INLAGDA, ogjort, fardigt], undefined, { filer, jobb: new Map(), telefon: nyttId(), harDocka: true });
  const flyttas = new Set(flyttmal(karta, kartanFor(karta).rutor).map(({ klipp }) => klipp));
  assert.deepEqual([ogjort, fardigt, ofardigt].map(({ klipp }) => flyttas.has(klippnyckeln({ klipp }))), [false, true, true]);
  // Hos Scouts docka är inget ofärdigt, så samma klipp går att flytta där.
  const scouts = somKarta(DOCKAN, [...INLAGDA, ogjort]);
  assert.ok(flyttmal(scouts, kartanFor(scouts).rutor).some(({ klipp }) => klipp === klippnyckeln(ogjort)));
});

test('en egen docka utan version, eller utan färdig vila, går inte att spela, och då sägs inget klipp vara ofärdigt i onödan', () => {
  const utan = somKarta(EGEN_DOCKA, INLAGDA, undefined, { filer: new Map(), jobb: new Map(), telefon: null, harDocka: false });
  assert.deepEqual(utan.egen, { harDocka: false, telefon: null, vila: null, fardiga: 0 });
  assert.deepEqual(utan.rader.filter(({ fil, ofardig }) => fil !== null || ofardig), []);
  // Med en docka men ingen färdig rörelse är varje klipp ofärdigt, och vilan saknas.
  const ingen = somKarta(EGEN_DOCKA, INLAGDA, undefined, { filer: new Map(), jobb: new Map(), telefon: nyttId(), harDocka: true });
  assert.deepEqual([ingen.egen!.vila, ingen.egen!.fardiga, ingen.rader.every(({ ofardig }) => ofardig?.jobb === null)], [null, 0, true]);
});

test('bara page.tsx läser underlaget, och ingen annan fil i studion läser listan eller standard-1', () => {
  const filer = ['app', 'delar', 'texter'].flatMap((mapp) =>
    readdirSync(join(STUDION, mapp), { recursive: true, encoding: 'utf8' }).map((fil) => join(mapp, fil).replaceAll('\\', '/')))
    .filter((fil) => /\.tsx?$/.test(fil) && !fil.includes('/prov/'));
  const laser = (monster: RegExp) => filer.filter((fil) => monster.test(readFileSync(join(STUDION, fil), 'utf8')));
  const har = 'app/(studion)/3-rorelser';
  assert.deepEqual(laser(/^import (?!type )[^;]*(?:rorelser\/paket\/lista|blackjack\/standard-1)'/m), [`${har}/underlag.ts`]);
  assert.deepEqual(laser(/^import (?!type )[^;]*\/underlag\.ts'/m).filter((fil) => ![`${har}/page.tsx`, 'app/(studion)/4-gra-studio/page.tsx'].includes(fil)), []);
});
