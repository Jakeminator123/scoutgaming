import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { provaBordsscen } from '../kontroll.ts';
import {
  bolagsvalUr, scenUr, scenvalUr, underlagUr, type Filadress, type Listrad, type Scenrad, type Underlagsrad, type Valrad,
} from '../ur-rad.ts';

const FORM = 'halvcirkel';
/** Som det publika lagret: en privat fil får ingen adress. */
const adress: Filadress = ({ store, path }) => (store === 'public' ? `/${path}` : null);
const fil = (path: string) => ({ store: 'public', path }) as const;

const RUM = { slag: 'rum', farg: null, horisont: -5, ljusstyrka: 2, oskarpa: 4, ljus: null, vridning: 90, speglad: true } as const;
const TOMT = { farg: null, horisont: null, ljusstyrka: null, oskarpa: null, ljus: null, vridning: null, speglad: null } as const;

const RAD: Scenrad = {
  scene_id: 'scen-1',
  version: 3,
  slag: 'docka',
  dealer_id: 'dealer-1',
  dealer_version: 2,
  placement: { mattversion: 'matt-1', platsversion: 'platser-1', riggversion: 'rigg-1' },
  bord: { id: 'bord-1', namn: 'Bord 1', form: FORM, filt: '#0f5540', tryck: '#e9dcb4', tra: '#5a5f63' },
  bakgrund: RUM,
  sko: { id: 'sko-1', namn: 'Sko 1', slag: 'sko', form: FORM },
  slask: { id: 'slask-1', namn: 'Slask 1', slag: 'slask', form: FORM },
  stol: { id: 'stol-1', namn: 'Stol 1', slag: 'stol', form: 'rund' },
  filer: {
    dealer_desktop: fil('docka.glb'),
    background: fil('rum.webp'),
    background_mobile: fil('rum-telefon.webp'),
    still: fil('scen.webp'),
  },
};

const VAL: Valrad = { ...RAD, namn: 'Scen 1', dealernamn: 'Dealer 1', dealer_klar: true, rattighet: 'cleared', bakgrund_id: 'bakgrund-1', bakgrundsnamn: 'Bakgrund 1' };

test('en docka i ett rum blir en scen med varje fält på sin plats', () => {
  assert.deepEqual(scenUr(RAD, adress), {
    sceneId: 'scen-1',
    version: 3,
    dealer: { slag: 'docka', docka: 'dealer-1', version: 2, riggversion: 'rigg-1', fil: '/docka.glb' },
    bord: RAD.bord,
    mattversion: 'matt-1',
    platsversion: 'platser-1',
    bakgrund: {
      slag: 'rum', bild: '/rum.webp', telefonbild: '/rum-telefon.webp', horisont: -5, ljusstyrka: 2, oskarpa: 4, ljus: null,
      vridning: 90, speglad: true,
    },
    sko: RAD.sko,
    slask: RAD.slask,
    stol: RAD.stol,
    stillbild: '/scen.webp',
  });
});

test('film och stillbild bär bara sina egna fält, också när placement har mer', () => {
  assert.deepEqual(scenUr({ ...RAD, slag: 'film' }, adress)?.dealer, { slag: 'film', filmdealer: 'dealer-1', version: 2 });
  const stillbild = scenUr({ ...RAD, slag: 'stillbild', dealer_id: null, dealer_version: null }, adress);
  assert.deepEqual(stillbild?.dealer, { slag: 'stillbild' });
});

test('färg, studio och platt bild bär bara slagets fält', () => {
  const visning = (bakgrund: Scenrad['bakgrund']) => scenUr({ ...RAD, bakgrund }, adress)?.bakgrund;
  assert.deepEqual(visning({ ...TOMT, slag: 'farg', farg: GRONT }), { slag: 'farg', farg: GRONT });
  assert.deepEqual(visning({ ...TOMT, slag: 'studio' }), { slag: 'studio' });
  assert.deepEqual(visning({ ...RUM, slag: 'platt', vridning: null, speglad: null }), {
    slag: 'platt', bild: '/rum.webp', telefonbild: '/rum-telefon.webp', horisont: -5, ljusstyrka: 2, oskarpa: 4, ljus: null,
  });
});

