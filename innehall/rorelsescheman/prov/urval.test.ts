// Urvalet utan databas: dealerns val och direktiv över en liten påhittad lista.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Klippkort, Kortrad, Schemarad, Valrad } from '../format.ts';
import { eftertradaren, provaUrvalet, type Urval, type Urvalsklipp, urvalet } from '../urval.ts';
import { schemarad } from './hjalp.ts';

const TIDER = { ledMs: 1000, kortMs: 1000 };
const KORTET = { mal: { plats: 1, hand: 1, kort: 1 } };

/** Ett klipp på en sekund. Listans rad är radens egen om inget annat sägs. */
const klipp = (id: string, rad: Schemarad, mer: Partial<Urvalsklipp> = {}): Urvalsklipp => ({
  klipp: { slag: 'rorelse', id, version: 1 }, avtryck: `avtryck-${id}`, granskning: 'godkand', niva: 1, listans: rad,
  uppgift: {
    slag: 'rorelse', handling: rad.handling, mal: rad.mal, fran: rad.fran, till: rad.till, rutor: rad.rutor, bilderPerSekund: 25, bordsform: 'provform',
    kamera: null, rattighet: 'cleared',
  },
  ...mer,
});
const kortet = ({ uppgift: { handling, mal, fran, till } }: Urvalsklipp): Klippkort => ({ handling, mal, fran: fran.namn, till: till.namn });
/** Dealerns rad på ett klipp, på klippets eget kort. */
const val = (pa: Urvalsklipp, valet: Valrad['val'], mer: Partial<Valrad> = {}): Valrad => ({
  klipp: pa.klipp, avtryck: pa.avtryck!, kort: kortet(pa), val: valet, hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null,
  vilande: false, lage: 'kvar', revision: 1, ...mer,
});
const direktiv = (pa: Urvalsklipp, mer: Partial<Kortrad>): Kortrad => ({ kort: kortet(pa), beskrivning: null, stamning: null, lugn: false, revision: 1, ...mer });

const VILA = klipp('vila', schemarad('vila', VILAN, VILAN, 25));
const TILL = klipp('till', schemarad('till-skon', VILAN, SKON, 25));
const KORT = klipp('kort', schemarad('ge-kort', SKON, SKON, 25, KORTET));
const FRAN = klipp('fran', schemarad('fran-skon', SKON, VILAN, 25, { kravs: false }));
const SVEP = klipp('svep', schemarad('svep', VILAN, VILAN, 25, { kravs: false }));
const LISTAN = [VILA, TILL, KORT, FRAN, SVEP];
/** En egen rörelse på kortets plats, som listan inte har. */
const EGEN = klipp('egen', schemarad('ge-kort', SKON, SKON, 25, KORTET), { listans: null });
const ALLA = [...LISTAN, EGEN];

const valja = (valen: readonly Valrad[], kort: readonly Kortrad[] = [], underlag = ALLA): Urval => urvalet(underlag, { kort, val: valen });
const laget = ({ klipp: alla }: Urval): Record<string, string> => Object.fromEntries(alla.map((ett) => [ett.klipp.id, ett.val]));
const lasta = ({ rader }: Urval): string[] => rader.map((rad) => `${rad.klipp.id} ${rad.val}`);
const LISTANS = ['vila forval', 'till forval', 'kort forval', 'fran forval', 'svep forval'];
const brister = (urval: Urval): string[] => provaUrvalet(urval, TIDER).brister.map(({ slag, uppgift }) => `${slag} ${uppgift.handling}`);

test('utan egna val gäller listan, och ett nytt klipp följer inte med', () => {
  const urval = valja([]);
  assert.deepEqual(lasta(urval), LISTANS);
  assert.deepEqual(urval.klipp.at(-1), {
    klipp: EGEN.klipp, uppgift: EGEN.uppgift, kort: kortet(EGEN), granskning: 'godkand', val: 'bortvald', listans: null, viker: false, rad: null, foljerMed: false,
    garAttValja: true,
  });
  assert.deepEqual(provaUrvalet(urval, TIDER), { brister: [], tomma: [] });
});

