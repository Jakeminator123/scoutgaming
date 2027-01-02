// Räkningen bakom tagningsplanen, utan databas. Vem som får se den och vad som läses provas mot en riktig databas i
// prov/klick/startat/studion/tagningsplanen.test.ts, och sökningen och priset i innehall/filmklipp.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { FORSTA_RADERNA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippkort, Klippuppgift, Kortrad, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { FILMPRIS } from '../filmpris.ts';
import { type Filmplan, planenFor, REGLER, type Underlag } from '../tagningsplanen.ts';
import { tagningsplan } from '../texter/tagningsplan.ts';

const NY: Underlag = { dealrar: [null], vald: null, filmer: [], kort: [] };
const som = ({ handling, mal, fran, till, rutor }: Schemarad): Klippuppgift => ({
  slag: 'film', handling, mal, fran, till, rutor, bilderPerSekund: REGLER.bilderPerSekund, bordsform: 'halvcirkel', kamera: 'kamera-1', rattighet: 'unclear',
});
const planen = (...argument: Parameters<typeof planenFor>): Filmplan => planenFor(...argument).plan!;
const leden = ({ tagningar }: Filmplan) => tagningar.flatMap(({ led }) => led);

test('summan är radernas, och varje uppgift har en egen plats', () => {
  const plan = planen(NY);
  assert.ok(plan.antal > 1);
  assert.deepEqual(plan.tagningar.map(({ nr }) => nr), Array.from({ length: plan.antal }, (_, i) => i + 1));
  const [belopp, krediter, sekunder] = plan.tagningar.reduce(
    ([a, b, c], tagning) => [a + tagning.pris!.minsta, b + tagning.pris!.krediter, c + tagning.sekunder], [0, 0, 0],
  );
  assert.deepEqual([plan.summa, plan.sekunder], [{ minsta: belopp, valuta: 'USD', krediter }, sekunder]);
  // Avrundat uppåt per tagning, så summan är aldrig under hela längden gånger priset.
  assert.ok(belopp >= (sekunder * FILMPRIS.krediterPerTioSekunder) / 10 && belopp < (sekunder * FILMPRIS.krediterPerTioSekunder) / 10 + plan.antal);
  assert.deepEqual([plan.lage, plan.onadda, plan.prisLast], ['filmas', [], FILMPRIS.last]);
  const egna = leden(plan).filter(({ vag }) => !vag).map(({ id }) => id);
  assert.equal(new Set(egna).size, egna.length);
  assert.ok(plan.raknasFram.length > 0 && plan.raknasFram.every(({ id, handling }) => handling === 'ge-kort' && !egna.includes(id)));
});

test('utan pris är varje belopp okänt, aldrig noll', () => {
  const plan = planen(NY, null);
  assert.ok(plan.antal > 0 && plan.sekunder > 0);
  assert.ok(plan.tagningar.every(({ pris }) => pris === null));
  assert.deepEqual([plan.summa, plan.prisLast], [null, null]);
});

test('en uppgift som inte går att planera står för sig och gör summan okänd', () => {
  // Ingen annan rad når ankaret, och där får ingen tagning börja.
  const ensamt = { namn: 'PROV', version: 'prov' };
  const plan = planen(NY, FILMPRIS, FORSTA_RADERNA.map((rad) => (rad.handling === 'vand-kort' ? { ...rad, fran: ensamt, till: ensamt } : rad)));
  assert.deepEqual(plan.onadda.map(({ handling }) => handling), ['vand-kort']);
  assert.ok(plan.antal > 0);
  assert.ok(plan.tagningar.every(({ pris }) => pris !== null), 'tagningarna som går att planera har sitt pris');
  assert.equal(plan.summa, null);
  const inlagda = new Set(leden(plan).map(({ id }) => id));
  assert.ok(plan.onadda.every(({ id }) => !inlagda.has(id)));
});

test('utan något kvar att filma är planen tom, aldrig ett pris på noll, och klar först när korten också är framräknade', () => {
  const tom = { tagningar: [], ingar: [], onadda: [], antal: 0, sekunder: 0, summa: null, prisLast: FILMPRIS.last };
  assert.deepEqual(planen({ ...NY, filmer: STANDARD_1.map(som) }), { ...tom, lage: 'klart', raknasFram: [] });

  // Efter tagningarna har dealern det som filmades, men inte korten som räknas ur det.
  const ny = planen(NY);
  const filmade = new Set(leden(ny).filter(({ vag }) => !vag).map(({ id }) => id));
  const efter = planen({ ...NY, filmer: FORSTA_RADERNA.filter((rad) => filmade.has(vagen(rad))).map(som) });
  assert.ok(efter.raknasFram.length > 0);
  assert.ok(isDeepStrictEqual(efter, { ...tom, lage: 'raknas', raknasFram: ny.raknasFram }), 'Något annat än korten som räknas fram är kvar.');
  // Bara den som är klar får höra att alla klipp finns.
  const { raknas, klart } = tagningsplan.ingetKvar;
  assert.deepEqual([raknas, klart].map(({ rad }) => rad.includes('alla klipp')), [false, true]);
});

const kortet = ({ handling, mal, fran, till }: Schemarad): Klippkort => ({ handling, mal, fran: fran.namn, till: till.namn });
const direktiv = (kort: Klippkort, falt: Partial<Kortrad>): Kortrad => ({ kort, beskrivning: null, stamning: null, lugn: false, revision: 1, ...falt });