test('en okänd nyckel ur placement följer aldrig med ut', () => {
  const scen = scenUr({ ...RAD, placement: { ...RAD.placement, anteckning: 'hemlig-1' } }, adress);
  assert.deepEqual(scen, scenUr(RAD, adress));
  assert.ok(scen);
});

test('en scen som saknar något den måste ha blir null', () => {
  const utan = (del: 'dealer_desktop' | 'background') => ({ filer: { ...RAD.filer, [del]: undefined } });
  const fall: Readonly<Record<string, Partial<Scenrad>>> = {
    'tom placement': { placement: {} },
    'docka utan riggversion': { placement: { mattversion: 'matt-1', platsversion: 'platser-1' } },
    'fel sorts version': { placement: { ...RAD.placement, mattversion: 7 } },
    'inga filer': { filer: null },
    'docka utan fil': utan('dealer_desktop'),
    'rum utan bild': utan('background'),
    'privat docka': { filer: { ...RAD.filer, dealer_desktop: { store: 'blob', path: 'docka.glb' } } },
    'gammal scen utan sko': { sko: null },
    'gammal scen utan slask': { slask: null },
    'sko i annan form': { sko: { id: 'sko-1', namn: 'Sko 1', slag: 'sko', form: 'rund' } },
    'gammal färg på filten': { bord: { ...RAD.bord, filt: 'grön' } },
  };
  for (const [namn, andrat] of Object.entries(fall)) assert.equal(scenUr({ ...RAD, ...andrat }, adress), null, namn);
});

test('en saknad stillbild, telefonbild eller stol blir bara ett tomt fält', () => {
  const { dealer_desktop, background } = RAD.filer!;
  const hel = scenUr(RAD, adress);
  assert.ok(hel?.bakgrund.slag === 'rum');
  assert.deepEqual(scenUr({ ...RAD, stol: null, filer: { dealer_desktop, background } }, adress), {
    ...hel, stol: null, stillbild: null, bakgrund: { ...hel.bakgrund, telefonbild: null },
  });
});

test('listan ordnas efter namn och sedan id, och en privat stillbild blir null', () => {
  const rad = (scene_id: string, namn: string, stillbild: Listrad['stillbild'] = null): Listrad => ({
    scene_id, version: 1, namn, slag: 'docka', rattighet: 'unclear', stillbild,
  });
  const lista = scenvalUr(
    [rad('d', 'Scen 10'), rad('c', 'Scen 2'), rad('b', 'Ö'), rad('a', 'Scen 2', fil('a.webp')), rad('e', 'Å', { store: 'blob', path: 'e.webp' })],
    adress,
  );
  assert.deepEqual(lista.map(({ sceneId, stillbild }) => [sceneId, stillbild]), [['a', '/a.webp'], ['c', null], ['d', null], ['e', null], ['b', null]]);
  assert.deepEqual(lista[0], { sceneId: 'a', version: 1, namn: 'Scen 2', slag: 'docka', stillbild: '/a.webp', rattighet: 'unclear' });
});

