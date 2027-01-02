// Dockan på den öppna scenen, med påhittad scen och hämtning. Att det senaste trycket gäller, och att en rörelse hänger, prövas i
// 3-rorelser/prov/dockscen.test.ts: det är samma kod.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bakningUr, packaBakning } from '@scout/innehall-rigg/bakfil';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Kartklipp, Klippval } from '@scout/innehall-rorelsescheman/format';
import { rorelseId } from '@scout/innehall-rorelsescheman/rorelse-id';
import type { Bordsbild, Docka, Dockled, Uppspelare } from '@scout/visning-scen3d';
import type { Spellage } from '../../3-rorelser/dockscen.ts';
import type { Vald } from '../../3-rorelser/grannar.ts';
import { filnamn, VILANS_FIL } from '../../3-rorelser/leden.ts';
import { kartanFor, kartunderlag, somKarta } from '../../3-rorelser/underlag.ts';
import { lasRorelse, skapaDockan } from '../dockan.ts';
import { kortrutor, trycket } from '../kortval.ts';

const { rutor } = kartunderlag();
const giv = (plats: number): Vald => {
  const ruta = rutor.find(({ id }) => id === `ge-kort.p${plats}.h1.k1`)!;
  return { ruta, vag: ruta.vagar[0]! };
};
const [TREAN, FYRAN] = [giv(3), giv(4)];

/** En liten bakad fil med ankarna ur filens namn. */
function bakad(fil: string): Promise<Uint8Array> {
  const [fran = '', till = ''] = fil.slice(fil.lastIndexOf('.A') + 1).split('-');
  const ankare = (namn: string) => ({ namn, version: '1' });
  const stallning = { leder: { hand: { lage: [0, 0.1, 0] } }, kort: null, former: {} };
  return packaBakning(bakningUr({
    nyckel: 'prov', handling: 'prov', plats: null, hand: null, kort: null, riktning: null, fran: ankare(fran), till: ankare(till),
    bilderPerSekund: 30, landning: null, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  }, [stallning, stallning]));
}

/** `saknas` är filerna som ger 404. Dockan blir klar när `framme` är det. */
function rigga({ saknas = [], framme = Promise.resolve(), egen }: { saknas?: string[]; framme?: Promise<void>; egen?: Docka } = {}) {
  const hamtat: string[] = [];
  const lagen: Spellage[] = [];
  const spelat: (readonly Dockled[])[] = [];
  /** Det som har hänt med scenen, i ordning. */
  const hant: string[] = [];
  const dockan = { spela: (led) => void spelat.push(led), stang: () => void hant.push('dockan bort') } as Partial<Docka> as Docka;
  const uppspelare = {
    async docka({ fil }) {
      hant.push(`dockan ur ${fil}`);
      await framme;
      return dockan;
    },
    lagg: ({ kort }: Bordsbild) => void hant.push(`${kort.length} kort`),
    bytTillbehor: () => void hant.push('tillbehör'),
    stang: () => void hant.push('scenen stängd'),
  } as Partial<Uppspelare> as Uppspelare;
  const docka = skapaDockan(uppspelare, '/filer/docka/', (lage) => void lagen.push(lage), {
    egen,
    async hamta(adress) {
      const fil = String(adress).slice('/filer/docka/'.length);
      hamtat.push(fil);
      return saknas.includes(fil) ? new Response(null, { status: 404 }) : new Response((await bakad(fil)) as Uint8Array<ArrayBuffer>);
    },
  });
  return { docka, hamtat, lagen, spelat, hant };
}
const nasta = () => new Promise(setImmediate);

test('inget hämtas före det första trycket, och dockan ställs fram en gång på scenen som redan visas', async () => {
  const r = rigga();
  await nasta();
  assert.deepEqual([r.hamtat, r.lagen, r.hant], [[], [], []]);
  await r.docka.spela([TREAN]);
  await r.docka.spela([FYRAN]);
  assert.deepEqual(r.hamtat.toSorted(), [VILANS_FIL, filnamn(TREAN), filnamn(FYRAN)].toSorted());
  assert.deepEqual(r.hant, ['dockan ur /filer/docka/docka.glb']);
  assert.deepEqual(r.spelat.map((led) => led.map(({ lagger }) => lagger?.id)), [['P3H1C1'], ['P4H1C1']]);
});

/** Listans förval för handlingen, som inlagt hos dockan. `till` är handlingen som det är flyttat till. */
function inlagt(handling: 'titta' | 'vand-kort', val: Klippval, till: string = handling): Kartklipp {
  const raden = STANDARD_1.find((rad) => rad.handling === handling && rad.val === 'forval')!;
  const { mal, fran, till: slut, rutor: antal } = raden;
  return {
    klipp: { slag: 'rorelse', id: rorelseId(raden), version: 1 }, kort: { handling: till, mal, fran: fran.namn, till: slut.namn }, granskning: 'godkand', val,
    listans: 'forval', viker: false, rad: null, foljerMed: true, garAttValja: true,
    uppgift: { slag: 'rorelse', handling, mal, fran, till: slut, rutor: antal, bilderPerSekund: 30, bordsform: 'provform', kamera: null, rattighet: 'cleared' },
  };
}

