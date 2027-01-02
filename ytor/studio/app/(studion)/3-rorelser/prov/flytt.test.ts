// Flytten av ett klipp: vilka kort som lyser, beskedet för de andra, och vad ett släpp skickar. Klippen är listans egna rader och
// påhittade kopior av dem, och inget prov nämner ett antal eller en film ur rörelsepaketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Besked, Kartklipp, Klippkort, Klippref, Schemarad, Valrad } from '@scout/innehall-rorelsescheman/format';
import { passar } from '@scout/innehall-rorelsescheman/kontroll';
import { kortkravet } from '@scout/innehall-rorelsescheman/lagring';
import { klippnyckeln } from '../../../../delar/klippforsok.ts';
import { kartan as ord } from '../../../../texter/kartan.ts';
import { klippval } from '../../../../texter/klippval.ts';
import { beskeden, flyttbegaran, type Klippflytt, type Lyft, skapaDrag, type Slappt } from '../flytt.ts';
import { kortnyckel, type Ruta } from '../karta.ts';
import { flyttmal, kartanFor, somKarta } from '../underlag.ts';

const DOCKAN = { id: '00000000-0000-4000-8000-000000000001', namn: 'Docka', slag: 'docka' } as const;
const FILMDEALERN = { id: '00000000-0000-4000-8000-000000000002', namn: 'Provdealer 1', slag: 'film' } as const;
let antal = 0;
const nyttId = (): string => `00000000-0000-4000-8000-${String(++antal).padStart(12, '0')}`;
/** Bordets form som servern kräver den. Läst ur kravet, så att provet inte bär ett eget tal. */
const FORMEN = kortkravet({ handling: 'vila', mal: {}, fran: 'A1', till: 'A1' }, { slag: 'rorelse', id: nyttId(), version: 1 }, []).bordsform;

/** Raden ur listan som ett klipp i databasen, godkänt och förval. */
function inlagt({ handling, mal, fran, till, rutor }: Schemarad, falt: Partial<Kartklipp> = {}, uppgift: Partial<Kartklipp['uppgift']> = {}): Kartklipp {
  const klipp: Klippref = { slag: 'rorelse', id: nyttId(), version: 1 };
  return {
    klipp, kort: { handling, mal, fran: fran.namn, till: till.namn }, granskning: 'godkand', val: 'forval', listans: 'forval', viker: false, rad: null, foljerMed: true,
    garAttValja: true,
    uppgift: { slag: 'rorelse', handling, mal, fran, till, rutor, bilderPerSekund: LISTA.bilderPerSekund, bordsform: FORMEN, kamera: null, rattighet: 'cleared', ...uppgift }, ...falt,
  };
}
/** Ett filmklipp som visar samma sak som raden. */
const film = (rad: Schemarad, falt: Partial<Kartklipp> = {}, uppgift: Partial<Kartklipp['uppgift']> = {}): Kartklipp =>
  inlagt(rad, { klipp: { slag: 'film', id: nyttId() }, listans: null, foljerMed: false, ...falt }, { slag: 'film', kamera: 'framifran', ...uppgift });
const sparad = ({ klipp, kort }: Kartklipp, falt: Partial<Valrad> = {}): Valrad => ({
  klipp, kort, avtryck: 'ab'.repeat(32), val: 'forval', hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null, vilande: false, lage: 'kvar', revision: 1, ...falt,
});

const INLAGDA = FORSTA_RADERNA.map((rad) => inlagt(rad));
/** Kort 1 till plats 2: klippet som ägaren drar i klickprovet. */
const GIVEN = INLAGDA.find(({ kort }) => kort!.handling === 'ge-kort' && kort!.mal.plats === 2 && kort!.mal.kort === 1)!;
const GIVENS_RUTA = 'ge-kort.p2.h1.k1';
const HEM = 'hand-hem.p2.h1.k1';

function raknat(dealer: typeof DOCKAN | typeof FILMDEALERN, klippen: readonly Kartklipp[], val: readonly Valrad[] = []) {
  const karta = somKarta(dealer, klippen, { kort: [], val });
  const { rutor } = kartanFor(karta);
  const flyttar = flyttmal(karta, rutor);
  const flytt = (klipp: Kartklipp): Klippflytt => flyttar.find((en) => en.klipp === klippnyckeln(klipp))!;
  return { karta, rutor, flyttar, flytt, rutan: (id: string): Ruta => rutor.find((ruta) => ruta.id === id)! };
}