test('samma dealer, bakgrund och bord i två scener blir ett val var, med den första scenens förval', () => {
  const andra: Valrad = {
    ...VAL, scene_id: 'scen-2', version: 1, namn: 'Scen 2', rattighet: 'unclear', bakgrund_id: 'bakgrund-2', bakgrundsnamn: 'Bakgrund 2',
    bakgrund: { ...TOMT, slag: 'studio' }, filer: { ...RAD.filer, still: fil('scen-2.webp') },
  };
  const tredje: Valrad = { ...VAL, scene_id: 'scen-3', dealer_id: 'dealer-2', dealernamn: 'Dealer 2', bord: { ...RAD.bord, id: 'bord-2' } };
  const { dealers, bakgrunder, bord } = bolagsvalUr([VAL, andra, tredje], adress);
  const scen1 = { sceneId: 'scen-1', version: 3, form: FORM, forval: { bakgrund: 'bakgrund-1', bord: 'bord-1' } };
  const scen2 = { sceneId: 'scen-2', version: 1, form: FORM, forval: { bakgrund: 'bakgrund-2', bord: 'bord-1' } };
  const scen3 = { ...scen1, sceneId: 'scen-3', forval: { bakgrund: 'bakgrund-1', bord: 'bord-2' } };
  const forsta = {
    id: 'dealer-1', namn: 'Dealer 1', slag: 'docka', bild: '/scen.webp', rattighet: 'cleared', ...scen1,
    scener: ['scen-1', 'scen-2'], perScen: [scen1, scen2],
  };
  assert.deepEqual(dealers, [
    forsta,
    { ...forsta, id: 'dealer-2', namn: 'Dealer 2', ...scen3, scener: ['scen-3'], perScen: [scen3] },
  ]);
  assert.deepEqual(bakgrunder.map(({ id, namn, bild }) => [id, namn, bild]), [
    ['bakgrund-1', 'Bakgrund 1', '/rum-telefon.webp'],
    ['bakgrund-2', 'Bakgrund 2', null],
  ]);
  assert.deepEqual(bakgrunder[1]?.visning, { slag: 'studio' });
  assert.deepEqual(bord, [{ bild: '/scen.webp', bord: RAD.bord }, { bild: '/scen.webp', bord: { ...RAD.bord, id: 'bord-2' } }]);
  // I omvänd ordning är det den andra scenens förval som gäller.
  const omvand = bolagsvalUr([andra, VAL], adress).dealers[0];
  assert.deepEqual([omvand?.sceneId, omvand?.scener, omvand?.forval.bakgrund, omvand?.rattighet], ['scen-2', ['scen-2', 'scen-1'], 'bakgrund-2', 'unclear']);
  assert.deepEqual(omvand?.perScen, [scen2, scen1]);
});

test('en spärrad dealer är inget val, men dess bakgrund och bord är kvar', () => {
  const sparrad: Valrad = { ...VAL, rattighet: 'blocked' };
  const { dealers, bakgrunder, bord } = bolagsvalUr([sparrad], adress);
  assert.deepEqual([dealers.length, bakgrunder.length, bord.length], [0, 1, 1]);
  // Är bara den första scenen spärrad gäller nästa, och den spärrade scenen är inte med.
  const nasta = bolagsvalUr([sparrad, { ...VAL, scene_id: 'scen-2' }], adress).dealers;
  const scenerna = nasta.map(({ sceneId, scener, perScen }) => [sceneId, scener, perScen.map((en) => en.sceneId)]);
  assert.deepEqual(scenerna, [['scen-2', ['scen-2'], ['scen-2']]]);
});

test('bilden ur en scen som är spärrad, eller vars dealer inte är klar, visas aldrig, heller inte som bild på bordet', () => {
  const klar: Valrad = { ...VAL, scene_id: 'scen-2', dealer_id: 'dealer-2', filer: { ...RAD.filer, still: fil('scen-2.webp') } };
  const bilder = (rader: readonly Valrad[]) => {
    const { dealers, bord } = bolagsvalUr(rader, adress);
    return { dealers: dealers.map(({ bild }) => bild), bord: bord.map(({ bild }) => bild) };
  };
  for (const utanDealer of [{ ...VAL, rattighet: 'blocked' }, { ...VAL, dealer_klar: false }] satisfies Valrad[]) {
    assert.deepEqual(bilder([utanDealer]), { dealers: [], bord: [null] });
    for (const rader of [[utanDealer, klar], [klar, utanDealer]]) assert.deepEqual(bilder(rader), { dealers: ['/scen-2.webp'], bord: ['/scen-2.webp'] });
  }
});

test('saknar den första scenen stillbild tas bilden ur nästa, men allt annat ur den första', () => {
  const utan: Valrad = { ...VAL, filer: { ...RAD.filer, still: undefined } };
  const [andra, tredje] = [2, 3].map((nr): Valrad => ({
    ...VAL, scene_id: `scen-${nr}`, version: 1, bakgrund_id: 'bakgrund-2', filer: { ...RAD.filer, still: fil(`scen-${nr}.webp`) },
  })) as [Valrad, Valrad];
  const bara = bolagsvalUr([utan], adress);
  assert.deepEqual([bara.dealers[0]?.bild, bara.bord[0]?.bild], [null, null]);
  const { dealers, bord } = bolagsvalUr([utan, andra, tredje], adress);
  const [forsta] = bara.dealers;
  const [scen2, scen3] = ['scen-2', 'scen-3'].map((sceneId) => ({ sceneId, version: 1, form: FORM, forval: { bakgrund: 'bakgrund-2', bord: 'bord-1' } }));
  assert.deepEqual(dealers, [{ ...forsta, bild: '/scen-2.webp', scener: ['scen-1', 'scen-2', 'scen-3'], perScen: [...forsta!.perScen, scen2, scen3] }]);
  assert.deepEqual(bord, [{ bild: '/scen-2.webp', bord: RAD.bord }]);
});