test('varje direktiv på ett kort i en vanlig runda syns på precis ett ställe', () => {
  const plan = planen({ ...NY, kort: FORSTA_RADERNA.map((rad) => direktiv(kortet(rad), { beskrivning: vagen(rad) })) });
  // Ett led som bara är väg visar inget direktiv på sidan.
  const syns = [...leden(plan).filter(({ vag }) => !vag), ...plan.ingar, ...plan.raknasFram, ...plan.onadda].map((rad) => rad.direktiv?.beskrivning);
  assert.ok(plan.ingar.length > 0, 'inget ligger inne i en annan rörelse, så provet prövar inte det');
  assert.ok(isDeepStrictEqual(syns.toSorted(), FORSTA_RADERNA.map(vagen).toSorted()), 'Ett direktiv saknas eller syns på två ställen.');
});

test('direktivet följer kortets väg, och ett tömt kort har inget', () => {
  // En handling kan ha flera vägar, så raden hittas på sin väg och aldrig på handlingen.
  const rad = (handling: string): Schemarad => FORSTA_RADERNA.find((en) => en.handling === handling)!;
  const [lugnt, fullt, tomt, annan] = [rad('vila'), rad('vand-kort'), rad('till-skon'), rad('samla-in')];
  const kort = [
    direktiv(kortet(lugnt), { lugn: true }),
    direktiv(kortet(fullt), { beskrivning: 'Vänder kortet', stamning: 'spänd' }),
    direktiv(kortet(tomt), {}),
    direktiv({ ...kortet(annan), till: 'annat' }, { beskrivning: 'Fel väg' }),
  ];
  const plan = leden(planen({ ...NY, kort }));
  const har = (en: Schemarad) => plan.find(({ id }) => id === vagen(en))?.direktiv;
  assert.deepEqual([har(lugnt), har(fullt), har(tomt), har(annan)], [
    { beskrivning: null, stamning: null, lugn: true }, { beskrivning: 'Vänder kortet', stamning: 'spänd', lugn: false }, null, null,
  ]);
});

test('två rader i samma tagning heter aldrig lika', () => {
  for (const { nr, led } of planen(NY).tagningar) {
    const orden = led.map(tagningsplan.vad);
    assert.equal(new Set(orden).size, orden.length, `tagning ${nr}: ${orden.join(' · ')}`);
  }
});

/** En påhittad rad, så att provet inte hänger på vilka vägar listan har. */
function pahittad(handling: string, fran: string, till: string, mal: Schemarad['mal'] = {}): Schemarad {
  const [borjan, slut] = [{ namn: fran, version: 'prov' }, { namn: till, version: 'prov' }];
  return {
    handling, mal, niva: 1, kravs: true, fran: borjan, till: slut, rutor: 60, val: 'forval', hurOfta: null, slutord: null, beskrivning: null,
    stamning: null, styrs: false, kedja: [{ avtryck: vagen({ handling, mal, fran: borjan, till: slut }), start: 0, rutor: 60, fran: borjan, till: slut }],
  };
}

test('gör två rader samma sak på var sin väg står vägen i namnet, i vilken tagning de än hamnar, och annars aldrig', () => {
  const vilor = [pahittad('vila', 'A1', 'A1'), pahittad('vila', 'A1.2', 'A1.2'), pahittad('vila', 'A1', 'A1.2'), pahittad('vila', 'A1.2', 'A1')];
  const insamling = [pahittad('samla-in', 'A1', 'S1'), pahittad('samla-in', 'S1', 'A1')];
  const resten = [pahittad('vand-kort', 'A1', 'A1'), ...insamling, pahittad('samla-in', 'S1', 'S1', { plats: 1 })];
  /** Varje rad i planen, var den än står, på sin väg. */
  const raderna = (rader: readonly Schemarad[]) => {
    const plan = planen(NY, FILMPRIS, rader);
    const alla = new Map([...leden(plan), ...plan.ingar, ...plan.raknasFram, ...plan.onadda].map((rad) => [rad.id, rad]));
    assert.deepEqual([...alla.keys()].toSorted(), rader.map(vagen).toSorted());
    const medVag = [...alla.values()].filter(({ mellan }) => mellan !== null).map(({ id }) => id);
    return { namnet: (rad: Schemarad): string => tagningsplan.vad(alla.get(vagen(rad))!), medVag };
  };

  const { namnet, medVag } = raderna([...vilor, ...resten]);
  const namn = [...vilor, ...resten].map(namnet);
  assert.equal(new Set(namn).size, namn.length, namn.join(' · '));
  assert.deepEqual(medVag.toSorted(), vilor.map(vagen).toSorted());
  assert.deepEqual(vilor.map(namnet), [
    'Vilar (Från vilan och tillbaka)', 'Vilar (Från den avslappnade vilan och tillbaka)',
    'Vilar och byter ställning (Från vilan till den avslappnade vilan)', 'Vilar och byter ställning (Från den avslappnade vilan till vilan)',
  ]);
  // Början och slutet av en rörelse skiljs av sin del, och en rad utan tvilling heter som förut.
  assert.deepEqual(insamling.map(namnet), ['Samlar in korten, början', 'Samlar in korten, slutet']);
  const ensam = raderna([vilor[0]!, ...resten]);
  assert.deepEqual([ensam.medVag, ensam.namnet(vilor[0]!)], [[], 'Vilar']);
});