test('listans förval blir variant när dealern har ett eget, och förval igen när det försvinner', () => {
  const medEget = valja([val(EGEN, 'forval')]);
  assert.deepEqual(lasta(medEget), ['vila forval', 'till forval', 'kort variant', 'fran forval', 'svep forval', 'egen forval']);
  assert.deepEqual(medEget.klipp.find((ett) => ett.klipp.id === 'kort')!.listans, 'forval');
  assert.deepEqual(medEget.klipp.filter(({ viker }) => viker).map((ett) => ett.klipp.id), ['kort']);
  assert.deepEqual(provaUrvalet(medEget, TIDER), { brister: [], tomma: [] });
  for (const borta of [val(EGEN, 'bortvald'), val(EGEN, 'variant'), val(EGEN, 'forval', { vilande: true }), val(EGEN, 'forval', { lage: 'tillbakadragen' })]) {
    assert.equal(laget(valja([borta])).kort, 'forval', JSON.stringify(borta));
  }
  // Dealerns egen rad på listans klipp går före: den ändras inte av ett annat val.
  assert.equal(laget(valja([val(EGEN, 'variant'), val(KORT, 'bortvald')])).kort, 'bortvald');
});

test('det som är bortvalt, underkänt, vilande, tillbakadraget eller raderat följer aldrig med', () => {
  const underkand = { ...EGEN, granskning: 'underkand' } as const;
  const fall: readonly (readonly [string, Valrad, Urvalsklipp?])[] = [
    ['bortvalt', val(EGEN, 'bortvald')], ['vilande', val(EGEN, 'forval', { vilande: true })], ['raderat', val(EGEN, 'variant', { lage: 'raderad' })],
    ['tillbakadraget', val(EGEN, 'forval', { lage: 'tillbakadragen' })], ['underkänt', val(underkand, 'forval'), underkand],
    ['utan plats', val(EGEN, 'bortvald', { kort: null })],
  ];
  for (const [vad, rad, egen = EGEN] of fall) {
    const urval = valja([rad], [], [...LISTAN, egen]);
    assert.deepEqual(lasta(urval), LISTANS, vad);
    const { val: nu, foljerMed, rad: sparad } = urval.klipp.at(-1)!;
    assert.deepEqual([nu, foljerMed, sparad], ['bortvald', false, rad], vad);
  }
  // Också när listan har klippet som förval.
  assert.deepEqual(lasta(valja([], [], [{ ...KORT, granskning: 'underkand' }])), []);
});

test('en rad för en utbytt källa räknas inte, men väcker aldrig ett bortvalt klipp', () => {
  const gammal = { avtryck: 'ett-annat' };
  assert.deepEqual(lasta(valja([val(EGEN, 'forval', gammal)])), LISTANS);
  assert.deepEqual(valja([val(KORT, 'variant', { ...gammal, beskrivning: 'Gammal' })]).rader[2]!.beskrivning, null);
  assert.equal(laget(valja([val(KORT, 'variant', gammal)])).kort, 'forval');
  assert.equal(laget(valja([val(KORT, 'bortvald', gammal)])).kort, 'bortvald');
  // Listan har kvar en rörelse som paketet har bytt ut.
  const utbytt = { ...KORT, avtryck: null };
  const urval = valja([val(KORT, 'variant')], [], [VILA, TILL, utbytt, FRAN]);
  assert.equal(laget(urval).kort, 'forval');
  assert.deepEqual(brister(urval), []);
  // Inget av klippen går att välja igen, inte heller utan rad. Ett som vilar gör det.
  const gar = (valen: readonly Valrad[], pa: Urvalsklipp): boolean => valja(valen, [], [pa]).klipp[0]!.garAttValja;
  assert.deepEqual([gar([val(EGEN, 'forval', gammal)], EGEN), gar([val(KORT, 'variant')], utbytt), gar([], utbytt)], [false, false, false]);
  assert.deepEqual([gar([val(EGEN, 'forval', { lage: 'raderad' })], EGEN), gar([val(EGEN, 'forval', { vilande: true })], EGEN), gar([val(EGEN, 'bortvald')], EGEN)], [false, true, true]);
});

