// Vad som ska filmas, räknat ur den riktiga listan. Ett fel säger aldrig vilken rad det gäller eller hur många de är, för loggen är publik.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippuppgift, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { filmuppgifter } from '../filmuppgifter.ts';
import { planeraTagningar } from '../tagningsplan.ts';

const TAKT = 24;
/** Ett klipp på raden, lika långt men i filmens egen takt, så antalet rutor är aldrig radens. */
const klippet = ({ handling, mal, fran, till, rutor }: Schemarad): Klippuppgift => ({
  slag: 'film', handling, mal, fran, till, rutor: Math.floor((rutor * TAKT) / LISTA.bilderPerSekund), bilderPerSekund: TAKT, bordsform: MATT.form, kamera: 'prov', rattighet: 'cleared',
});
type Svar = ReturnType<typeof filmuppgifter>;
const filmas = (svar: Svar, rad: Schemarad): boolean => svar.filmas.some((en) => en.rad === rad);
const TOMT = filmuppgifter([]);
const KORT = FORSTA_RADERNA.filter(({ mal }) => mal.plats === 1 && mal.kort !== undefined).sort((a, b) => a.mal.kort! - b.mal.kort!);

test('på en plats filmas det lägsta kortet och resten räknas fram, men dealerns egna kort filmas alla', () => {
  assert.ok(KORT.length > 2, 'Listan har för få kort på plats 1, så provet prövar inget.');
  assert.ok(filmas(TOMT, KORT[0]!), 'Det lägsta kortet filmas inte.');
  assert.ok(KORT.slice(1).every((rad) => TOMT.raknasFram.includes(rad) && !filmas(TOMT, rad)), 'Ett högre kort räknas inte fram.');
  assert.ok(TOMT.raknasFram.every(({ mal }) => mal.plats !== undefined && mal.kort !== undefined), 'Något annat än ett kort på en plats räknas fram.');
  const egna = FORSTA_RADERNA.filter(({ mal }) => mal.plats === undefined && mal.kort !== undefined);
  assert.ok(egna.length > 1 && egna.every((rad) => filmas(TOMT, rad)), 'Dealerns egna kort filmas inte alla.');
  // Landningen på platsen är en bild, handbytet på vägen dit ingen.
  assert.ok(TOMT.filmas.find(({ rad }) => rad === KORT[0])!.bilder === 1, 'En giv har inte precis en bild mitt i.');
});

test('det som är filmat försvinner, också när två klipp tillsammans gör raden', () => {
  // Är ett högre kort filmat räknas de andra ur det.
  const hogre = filmuppgifter([klippet(KORT[2]!)]);
  assert.ok(hogre.finns.includes(KORT[2]!) && !hogre.raknasFram.includes(KORT[2]!), 'Det filmade kortet finns inte.');
  assert.ok(KORT.every((rad) => !filmas(hogre, rad)) && hogre.raknasFram.includes(KORT[0]!), 'De andra korten räknas inte ur det filmade.');

  const [forsta] = KORT;
  const draget = FORSTA_RADERNA.find(({ handling }) => handling === 'dra-kort')!;
  const resten = STANDARD_1.find(({ handling, mal, fran, till }) =>
    handling === forsta!.handling && JSON.stringify(mal) === JSON.stringify(forsta!.mal) && fran.namn === draget.till.namn && till.namn === forsta!.till.namn);
  assert.ok(resten, 'Listan har ingen film från handbytet, så provet prövar inget.');
  for (const ett of [draget, resten]) assert.ok(filmas(filmuppgifter([klippet(ett)]), forsta!), 'Halva given räcker för att den ska vara filmad.');
  assert.ok(filmuppgifter([draget, resten].map(klippet)).finns.includes(forsta!), 'Två klipp gör inte given tillsammans.');
  assert.ok(TOMT.ingar.includes(draget) && !filmas(TOMT, draget), 'Draget filmas för sig fast det ligger i varje giv.');
  const listorna = [...TOMT.filmas.map(({ rad }) => rad), ...TOMT.raknasFram, ...TOMT.ingar];
  assert.ok(listorna.length === FORSTA_RADERNA.length && FORSTA_RADERNA.every((rad) => listorna.includes(rad)), 'En rad står inte i precis en lista.');

  const allt = filmuppgifter(FORSTA_RADERNA.map(klippet));
  assert.ok(allt.filmas.length === 0 && allt.raknasFram.length === 0 && allt.ingar.length === 0 && allt.finns.length === FORSTA_RADERNA.length, 'Något filmas fast allt finns.');
});

test('ett klipp som inte får ligga på kortet räknas inte som filmat', () => {
  const [forsta] = KORT;
  const ratt = klippet(forsta!);
  assert.ok(filmuppgifter([ratt]).finns.includes(forsta!), 'Det rätta klippet räknas inte, så provet prövar inget.');
  const fel: readonly Partial<Klippuppgift>[] = [
    { fran: { ...ratt.fran, version: '0'.repeat(16) } }, { till: { ...ratt.till, version: '0'.repeat(16) } }, { till: { ...ratt.till, namn: 'annat' } },
    { mal: { ...ratt.mal, hand: 2 } }, { handling: 'annat' }, { slag: 'rorelse' }, { rattighet: 'blocked' },
    // Det som servern nekar när ett klippval sparas: ett annat bord, och en ruta för långt för bordets väntan.
    { bordsform: 'annan' }, { rutor: Math.floor((BORDETS_TIDER.kortMs * TAKT) / 1000) + 1 },
  ];
  assert.ok(filmuppgifter([{ ...ratt, rutor: Math.floor((BORDETS_TIDER.kortMs * TAKT) / 1000) }]).finns.includes(forsta!), 'Ett klipp på exakt gränsen räknas inte.');
  for (const [i, andring] of fel.entries()) {
    const svar = filmuppgifter([{ ...ratt, ...andring }]);
    assert.ok(svar.finns.length === 0 && filmas(svar, forsta!), `Klipp ${i + 1} räknas fast det inte passar.`);
  }
});

test('hela listan går att planera, också när bara en sak på filten är kvar', () => {
  const regler = {
    bilderPerSekund: LISTA.bilderPerSekund, filmtakt: 24, minstSekunder: 3, hogstSekunder: 28, hogstBilder: 8, stilla: TOMT.stilla, forsok: 2000,
  };
  assert.ok(new Set(TOMT.filmas.map(({ id }) => id)).size === TOMT.filmas.length, 'Två uppgifter har samma id.');
  const { tagningar, onadda } = planeraTagningar(TOMT.filmas, regler, TOMT.vagar);
  assert.ok(onadda.length === 0 && tagningar.length > 0, 'En uppgift går inte att nå.');
  assert.ok(tagningar.length < TOMT.filmas.length / 2, 'Nästan varje uppgift blev en egen tagning.');

  const kvar = FORSTA_RADERNA.find(({ handling, mal }) => handling === 'samla-in' && mal.plats !== undefined)!;
  const sist = filmuppgifter(FORSTA_RADERNA.filter((rad) => rad !== kvar).map(klippet));
  assert.ok(sist.filmas.length === 1 && sist.filmas[0]!.rad === kvar, 'Fel sak är kvar.');
  const plan = planeraTagningar(sist.filmas, regler, sist.vagar);
  assert.ok(plan.onadda.length === 0 && plan.tagningar.length === 1, 'Det sista går inte att nå när vägarna dit redan är filmade.');
});