test('en dockas rörelse lyser bara kort med samma plats och samma kort och en annan handling, och aldrig kortet den ligger på', () => {
  const { rutor, flytt } = raknat(DOCKAN, INLAGDA);
  const given = flytt(GIVEN);
  assert.equal(given.ligger, GIVENS_RUTA);
  // Klickprovet räknar med just det här: en enda annan ruta, vägen hem för samma kort.
  assert.deepEqual(given.passar, [HEM]);
  assert.deepEqual([given.fran, given.till], [GIVEN.uppgift.fran.namn, GIVEN.uppgift.till.namn]);
  for (const { id, handling, mal } of rutor) {
    const lyser = given.passar.includes(id);
    assert.equal(beskeden(given, id).length === 0, lyser || id === given.ligger, id);
    if (lyser) assert.deepEqual([handling !== 'ge-kort', mal], [true, GIVEN.kort!.mal], id);
  }
  assert.deepEqual(beskeden(given, 'ge-kort.p3.h1.k1'), ['fel_mal']);
  // Rörelserna utan mål får varandras handling. Varje kort som lyser är ett som regeln tar emot med klippets egna ankare.
  const utanMal = INLAGDA.filter(({ kort }) => Object.keys(kort!.mal).length === 0).map(flytt);
  assert.ok(utanMal.some(({ passar: lyser }) => lyser.length > 1));
  for (const { passar: lyser, ligger } of utanMal) assert.ok(!lyser.includes(ligger!) && lyser.every((id) => Object.keys(rutor.find((ruta) => ruta.id === id)!.mal).length === 0));
});

test('ett filmklipp lyser inget annat kort: en annan handling visar något annat, och ett annat mål är en annan plats', () => {
  const rad = FORSTA_RADERNA.find(({ handling, mal }) => handling === 'ge-kort' && mal.plats === 2 && mal.kort === 1)!;
  const hem = STANDARD_1.find(({ handling, mal }) => handling === 'hand-hem' && mal.plats === 2 && mal.kort === 1)!;
  const [klippet, hemma] = [film(rad), film(hem)];
  const { flytt } = raknat(FILMDEALERN, [klippet, hemma]);
  const filmens = flytt(klippet);
  assert.deepEqual([filmens.ligger, filmens.passar], [GIVENS_RUTA, []]);
  assert.deepEqual(beskeden(filmens, HEM), ['fel_handling']);
  assert.deepEqual(beskeden(filmens, GIVENS_RUTA), []);
  assert.equal(ord.flytta.ingetPassar.film.includes('kortet det är gjort för'), true);
});

test('varje besked har ett fall, och en mening', () => {
  const given = FORSTA_RADERNA.find(({ handling, mal }) => handling === 'ge-kort' && mal.plats === 2 && mal.kort === 1)!;
  const hem = STANDARD_1.find(({ handling, mal }) => handling === 'hand-hem' && mal.plats === 2 && mal.kort === 1)!;
  const hemkort: Klippkort = { handling: hem.handling, mal: hem.mal, fran: hem.fran.namn, till: hem.till.namn };
  const beskedet = (klippen: readonly Kartklipp[], klipp: Kartklipp, ruta: string, val: readonly Valrad[] = []): readonly Besked[] =>
    beskeden(raknat(klippen.some(({ klipp: { slag } }) => slag === 'film') ? FILMDEALERN : DOCKAN, klippen, val).flytt(klipp), ruta);

  const fall: Record<Besked, () => readonly Besked[]> = {
    // En filmdealer har bara rutorna där hon har klipp, så ett annat ligger på vägen hem.
    fel_handling: () => {
      const klipp = film(given);
      return beskedet([klipp, film(hem)], klipp, HEM);
    },
    fel_mal: () => beskedet(INLAGDA, GIVEN, 'ge-kort.p3.h1.k1'),
    // Ankarna finns inte i listan, och dealern har inget sparat på kortet: servern har inget sådant kort.
    fel_ankare: () => {
      const okant = { namn: 'X9', version: 'v1' };
      const klipp = inlagt(given, { listans: null }, { fran: okant, till: okant });
      return beskedet([klipp], klipp, HEM);
    },
    // En kopia av listans väg hem, med en annan version av ankaret, som ligger på kortet för given.
    fel_ankarversion: () => {
      const klipp = inlagt(hem, { listans: null, kort: { ...hemkort, handling: 'ge-kort' } }, { fran: { ...hem.fran, version: 'en-annan' } });
      return beskedet([klipp], klipp, HEM);
    },
    // Bordet väntar bara på given, så klippet ligger på vägen hem och prövas mot kortet för given.
    for_langt: () => {
      const klipp = inlagt(given, { listans: null, kort: { ...GIVEN.kort!, handling: 'hand-hem' } }, { rutor: 100_000 });
      return beskedet([klipp], klipp, GIVENS_RUTA);
    },
    fel_bordsform: () => {
      const klipp = inlagt(given, {}, { bordsform: 'ett-annat-bord' });
      return beskedet([klipp], klipp, HEM);
    },
    // Kortets förval är filmat från ett annat håll. Kravet kommer ur det klippet.
    fel_kamera: () => {
      const forval = film(hem, { kort: { ...hemkort, fran: given.fran.namn, till: given.till.namn } });
      const klipp = film(given, {}, { kamera: 'fran-sidan' });
      return beskedet([{ ...forval, rad: sparad(forval) }, klipp], klipp, HEM, [sparad(forval)]);
    },
    sparrad: () => {
      const klipp = inlagt(given, {}, { rattighet: 'blocked' });
      return beskedet([klipp], klipp, HEM);
    },
  };
  for (const [besked, rakna] of Object.entries(fall) as [Besked, () => readonly Besked[]][]) {
    const svar = rakna();
    assert.ok(svar.includes(besked), `${besked}: ${svar.join()}`);
    const skal = klippval.skalen([besked]);
    assert.ok(skal.length > 0, besked);
    assert.equal(klippval.hande({ slag: 'passar_inte', besked: [besked], pa: 'Hem från kort 1 på plats 2' }), `Klippet passar inte på Hem från kort 1 på plats 2, för ${skal}. Inget är ändrat.`);
  }
});