test('en scen utan dealer är ett eget val med scenens namn', () => {
  const stillbild: Valrad = { ...VAL, slag: 'stillbild', dealer_id: null, dealer_version: null, dealernamn: null };
  const { dealers } = bolagsvalUr([stillbild, { ...stillbild, scene_id: 'scen-2', namn: 'Scen 2' }], adress);
  assert.deepEqual(dealers.map(({ id, namn, slag }) => [id, namn, slag]), [['scen-1', 'Scen 1', 'stillbild'], ['scen-2', 'Scen 2', 'stillbild']]);
});

test('en scen som inte går att visa ger inga val', () => {
  assert.deepEqual(bolagsvalUr([{ ...VAL, placement: {} }], adress), { dealers: [], bakgrunder: [], bord: [] });
});

test('en bakgrund utan telefonbild visas med den stora bilden', () => {
  const { bakgrunder } = bolagsvalUr([{ ...VAL, filer: { ...RAD.filer, background_mobile: undefined } }], adress);
  assert.equal(bakgrunder[0]?.bild, '/rum.webp');
});

test('underlaget bär scenen som spelaren får den, och de borttagna och privata delarna i en fast ordning', () => {
  const docka: Underlagsrad['docka'] = { godkand: true, rorelser: [{ handling: 'vila', mal: {}, lage: 'klar' }] };
  const uppgifter = [{ handling: 'ge-kort', mal: { kort: 3 } }];
  const rad: Underlagsrad = { ...RAD, rattighet: 'unclear', har_stol: true, vald_form: 'rund', borta: [], privata: [], docka, nyare: 4 };
  const underlag = {
    sceneId: 'scen-1', version: 3, slag: 'docka', rattighet: 'unclear', bordsform: FORM, valtBordsform: 'rund', raderade: [], privata: [], docka: { ...docka, uppgifter }, nyare: 4,
  };
  assert.deepEqual(underlagUr(rad, uppgifter), { ...underlag, scen: scenUr(RAD, adress) });
  const borta: Underlagsrad['borta'] = [
    'valt_bord', 'still', 'chair', 'discard', 'shoe', 'table', 'background_mobile', 'background', 'dealer_mobile', 'dealer_desktop',
  ];
  const alla = [
    'dockan', 'dockan för telefon', 'bakgrunden', 'telefonens bakgrund', 'bordet', 'skon', 'slasken', 'stolen', 'stillbilden', 'det valda bordet',
  ];
  assert.deepEqual(underlagUr({ ...rad, borta }, uppgifter), { ...underlag, raderade: alla, scen: scenUr(RAD, adress) });
  assert.deepEqual(underlagUr({ ...rad, privata: borta }, uppgifter), { ...underlag, privata: alla, scen: scenUr(RAD, adress) });
});

test('en trasig scen följer med i underlaget med sina brister', () => {
  const rad: Underlagsrad = { ...RAD, rattighet: 'cleared', har_stol: true, vald_form: null, borta: [], privata: [], docka: null, nyare: null };
  const brister = (andrat: Partial<Underlagsrad>) => provaBordsscen(underlagUr({ ...rad, ...andrat }, []).scen);
  assert.deepEqual(brister({}), []);
  assert.deepEqual(brister({ har_stol: false, stol: null }), []);
  assert.deepEqual(brister({ stol: null }), ['Stolen saknas eller har fel form.']);
  assert.deepEqual(brister({ sko: null }), ['Skon saknas eller har fel form.']);
  // En bild i det privata lagret når aldrig spelaren.
  assert.deepEqual(brister({ filer: { ...RAD.filer, background: { store: 'blob', path: 'rum.webp' } } }), [
    'Bakgrunden: bilden saknar en adress som går att använda.',
  ]);
});
