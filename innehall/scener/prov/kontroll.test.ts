import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Uppgift } from '@scout/innehall-rorelsescheman/format';
import type { Bordsscen, Dockrorelse, Scendealer, Scenrorelse, Scenunderlag, Spelscen } from '../format.ts';
import { provaBordsscen, provaScen, provaSpelscen, scenbrister } from '../kontroll.ts';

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
  bakgrund: { slag: 'farg', farg: GRONT },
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

const KORTET: Scenrorelse = {
  handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 3 }, kravs: true, fran: { namn: 'A2.3', version: '1' }, till: { namn: 'A2M', version: '2' },
  rutor: 31, val: 'variant', hurOfta: 'ofta', slutord: '1', stamning: 'glad', styrs: false, fil: '/filer/kort-3.bakad',
};
const SPELSCEN: Spelscen = { ...SCEN, filer: { bord: '/filer/bord-1.glb', dockaTelefon: null }, rorelser: [KORTET] };

test('scenen till bordet är scenen med filer och rörelser, och ett okänt fält eller en rå version nekas på varje nivå', () => {
  assert.deepEqual(provaSpelscen(SPELSCEN), []);
  assert.deepEqual(provaSpelscen({ ...SPELSCEN, dealer: { slag: 'stillbild' }, rorelser: [] }), []);
  const med = (andrat: object) => provaSpelscen({ ...SPELSCEN, rorelser: [KORTET, { ...KORTET, ...andrat }] });
  const okant = (vad: string) => [`${vad}: "id" får inte finnas här.`];
  const fall: readonly (readonly [readonly string[], readonly string[]])[] = [
    [provaSpelscen({ ...SPELSCEN, id: 'x' }), okant('Scenen')],
    [provaSpelscen({ ...SPELSCEN, filer: { ...SPELSCEN.filer, id: 'x' } }), okant('Filerna')],
    [med({ id: 'x' }), okant('Rörelse 2')],
    [med({ mal: { id: 'x' } }), okant('Rörelse 2, målet')],
    [med({ fran: { ...KORTET.fran, id: 'x' } }), okant('Rörelse 2, början')],
    [provaSpelscen({ ...SPELSCEN, filer: { bord: 'blob:https://sida.example/1', dockaTelefon: null } }), ['Filerna: bordets 3D-fil saknar en adress som går att använda.']],
    [med({ fil: null }), ['Rörelse 2: filen saknar en adress som går att använda.']],
    // Rörelsens egen version av ankaret räknas ur innehållet och får inte nå spelaren.
    [med({ till: { namn: 'A2M', version: 'a1b2c3' } }), ['Rörelse 2, slutet: versionen ska vara ett nummer från 1 till 9999.']],
    // Det som utvecklaren skriver fritt får inte heller nå spelaren.
    [med({ slutord: 'tappa-kort' }), ['Rörelse 2: slutordet ska vara ett nummer från 1 till 9999.']],
    [med({ stamning: 'som Provperson A' }), ['Rörelse 2: stämningen ska vara en av spelets stämningar.']],
    [med({ till: { version: '1' } }), ['Rörelse 2, slutet: namnet saknas.']],
    [med({ mal: { plats: 8 } }), ['Rörelse 2, målet: platsen ska vara ett heltal från 1 till 7.']],
    [med({ val: 'bortvald' }), ['Rörelse 2: valet ska vara forval eller variant.']],
    [provaSpelscen({ ...SPELSCEN, dealer: FILM }), ['Scenen: bara en docka har rörelser.']],
    [provaSpelscen(SCEN), ['Filerna saknas eller har fel form.', 'Rörelserna saknas eller har fel form.']],
  ];
  for (const [brister, vantat] of fall) assert.deepEqual(brister, vantat);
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

const rorelser = (...lagen: readonly Dockrorelse['lage'][]): readonly Dockrorelse[] =>
  lagen.map((lage, nr) => ({ handling: `handling-${nr}`, mal: {}, lage }));
/** Allt är klart. */
const klara = (...uppgifter: readonly Uppgift[]): readonly Dockrorelse[] => uppgifter.map((uppgift) => ({ ...uppgift, lage: 'klar' }));
const VILA: Uppgift = { handling: 'vila', mal: {} };
const tillPlats = (plats: number, kort: number, hand = 1): Uppgift => ({ handling: 'ge-kort', mal: { plats, hand, kort } });
const tillDealern = (kort: number): Uppgift => ({ handling: 'ge-kort', mal: { kort } });
const HEL_DOCKA: Scenunderlag = {
  ...UNDERLAG, slag: 'docka', scen: SCEN,
  docka: { godkand: true, rorelser: klara(VILA, tillPlats(1, 1), tillDealern(1)), uppgifter: [VILA, tillPlats(1, 1), tillDealern(1)] },
};
const provaDocka = (andrat: Partial<Scenunderlag>, handlingar: readonly string[] = []) => provaScen({ ...HEL_DOCKA, ...andrat }, { ...KRAV, handlingar });

test('en hel docka får läggas ut, och beviset bär underlagets slag och former', () => {
  assert.deepEqual(provaDocka({ valtBordsform: 'rak-1' }, ['ge-kort', 'vila']), {
    sceneId: 'scen-1', sceneVersion: 3, godkand: true, rattighet: 'cleared', dealer: 'docka', bordsform: FORM, valtBordsform: 'rak-1', brister: [],
  });
});

test('en docka som inte är hel får inte läggas ut', () => {
  const uppgifter: readonly Uppgift[] = [];
  const fall: readonly (readonly [Scenunderlag['docka'], readonly string[]])[] = [
    [{ godkand: false, rorelser: rorelser('klar'), uppgifter }, ['Dockan är inte godkänd.']],
    [{ godkand: true, rorelser: [], uppgifter }, ['Dockan har inga rörelser.']],
    [null, ['Dockan är inte godkänd.', 'Dockan har inga rörelser.']],
    [{ godkand: true, rorelser: rorelser('klar', 'obakad'), uppgifter }, ['En rörelse är inte gjord för dockan än.']],
    [{ godkand: true, rorelser: rorelser('borta', 'klar'), uppgifter }, ['Filen till en rörelse är borta.']],
    [{ godkand: true, rorelser: rorelser('privat'), uppgifter }, ['Filen till en rörelse ligger inte där spelaren kan hämta den.']],
    [{ godkand: false, rorelser: rorelser('obakad', 'borta', 'privat', 'privat', 'obakad', 'borta', 'borta', 'klar'), uppgifter }, [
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

test('en krävd handling utan uppgifter prövas på namnet', () => {
  const medRorelser = (rader: readonly Dockrorelse[]): Partial<Scenunderlag> => ({ docka: { godkand: true, rorelser: rader, uppgifter: [] } });
  assert.deepEqual(provaDocka({}, ['vila', 'dra-kort', 'ge-kort', 'dra-kort']).brister, ['Dockan saknar en rörelse: dra kort.']);
  for (const lage of ['obakad', 'borta', 'privat'] as const) {
    const { godkand, brister } = provaDocka(medRorelser([...klara(VILA), { handling: 'ge-kort', mal: {}, lage }]), ['ge-kort']);
    assert.deepEqual([godkand, brister.length, brister.at(-1)], [false, 2, 'Dockan saknar en rörelse: ge kort.'], lage);
  }
  // En av två rörelser för handlingen räcker för handlingen, men den andra är ändå en brist.
  const delvis = rorelser('klar', 'obakad').map((rorelse) => ({ ...rorelse, handling: 'ge-kort' }));
  assert.deepEqual(provaDocka(medRorelser(delvis), ['ge-kort']).brister, ['En rörelse är inte gjord för dockan än.']);
});

test('dockan ska kunna varje plats och kort i handlingarna som krävs', () => {
  const uppgifter = [VILA, tillPlats(2, 4), tillPlats(2, 5), tillPlats(3, 1), tillDealern(3)];
  const brister = (rader: readonly Dockrorelse[], handlingar: readonly string[]) =>
    provaDocka({ docka: { godkand: true, rorelser: rader, uppgifter } }, handlingar).brister;
  const utan = (...bort: readonly number[]) => klara(...uppgifter.filter((_, nr) => !bort.includes(nr)));
  assert.deepEqual(brister(klara(...uppgifter), ['vila', 'ge-kort']), []);
  assert.deepEqual(brister(utan(2), ['vila', 'ge-kort']), ['Dockan saknar en rörelse: ge kort 5 till plats 2.']);
  assert.deepEqual(brister(utan(4), ['ge-kort']), ['Dockan saknar en rörelse: ge kort 3 till dealern.']);
  assert.deepEqual(brister(utan(2, 3, 4), ['ge-kort', 'ge-kort']), ['Dockan saknar 3 rörelser: ge kort 5 till plats 2, och 2 till.']);
  assert.deepEqual(brister(utan(0, 3), ['ge-kort', 'vila']), ['Dockan saknar en rörelse: ge kort 1 till plats 3.', 'Dockan saknar en rörelse: vila.']);
  // En lucka i en handling som inte krävs är ingen brist, och inte i själva versionen heller.
  assert.deepEqual(brister(utan(2), ['vila']), []);
  assert.deepEqual(scenbrister({ ...HEL_DOCKA, docka: { godkand: true, rorelser: utan(2), uppgifter } }), []);
  // Samma kort till en annan hand eller en annan plats fyller inte luckan. Det gör bara en rörelse som är klar.
  assert.deepEqual(brister([...utan(2), ...klara(tillPlats(2, 5, 2), tillPlats(3, 5))], ['ge-kort']), ['Dockan saknar en rörelse: ge kort 5 till plats 2.']);
  for (const lage of ['obakad', 'borta', 'privat'] as const) {
    assert.deepEqual(brister([...utan(2), { ...tillPlats(2, 5), lage }], ['ge-kort']).at(-1), 'Dockan saknar en rörelse: ge kort 5 till plats 2.', lage);
  }
});

test('luckan sägs i ord för varje slags mål', () => {
  const fall: readonly (readonly [Uppgift, string])[] = [
    [tillPlats(2, 3, 2), 'ge kort 3 till plats 2, hand 2'], [{ handling: 'samla-in', mal: { plats: 4 } }, 'samla in, plats 4'], [{ handling: 'samla-in', mal: {} }, 'samla in'],
    [{ handling: 'hand-hem', mal: { plats: 7, hand: 1, kort: 2 } }, 'hand hem, plats 7, kort 2'], [{ handling: 'marker', mal: { plats: 1, riktning: 'ut' } }, 'marker, plats 1, ut'],
  ];
  for (const [uppgift, ord] of fall) {
    const { brister } = provaDocka({ docka: { godkand: true, rorelser: klara(VILA), uppgifter: [uppgift] } }, [uppgift.handling]);
    assert.deepEqual(brister, [`Dockan saknar en rörelse: ${ord}.`]);
  }
});

test('en version som har fått en nyare nekas, men själva versionen är hel', () => {
  for (const underlag of [UNDERLAG, HEL_DOCKA]) {
    const { godkand, brister } = provaScen({ ...underlag, nyare: 4 }, KRAV);
    assert.deepEqual([godkand, brister], [false, ['Scenen har fått en nyare version. Välj den igen.']], underlag.slag);
    // Den som låser en scen, eller kör startinnehållet igen, prövar en äldre version utan den bristen.
    assert.deepEqual(scenbrister({ ...underlag, nyare: 4 }), []);
  }
});