test('ett klipp som ingen har granskat, eller som servern nekar överallt, lyser inget, och utan dealer finns inget att flytta', () => {
  const nytt = inlagt(FORSTA_RADERNA[0]!, { granskning: 'ny', val: 'bortvald', listans: null });
  const nekat = inlagt(FORSTA_RADERNA[1]!, { garAttValja: false });
  const utanKort = inlagt(FORSTA_RADERNA[2]!, { kort: null });
  const { flyttar } = raknat(DOCKAN, [...INLAGDA, nytt, nekat, utanKort]);
  assert.deepEqual(flyttar.map(({ klipp }) => klipp), INLAGDA.map(klippnyckeln));
  assert.deepEqual(flyttmal(null, kartanFor(null).rutor), []);
});

test('svaret till webbläsaren bär bara rutor, ankarnas namn och besked, och är litet också för hela listan', () => {
  const alla = STANDARD_1.map((rad) => inlagt(rad));
  const { rutor, flyttar, karta } = raknat(DOCKAN, alla);
  const skickat = JSON.stringify(flyttar);
  const versioner = [...new Set(STANDARD_1.flatMap(({ fran, till }) => [fran.version, till.version]))];
  // Felet säger bara hur många, aldrig vad.
  assert.equal(versioner.filter((version) => skickat.includes(`"${version}"`)).length, 0);
  assert.equal(LISTA.rader.filter(({ avtryck }) => skickat.includes(avtryck)).length, 0);
  assert.deepEqual([...new Set(flyttar.flatMap(Object.keys))].sort(), ['annars', 'fran', 'hinder', 'klipp', 'ligger', 'passar', 'till']);
  assert.ok(skickat.length < 400 * flyttar.length, 'svaret växer med varje ruta');

  // Genvägen i flyttmal mot regeln själv, för varje klipp och varje ruta: bara ett kort som regeln tar emot lyser, och ett annat mål
  // nekas alltid. Den dag regeln släpper igenom ett annat mål faller det här.
  const perKort = Map.groupBy(karta.klippen, ({ kort }) => kortnyckel(kort!));
  let lyser = 0;
  for (const [nr, { klipp, uppgift }] of alla.entries()) {
    const flytt = flyttar[nr]!;
    assert.equal(flytt.klipp, klippnyckeln({ klipp }));
    for (const { id, handling, mal } of rutor) {
      if (id === flytt.ligger) continue;
      const malkort: Klippkort = { handling, mal, fran: uppgift.fran.namn, till: uppgift.till.namn };
      const fel = passar(uppgift, kortkravet(malkort, klipp, perKort.get(kortnyckel(malkort)) ?? []));
      const sagt = beskeden(flytt, id);
      if (fel.includes('fel_mal')) assert.deepEqual(sagt, ['fel_mal'], id);
      else if (fel.length > 0) assert.deepEqual(sagt, fel, id);
      // Ett kort som servern inte har säger sig som ett annat ställe.
      else assert.ok(sagt.length === 0 || sagt.join() === 'fel_ankare', id);
      lyser += sagt.length === 0 ? 1 : 0;
    }
  }
  assert.ok(lyser > 0, 'provet har inget kort som lyser');
});

