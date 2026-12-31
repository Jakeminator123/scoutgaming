import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Bordsscen, Dockrorelse, Scendealer, Scenunderlag } from '../format.ts';
import { provaBordsscen, provaScen, scenbrister } from '../kontroll.ts';

const FORM = 'halvcirkel-1';
const DOCKA: Scendealer = { slag: 'docka', docka: 'docka-1', version: 3, riggversion: 'rigg-2', fil: '/filer/docka-1.glb' };
const FILM: Scendealer = { slag: 'film', filmdealer: 'film-1', version: 1 };
const SCEN: Bordsscen = {
  sceneId: 'scen-1',
  version: 1,
  dealer: DOCKA,
  bord: { id: 'bord-1', namn: 'Grönt bord', form: FORM, filt: '#1a7f4b', tryck: '#f0e6c8', tra: '#3b2417' },
  mattversion: 'matt-1',
  platsversion: 'platser-1',
  bakgrund: { slag: 'farg', farg: '#00b140' },
  sko: { id: 'sko-1', namn: 'Svart sko', slag: 'sko', form: FORM },
  slask: { id: 'slask-1', namn: 'Svart slask', slag: 'slask', form: FORM },
  stol: { id: 'stol-1', namn: 'Stol', slag: 'stol', form: 'rund' },
  stillbild: '/filer/scen-1.jpg',
};

test('en scen med varje dealerslag godkänns, också utan stol och stillbild', () => {
  for (const dealer of [DOCKA, FILM, { slag: 'stillbild' }]) assert.deepEqual(provaBordsscen({ ...SCEN, dealer }), []);
  assert.deepEqual(provaBordsscen({ ...SCEN, stol: null, stillbild: null }), []);
});

test('varje del av scenen krävs, och en version är ett heltal från 1', () => {
  for (const nyckel of Object.keys(SCEN)) assert.equal(provaBordsscen({ ...SCEN, [nyckel]: undefined }).length, 1, nyckel);
  for (const version of [0, 1.5, '1', Number.NaN, 2 ** 31]) {
    assert.deepEqual(provaBordsscen({ ...SCEN, version }), ['Scenen: versionen ska vara ett heltal från 1.']);
  }
});

test('två dealerslag i samma scen nekas', () => {
  assert.deepEqual(provaBordsscen({ ...SCEN, dealer: { ...DOCKA, filmdealer: 'film-1' } }), ['Dealern: "filmdealer" får inte finnas här.']);
  assert.deepEqual(provaBordsscen({ ...SCEN, dealer: { slag: 'stillbild', fil: '/a.glb' } }), ['Dealern: "fil" får inte finnas här.']);
  assert.deepEqual(provaBordsscen({ ...SCEN, dealer: [DOCKA, { slag: 'stillbild' }] }), ['Dealern saknas eller har fel form.']);
  for (const slag of [undefined, 'video', 'toString', ['docka', 'film']]) {
    assert.deepEqual(provaBordsscen({ ...SCEN, dealer: { ...DOCKA, slag } }), ['Dealern: slaget ska vara docka, film eller stillbild.']);
  }
});

test('varje fält på dockan och filmdealern krävs', () => {
  for (const dealer of [DOCKA, FILM]) for (const nyckel of Object.keys(dealer)) {
    assert.equal(provaBordsscen({ ...SCEN, dealer: { ...dealer, [nyckel]: undefined } }).length, 1, nyckel);
  }
  assert.equal(provaBordsscen({ ...SCEN, dealer: { ...DOCKA, fil: 'javascript:1' } }).length, 1);
});

test('versionerna är id:n, inte fri text', () => {
  const krav = 'ska vara 1 till 80 små bokstäver a till z, siffror och bindestreck.';
  for (const fri of ['', 'Rigg 2', 'Ett Namn', 'namn@sida.example']) {
    assert.deepEqual(provaBordsscen({ ...SCEN, dealer: { ...DOCKA, riggversion: fri } }), [`Dealern: riggens version ${krav}`]);
    assert.deepEqual(provaBordsscen({ ...SCEN, mattversion: fri }), [`Scenen: versionen av måtten ${krav}`]);
    assert.deepEqual(provaBordsscen({ ...SCEN, platsversion: fri }), [`Scenen: versionen av kortens platser ${krav}`]);
  }
  assert.deepEqual(provaBordsscen({ ...SCEN, mattversion: MATT.version, platsversion: PLATSVERSION }), []);
});

test('en fil som bara finns i fliken är aldrig ett värde i en scen', () => {
  const fil = 'blob:https://sida.example/1';
  const bild = { slag: 'platt', bild: fil, telefonbild: null, horisont: 0, ljusstyrka: 1, oskarpa: 0, ljus: null };
  assert.deepEqual(provaBordsscen({ ...SCEN, dealer: { ...DOCKA, fil }, bakgrund: bild, stillbild: fil }), [
    'Scenen: stillbilden saknar en adress som går att använda.',
    'Dealern: dockans fil saknar en adress som går att använda.',
    'Bakgrunden: bilden saknar en adress som går att använda.',
  ]);
});