test('ett klipp som är flyttat till ett annat kort spelas ur sin egen fil, och bordets kort är det nya målets', async () => {
  const DEALERN = { id: 'dockan', namn: 'Docka', slag: 'docka' } as const;
  const spela = async (val: Klippval, vandningens: Klippval) => {
    const ruta = kortrutor(kartanFor(somKarta(DEALERN, [inlagt('titta', val, 'vand-kort'), inlagt('vand-kort', vandningens)])).rutor).find(({ id }) => id === 'vand-kort')!;
    const r = rigga();
    // Är allt bortvalt ger trycket ingen väg, men vägens egen knapp spelar den ändå.
    await r.docka.spela([{ ruta, vag: trycket(ruta).vag ?? ruta.vagar[0]! }]);
    assert.deepEqual(r.spelat.map((led) => led.map(({ lagger, tar }) => [lagger?.id, tar])), [[['DC2', ['DC2']]]]);
    return r.hamtat.filter((fil) => fil !== VILANS_FIL);
  };
  assert.deepEqual(await spela('forval', 'variant'), ['titta.A1-A1']);
  // Ligger det flyttade bredvid, utan att vara förvalet, är det kortets eget som spelas.
  assert.deepEqual(await spela('variant', 'forval'), ['vand-kort.A1-A1']);
  assert.deepEqual(await spela('bortvald', 'bortvald'), ['titta.A1-A1']);
});

test('en rörelse som ger 404: kortet läggs ändå, och läget säger vilken', async () => {
  const r = rigga({ saknas: [filnamn(FYRAN)] });
  await r.docka.spela([FYRAN]);
  assert.deepEqual(r.spelat.map((led) => led.map(({ bakning, lagger }) => [bakning, lagger?.id])), [[[null, 'P4H1C1']]]);
  const lage = r.lagen.at(-1);
  assert.ok(lage?.slag === 'spelar');
  assert.deepEqual([lage.saknas, lage.utanDocka], [['Kort 1 till plats 4'], false]);
});

test('stang tar bort dockan och korten men aldrig scenen, också en docka som blir klar efteråt', async () => {
  const framme = rigga();
  await framme.docka.spela([FYRAN]);
  framme.docka.stang();
  assert.deepEqual(framme.hant.slice(1), ['dockan bort', '0 kort']);

  const { promise, resolve } = Promise.withResolvers<void>();
  const sen = rigga({ framme: promise });
  const pagar = sen.docka.spela([FYRAN]);
  while (sen.hant.length === 0) await nasta();
  sen.docka.stang();
  resolve();
  await pagar;
  assert.deepEqual(sen.hant.slice(1), ['0 kort', 'dockan bort']);
  assert.deepEqual([sen.spelat, sen.lagen], [[], [{ slag: 'hamtar' }]]);
});

test('kort och hand delar en docka: den som tog henne sist ritar, och den andra gör inget mer', async () => {
  const r = rigga();
  const [forsta, andra] = await Promise.all([r.docka.tillHanden(), r.docka.tillHanden()]);
  await r.docka.spela([TREAN]);
  forsta!.spela([]);
  andra!.spela([]);
  assert.deepEqual(r.spelat.map((led) => led.map(({ lagger }) => lagger?.id)), [['P3H1C1']]);
  const sista = await r.docka.tillHanden();
  sista!.spela([]);
  forsta!.spela([]);
  assert.equal(r.spelat.length, 2);
  // En andra docka på scenen hade tagit bort den första.
  assert.deepEqual(r.hant, ['dockan ur /filer/docka/docka.glb']);
  r.docka.stang();
  assert.deepEqual(r.hant.slice(1), ['dockan bort', '0 kort']);
});

test('en egen docka delar både korten och handen: docka.glb hämtas aldrig, och hon stängs inte av stang', async () => {
  const gjort: string[] = [];
  const egen = { spela: () => void gjort.push('spelar'), stang: () => void gjort.push('bort') } as Partial<Docka> as Docka;
  const r = rigga({ egen });
  await r.docka.spela([TREAN]);
  (await r.docka.tillHanden())!.spela([]);
  r.docka.stang();
  assert.deepEqual([gjort, r.spelat], [['spelar', 'spelar'], []]);
  // Bara korten tas bort. Scenen har aldrig fått en annan docka.
  assert.deepEqual(r.hant, ['0 kort']);
});

test('ett kort som hämtas när handen börjar ritar inte över den, och säger inget mer', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const r = rigga({ framme: promise });
  const kortet = r.docka.spela([FYRAN]);
  while (r.hant.length === 0) await nasta();
  const handens = r.docka.tillHanden();
  resolve();
  await kortet;
  (await handens)!.spela([{ bakning: null, lagger: null }]);
  assert.deepEqual(r.spelat, [[{ bakning: null, lagger: null }]]);
  assert.deepEqual(r.lagen, [{ slag: 'hamtar' }, { slag: 'tom' }]);
  // Handen är avbruten, och kortet får henne tillbaka.
  await r.docka.spela([FYRAN]);
  assert.deepEqual([r.spelat.length, r.lagen.at(-1)?.slag, r.hant.length], [2, 'spelar', 1]);
});

test('en rörelse som nekas, är trasig eller avbryts är null, och svaret lämnas aldrig öppet', async () => {
  const inte = new AbortController().signal;
  for (const svar of [new Response('finns inte', { status: 404 }), new Response('trasig')]) {
    assert.equal(await lasRorelse('/filer/docka/prov', inte, async () => svar), null);
    assert.ok(svar.bodyUsed);
  }
  assert.equal(await lasRorelse('/filer/docka/prov', AbortSignal.abort(), async (_, val) => (val!.signal!.throwIfAborted(), new Response())), null);
});