test('draget och listan ger samma begäran: rutans handling och mål, klippets egna ankare, och variant där kortet redan har ett förval', () => {
  const { flytt, rutan, karta } = raknat(DOCKAN, INLAGDA);
  const [given, rad] = [flytt(GIVEN), karta.rader.find((en) => klippnyckeln(en) === klippnyckeln(GIVEN))!];
  const hem = rutan(HEM);
  const kort = { handling: 'hand-hem', mal: GIVEN.kort!.mal, fran: given.fran, till: given.till };
  // Kortet med klippets ankare finns inte på rutan än, så där finns inget förval att vika för.
  assert.deepEqual(flyttbegaran(hem, rad, given), { kort, val: 'forval', visatForval: null });

  // Ligger ett annat förval redan på just det kortet blir klippet variant, och förvalet som skärmen visar följer med.
  const annat = inlagt(FORSTA_RADERNA[0]!, { listans: null, kort, rad: null });
  const med = raknat(DOCKAN, [...INLAGDA, { ...annat, rad: sparad(annat, { revision: 7 }) }]);
  const fylld = med.rutan(HEM);
  assert.ok(fylld.vagar.some(({ id }) => id === kortnyckel(kort)));
  assert.deepEqual(flyttbegaran(fylld, rad, med.flytt(GIVEN)), { kort, val: 'variant', visatForval: { klipp: annat.klipp, revision: 7 } });
  // Klippet självt räknas inte som kortets förval.
  const sjalv = { ...fylld, vagar: fylld.vagar.map((vag) => ({ ...vag, klipp: vag.klipp.map((ett) => ({ ...ett, rad: ett.rad && { ...ett.rad, klipp: rad.klipp } })) })) };
  assert.equal(flyttbegaran(sjalv, rad, given).val, 'forval');
  assert.ok(ord.flytta.blirVariant.includes('variant') && ord.flytta.blirForval.includes('förval'));
});

test('ett drag skickar högst en gång: Escape, ett släpp utanför, på det egna kortet och ett andra släpp ger inget', () => {
  const flytten: Klippflytt = { klipp: 'rorelse a 1', fran: 'A2.3', till: 'A2.3', ligger: 'egen', passar: ['lyser'], hinder: { langt: ['for_langt', 'sparrad'] }, annars: ['fel_mal'] };
  const lagen: (Lyft | null)[] = [];
  const skickat: Slappt[] = [];
  const drag = skapaDrag((lyft) => lagen.push(lyft));
  const slapp = (ruta: string | null): Slappt | null => {
    const svar = drag.slapp(ruta);
    if (svar?.slag === 'flytta') skickat.push(svar);
    return svar;
  };

  // Ett klipp som inte går att flytta lyfts inte, och utan lyft ger ett släpp inget.
  assert.deepEqual([drag.lyft(null), slapp('lyser'), lagen], [false, null, []]);

  // Escape: inget skickas, och släppet som webbläsaren ändå ger efteråt är tomt.
  assert.equal(drag.lyft(flytten), true);
  drag.over('lyser');
  assert.deepEqual(drag.lage(), { klipp: flytten.klipp, over: 'lyser' });
  drag.avbryt();
  assert.deepEqual([drag.lage(), slapp('lyser')], [null, null]);

  // Utanför kartan, och på kortet där klippet redan ligger.
  for (const ruta of [null, 'egen']) {
    assert.equal(drag.lyft(flytten), true);
    assert.deepEqual([slapp(ruta), drag.lage()], [null, null]);
  }
  assert.deepEqual(skickat, []);

  // Ett kort som inte passar: klippet ligger kvar, och beskedet säger varför. Ett med eget besked har sitt.
  for (const [ruta, besked] of [['annat', ['fel_mal']], ['langt', ['for_langt', 'sparrad']]] as const) {
    drag.lyft(flytten);
    assert.deepEqual(slapp(ruta), { slag: 'nekad', klipp: flytten.klipp, ruta, besked });
  }
  assert.deepEqual(skickat, []);

  // Två släpp efter ett lyft ger en flytt. Medan ett klipp är lyft går inget annat att lyfta.
  assert.equal(drag.lyft(flytten), true);
  assert.equal(drag.lyft(flytten), false);
  assert.deepEqual([slapp('lyser'), slapp('lyser'), slapp('lyser')], [{ slag: 'flytta', klipp: flytten.klipp, ruta: 'lyser' }, null, null]);
  assert.equal(skickat.length, 1);
  // Varje ändring ritas om: lyft, över, släppt.
  assert.equal(lagen.at(-1), null);
  assert.ok(lagen.some((lyft) => lyft?.over === 'lyser'));
});