test('skon och slasken ska ha bordets form, men inte stolen', () => {
  const annan = { ...SCEN, sko: { ...SCEN.sko, form: 'rak-1' }, slask: { ...SCEN.slask, form: 'rak-1' } };
  assert.deepEqual(provaBordsscen({ ...annan, slask: SCEN.slask }), ['Skon passar inte bordet: de har olika form.']);
  assert.deepEqual(provaBordsscen({ ...annan, sko: SCEN.sko }), ['Slasken passar inte bordet: de har olika form.']);
  assert.equal(provaBordsscen({ ...SCEN, bord: { ...SCEN.bord, form: 'rak-1' } }).length, 2);
});

test('ett tillbehör på fel plats nekas', () => {
  const fel = (vad: string) => [`${vad}: ett tillbehör av fel slag ligger på den platsen.`];
  assert.deepEqual(provaBordsscen({ ...SCEN, sko: SCEN.slask }), fel('Skon'));
  assert.deepEqual(provaBordsscen({ ...SCEN, slask: SCEN.sko }), fel('Slasken'));
  assert.deepEqual(provaBordsscen({ ...SCEN, stol: SCEN.sko }), fel('Stolen'));
});

test('person, underlag, rättighet, källa och licens nekas överallt i scenen', () => {
  const delar = ['dealer', 'bord', 'bakgrund', 'sko', 'slask', 'stol'] as const;
  for (const nyckel of ['person', 'underlag', 'rattighet', 'kalla', 'licens', 'ursprung']) {
    assert.deepEqual(provaBordsscen({ ...SCEN, [nyckel]: 'x' }), [`Scenen: "${nyckel}" får inte finnas här.`]);
    for (const del of delar) {
      const brister = provaBordsscen({ ...SCEN, [del]: { ...SCEN[del], [nyckel]: 'x' } });
      assert.equal(brister.length, 1, `${del}.${nyckel}`);
      assert.match(brister[0] ?? '', new RegExp(`"${nyckel}" får inte finnas här`));
    }
  }
});

test('brister i flera delar kommer med samtidigt, och annat än en post kastar inte', () => {
  assert.deepEqual(provaBordsscen({ ...SCEN, bord: { ...SCEN.bord, filt: 'grön' }, bakgrund: { slag: 'farg', farg: 'grön' } }), [
    'Bordet: färgen på filten ska skrivas som #1a7f4b.',
    'Bakgrunden: färgen ska skrivas som #1a7f4b.',
  ]);
  for (const v of [undefined, null, 'scen', 1, [SCEN]]) assert.deepEqual(provaBordsscen(v), ['Scenen saknas eller har fel form.']);
});

const UNDERLAG: Scenunderlag = {
  sceneId: 'scen-1', version: 3, slag: 'stillbild', rattighet: 'cleared', bordsform: FORM, valtBordsform: null,
  scen: { ...SCEN, dealer: { slag: 'stillbild' } }, raderade: [], privata: [], docka: null, nyare: null,
};
const KRAV = { handlingar: [], tider: { insatsMs: 1, beslutMs: 1, ledMs: 0, kortMs: 1 } };
const prova = (andrat: Partial<Scenunderlag> = {}) => provaScen({ ...UNDERLAG, ...andrat }, KRAV);

test('en hel stillbild får läggas ut, och beviset bär underlagets slag och former', () => {
  const bevis = { sceneId: 'scen-1', sceneVersion: 3, godkand: true, rattighet: 'cleared', dealer: 'stillbild', bordsform: FORM, valtBordsform: null, brister: [] };
  assert.deepEqual(prova(), bevis);
  assert.deepEqual(prova({ valtBordsform: 'rak-1', rattighet: 'unclear' }), { ...bevis, valtBordsform: 'rak-1', rattighet: 'unclear' });
  // En stillbild har inga rörelser, så kravet på dem läses inte.
  assert.deepEqual(provaScen(UNDERLAG, { ...KRAV, handlingar: ['ge-kort'] }), bevis);
});

test('en scen med en brist får inte läggas ut', () => {
  const scen = { ...SCEN, dealer: { slag: 'stillbild' } };
  const fall: readonly (readonly [Partial<Scenunderlag>, readonly string[]])[] = [
    [{ raderade: ['bakgrunden', 'det valda bordet'] }, ['Filen till bakgrunden är borta.', 'Filen till det valda bordet är borta.']],
    [{ privata: ['stillbilden', 'det valda bordet'] }, [
      'Filen till stillbilden ligger inte där spelaren kan hämta den.', 'Filen till det valda bordet ligger inte där spelaren kan hämta den.',
    ]],
    [{ scen: { ...scen, sko: { ...SCEN.sko, form: 'rak-1' } } }, ['Skon passar inte bordet: de har olika form.']],
    [{ scen: null }, ['Scenen saknas eller har fel form.']],
    [{ slag: 'film', scen: { ...SCEN, dealer: FILM } }, ['En scen med en filmad dealer går inte att lägga ut än.']],
  ];
  for (const [andrat, brister] of fall) {
    const svar = prova(andrat);
    assert.deepEqual([svar.godkand, svar.brister], [false, brister]);
  }
});