test('efterträdaren är listans förval, annars den första varianten på kortet som är godkänd och går att välja', () => {
  const med = (id: string, mer: Partial<Urvalsklipp> = {}): Urvalsklipp => ({ ...EGEN, klipp: { slag: 'rorelse', id, version: 1 }, avtryck: `avtryck-${id}`, ...mer });
  const [ny, sparrad, utbytt, duger, sist] = [
    med('ny', { granskning: 'ny' }), med('sparrad', { uppgift: { ...EGEN.uppgift, rattighet: 'blocked' } }), med('utbytt'), med('duger'), med('sist'),
  ];
  const varianter = [val(ny, 'variant'), val(sparrad, 'variant'), val(utbytt, 'variant', { avtryck: 'ett-annat' }), val(duger, 'variant'), val(sist, 'variant')];
  const foljd = (valen: readonly Valrad[], ut: Urvalsklipp = EGEN, lista = [VILA, TILL, FRAN, SVEP]): unknown => {
    const svar = eftertradaren(urvalet([...lista, EGEN, ny, sparrad, utbytt, duger, sist], { kort: [], val: valen }).klipp, ut.klipp);
    return svar.slag === 'tar-over' ? svar.klipp.id : svar.slag;
  };
  const forvalet = val(EGEN, 'forval');
  assert.equal(foljd([forvalet, ...varianter]), 'duger');
  assert.equal(foljd([forvalet, ...varianter], EGEN, LISTAN), 'kort', 'listans eget förval går före');
  assert.equal(foljd([forvalet, ...varianter.slice(0, 3)]), 'hal');
  assert.equal(foljd([forvalet, val(duger, 'variant', { kort: kortet(SVEP) })]), 'hal', 'bara på samma kort');
  // Ett klipp som inte är förval på kartan har ingen efterträdare, vad raden än säger.
  for (const ut of [val(EGEN, 'variant'), val(EGEN, 'forval', { vilande: true }), val(EGEN, 'forval', { lage: 'tillbakadragen' })]) assert.equal(foljd([ut, ...varianter]), 'inget');
  assert.equal(foljd(varianter, { ...EGEN, klipp: { slag: 'rorelse', id: 'okand', version: 1 } }), 'inget');
});

test('texterna är klippets egna, annars kortets, annars listans, och lugn är kortets', () => {
  const medText = { ...KORT, listans: { ...KORT.listans!, beskrivning: 'Listans', stamning: 'lugn', lugn: true } };
  const texterna = (valen: readonly Valrad[], kort: readonly Kortrad[] = []): unknown[] => {
    const { beskrivning, stamning, lugn } = valja(valen, kort, [medText]).rader[0]!;
    return [beskrivning, stamning, lugn];
  };
  assert.deepEqual(texterna([]), ['Listans', 'lugn', true]);
  assert.deepEqual(texterna([], [direktiv(KORT, { beskrivning: 'Kortets' })]), ['Kortets', 'lugn', false]);
  assert.deepEqual(texterna([val(KORT, 'forval', { stamning: 'glad' })], [direktiv(KORT, { beskrivning: 'Kortets', stamning: 'trött', lugn: true })]), ['Kortets', 'glad', true]);
  assert.deepEqual(valja([], [direktiv(SVEP, { lugn: true })]).rader.map(({ lugn }) => lugn), [false, false, false, false, true], 'bara på sitt kort');
});

test('hur ofta och slutord finns bara på en variant', () => {
  const mer = { hurOfta: 'ofta', slutord: 'tappa-kort', styrs: true } as const;
  const falten = (valet: Valrad['val']): unknown[] => {
    const { hurOfta, slutord, styrs } = valja([val(EGEN, valet, mer)]).rader.at(-1)!;
    return [hurOfta, slutord, styrs];
  };
  assert.deepEqual(falten('variant'), ['ofta', 'tappa-kort', true]);
  assert.deepEqual(falten('forval'), [null, null, true]);
});

test('ett flyttat klipp får kortets handling, och lämnar sitt eget kort tomt', () => {
  const urval = valja([val(SVEP, 'variant', { kort: kortet(VILA) })]);
  const flyttad = urval.rader.find((rad) => rad.klipp.id === 'svep')!;
  assert.deepEqual([flyttad.handling, flyttad.kravs, flyttad.val], ['vila', true, 'variant']);
  assert.deepEqual(provaUrvalet(urval, TIDER), { brister: [], tomma: [{ handling: 'svep', mal: {} }] });
});

test('en tömd uppgift är en brist när handlingen krävs, och annars en anmärkning', () => {
  const hand2 = klipp('hand-2', schemarad('ge-kort', SKON, SKON, 25, { mal: { plats: 1, hand: 2, kort: 2 } }));
  const tomt = (...borta: readonly Urvalsklipp[]) => provaUrvalet(valja(borta.map((ett) => val(ett, 'bortvald')), [], [...ALLA, hand2]), TIDER);
  assert.deepEqual(tomt(KORT), { brister: [{ slag: 'utan-klipp', uppgift: { handling: 'ge-kort', ...KORTET } }], tomma: [] });
  assert.deepEqual(tomt(SVEP, hand2), { brister: [], tomma: [{ handling: 'svep', mal: {} }, { handling: 'ge-kort', mal: { plats: 1, hand: 2, kort: 2 } }] });
});

test('en tömd väg är en brist bara när vägen hem behöver den, och då säger bristen vilken väg', () => {
  const [annanVila, vilaTill] = [klipp('vila-2', schemarad('vila', VILAN, 'A1.2', 25)), klipp('till-2', schemarad('till-skon', 'A1.2', SKON, 25))];
  const alla = [...ALLA, annanVila, vilaTill];
  const utan = (...borta: readonly Urvalsklipp[]) => provaUrvalet(valja(borta.map((ett) => val(ett, 'bortvald')), [], alla), TIDER);
  // Kartan visar inget hål, och schemat går att spela: då går det också att lägga ut.
  for (const borta of [annanVila, vilaTill]) assert.deepEqual(utan(borta), { brister: [], tomma: [] }, borta.klipp.id);
  assert.deepEqual(utan(VILA, annanVila).brister, [{ slag: 'utan-klipp', uppgift: { handling: 'vila', mal: {} } }], 'båda vägarna: hela uppgiften, en gång');
  assert.deepEqual(utan(TILL).brister, [{ slag: 'utan-klipp', uppgift: { handling: 'till-skon', mal: {} }, vag: { fran: VILAN, till: SKON } }]);
  const utanForval = provaUrvalet(valja([val(annanVila, 'variant')], [], alla), TIDER);
  assert.deepEqual(utanForval.brister, [{ slag: 'utan-forval', uppgift: { handling: 'vila', mal: {} }, vag: { fran: VILAN, till: 'A1.2' } }]);
});

test('varianter utan ett förval med samma ankare är en brist', () => {
  assert.deepEqual(brister(valja([val(KORT, 'variant')])), ['utan-forval ge-kort']);
  const annat = { namn: SKON, version: 'en-annan' };
  const annanVersion = { ...EGEN, uppgift: { ...EGEN.uppgift, fran: annat, till: annat } };
  assert.ok(brister(valja([val(annanVersion, 'variant')], [], [...LISTAN, annanVersion])).includes('utan-forval ge-kort'));
});

test('det som inte kommer hem och det som är för långt är brister', () => {
  const ut = klipp('ut', schemarad('peka', VILAN, 'A9', 25, { mal: { plats: 1 }, kravs: false }), { listans: null });
  assert.deepEqual(brister(valja([val(ut, 'forval')], [], [...ALLA, ut])), ['gar-inte-hem peka']);
  // Utan vägen från skon kommer inget kort hem. Bristen är den vägen, inte varje kort, och svepet är bara en anmärkning.
  const { brister: utanVagen, tomma } = provaUrvalet(valja([val(FRAN, 'bortvald'), val(SVEP, 'bortvald')]), TIDER);
  assert.deepEqual(utanVagen, [{ slag: 'utan-klipp', uppgift: { handling: 'fran-skon', mal: {} } }]);
  assert.deepEqual(tomma, [{ handling: 'svep', mal: {} }]);
  const langt = { ...EGEN, uppgift: { ...EGEN.uppgift, rutor: 26 } };
  assert.deepEqual(brister(valja([val(langt, 'forval')], [], [...LISTAN, langt])), ['for-langt ge-kort']);
});