test('en filmad dealer nekas också när allt annat är helt, och kravet på handlingar läses inte där', () => {
  const underlag: Scenunderlag = { ...UNDERLAG, slag: 'film', scen: { ...SCEN, dealer: FILM } };
  const svar = provaScen(underlag, { ...KRAV, handlingar: ['ge-kort'] });
  assert.deepEqual([svar.dealer, svar.godkand, svar.brister], ['film', false, ['En scen med en filmad dealer går inte att lägga ut än.']]);
});

const rorelser = (...lagen: readonly Dockrorelse['lage'][]): readonly Dockrorelse[] => lagen.map((lage, nr) => ({ handling: `handling-${nr}`, lage }));
const HEL_DOCKA: Scenunderlag = {
  ...UNDERLAG, slag: 'docka', scen: SCEN,
  docka: { godkand: true, rorelser: [{ handling: 'vila', lage: 'klar' }, { handling: 'ge-kort', lage: 'klar' }, { handling: 'ge-kort', lage: 'klar' }] },
};
const provaDocka = (andrat: Partial<Scenunderlag>, handlingar: readonly string[] = []) => provaScen({ ...HEL_DOCKA, ...andrat }, { ...KRAV, handlingar });

test('en hel docka får läggas ut, och beviset bär underlagets slag och former', () => {
  assert.deepEqual(provaDocka({ valtBordsform: 'rak-1' }, ['ge-kort', 'vila']), {
    sceneId: 'scen-1', sceneVersion: 3, godkand: true, rattighet: 'cleared', dealer: 'docka', bordsform: FORM, valtBordsform: 'rak-1', brister: [],
  });
});

test('en docka som inte är hel får inte läggas ut', () => {
  const fall: readonly (readonly [Scenunderlag['docka'], readonly string[]])[] = [
    [{ godkand: false, rorelser: rorelser('klar') }, ['Dockan är inte godkänd.']],
    [{ godkand: true, rorelser: [] }, ['Dockan har inga rörelser.']],
    [null, ['Dockan är inte godkänd.', 'Dockan har inga rörelser.']],
    [{ godkand: true, rorelser: rorelser('klar', 'obakad') }, ['En rörelse är inte gjord för dockan än.']],
    [{ godkand: true, rorelser: rorelser('borta', 'klar') }, ['Filen till en rörelse är borta.']],
    [{ godkand: true, rorelser: rorelser('privat') }, ['Filen till en rörelse ligger inte där spelaren kan hämta den.']],
    [{ godkand: false, rorelser: rorelser('obakad', 'borta', 'privat', 'privat', 'obakad', 'borta', 'borta', 'klar') }, [
      'Dockan är inte godkänd.', '2 rörelser är inte gjorda för dockan än.', 'Filerna till 3 rörelser är borta.',
      'Filerna till 2 rörelser ligger inte där spelaren kan hämta dem.',
    ]],
  ];
  for (const [docka, brister] of fall) {
    const svar = provaDocka({ docka });
    assert.deepEqual([svar.godkand, svar.brister], [false, brister]);
    assert.deepEqual(scenbrister({ ...HEL_DOCKA, docka }), brister);
  }
  assert.deepEqual(provaDocka({ raderade: ['dockan för telefon'] }).brister, ['Filen till dockan för telefon är borta.']);
});

test('dockan ska ha en klar rörelse för varje handling som krävs', () => {
  assert.deepEqual(provaDocka({}, ['vila', 'dra-kort', 'ge-kort', 'dra-kort']).brister, ['Dockan saknar en rörelse: dra kort.']);
  for (const lage of ['obakad', 'borta', 'privat'] as const) {
    const { godkand, brister } = provaDocka({ docka: { godkand: true, rorelser: [{ handling: 'vila', lage: 'klar' }, { handling: 'ge-kort', lage }] } }, ['ge-kort']);
    assert.deepEqual([godkand, brister.length, brister.at(-1)], [false, 2, 'Dockan saknar en rörelse: ge kort.'], lage);
  }
  // En av två rörelser för handlingen räcker för handlingen, men den andra är ändå en brist.
  const delvis = rorelser('klar', 'obakad').map((rorelse) => ({ ...rorelse, handling: 'ge-kort' }));
  assert.deepEqual(provaDocka({ docka: { godkand: true, rorelser: delvis } }, ['ge-kort']).brister, ['En rörelse är inte gjord för dockan än.']);
});

test('en version som har fått en nyare nekas, men själva versionen är hel', () => {
  for (const underlag of [UNDERLAG, HEL_DOCKA]) {
    const { godkand, brister } = provaScen({ ...underlag, nyare: 4 }, KRAV);
    assert.deepEqual([godkand, brister], [false, ['Scenen har fått en nyare version. Välj den igen.']], underlag.slag);
    // Den som låser en scen, eller kör startinnehållet igen, prövar en äldre version utan den bristen.
    assert.deepEqual(scenbrister({ ...underlag, nyare: 4 }), []);
  }
});
