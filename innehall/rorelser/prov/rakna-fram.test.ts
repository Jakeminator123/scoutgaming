// Räkna fram på riktigt: vilken källa som väljs, vad som räknas som att nå, och att ett spår som inte går att läsa aldrig ger ja.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Lagringsfel } from '@scout/grund-databas';
import { FilFel } from '@scout/grund-filer';
import type { KortId } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Rorelse, Ruta } from '../format.ts';
import { provaRorelse } from '../kontroll.ts';
import type { Lista, Mal, Rad } from '../paket/format.ts';
import { Paketfel } from '../paket/las.ts';
import type { Paketspar } from '../paket/spar.ts';
import { type Filmrad, franSkon, Nekat, provaFramrakning, rorelsenUr } from '../rakna-fram.ts';
import type { Kalla } from '../vagar.ts';
import { helGiv, kallkort, markerUt } from './provspar.ts';

type Radkalla = Kalla & { readonly rad: Filmrad };
/** En påhittad film: kallans rad i databasen, filmens rad i listan och rörelsen som spåret ger. */
type Film = { readonly kalla: Radkalla; readonly rad: Rad; readonly rorelse: Rorelse };

const malet = ({ plats, hand, franHand, kort, riktning }: Rorelse): Mal => ({
  ...(franHand && { franHand }),
  ...(plats === null ? {} : { plats }), ...(hand === null ? {} : { hand }), ...(kort === null ? {} : { kort }), ...(riktning === null ? {} : { riktning }),
});
let nummer = 0;

/** Ankarna heter som i rörelsen, så listans `poser` har ankarets namn som nyckel. */
function film(rorelse: Rorelse): Film {
  nummer += 1;
  const avtryck = nummer.toString(16).padStart(64, '0');
  const { handling, fran, till, spar: { frames: { length: rutor } } } = rorelse;
  const mal = malet(rorelse);
  return {
    rorelse,
    rad: { avtryck, kategori: 'prov', mapp: 'L1', fran: fran.namn, till: till.namn, rutor, handling, mal, segment: [] },
    kalla: { id: `kalla-${nummer}`, version: 3, rad: { handling, mal, fran, till, kedja: [{ avtryck }, { avtryck }], rutor } },
  };
}

/** En hel giv till kortet. Den slutar vid skon med nästa kort i mynningen, som i ett riktigt spår. */
function giv(id: KortId, andra: (rorelse: Rorelse) => Rorelse = (rorelse) => rorelse): Film {
  const rorelse = helGiv(kallkort(id));
  const { frames } = rorelse.spar;
  const nya = frames.map((ruta, n): Ruta => (n > frames.length - 4 ? { ...ruta, card: frames[0]!.card! } : ruta));
  return film(andra({ ...rorelse, handling: 'ge-kort', spar: { ...rorelse.spar, frames: nya } }));
}
const marker = (andra: Partial<Rorelse> = {}): Film => film({ ...markerUt(5), till: { namn: 'A2', version: 'a2-prov' }, ...andra });

/** Prövar ett kort mot filmerna. `lasta` är källorna i den ordning som deras spår lästes, och `felen` det som läsningen kastar. */
async function prova(kort: Omit<Filmrad, 'kedja' | 'rutor'>, filmer: readonly Film[], felen: ReadonlyMap<Film, Error> = new Map()) {
  const lasta: string[] = [];
  const hitta = (avtryck: string): Film => filmer.find(({ rad }) => rad.avtryck === avtryck)!;
  const poser = Object.fromEntries(filmer.flatMap(({ rorelse: { fran, till } }) => [fran, till]).map(({ namn, version }) => [namn, { ankare: namn, version }]));
  const lista: Lista = { bilderPerSekund: 30, bild: MATT.kamera.bild, poser, rader: filmer.map(({ rad }) => rad) };
  const paket: Paketspar = {
    klipp(avtryck) {
      const { landning, spar } = hitta(avtryck).rorelse;
      return { ...spar, ...(landning === null ? {} : { rests: landning }) };
    },
    helGiv: ([avtryck], ny) => ({ ...hitta(avtryck!).rorelse, ...ny }),
  };
  const svar = await provaFramrakning({
    kort, kallor: filmer.map(({ kalla }) => kalla), lista,
    async spar(klipp) {
      assert.equal(klipp.length, 1, 'en film som är kapad i en skarv läses en gång');
      const en = hitta(klipp[0]!);
      lasta.push(en.kalla.id);
      const fel = felen.get(en);
      if (fel) throw fel;
      return paket;
    },
  });
  return { svar, lasta, lista, paket };
}

const SKON = { namn: 'A2.3', version: 'a2.3-prov' };
const ge = (mal: Filmrad['mal']) => ({ handling: 'ge-kort', mal, fran: SKON, till: SKON });
const P2C3 = ge({ plats: 2, hand: 1, kort: 3 });
const nej = (skal: string) => ({ lage: 'gar-inte', skal });
const utanByte = (rorelse: Rorelse): Rorelse => ({ ...rorelse, handbyte: null });

test('källan med kortast flytt väljs, och rörelsen är färdigräknad och pekar på den', async () => {
  const [hand2, kort1, kort2] = [giv('P2H2C1'), giv('P2H1C1'), giv('P2H1C2')];
  const { svar, lasta } = await prova(P2C3, [hand2, kort1, kort2]);
  assert.deepEqual(lasta, [kort2.kalla.id], 'de andra spåren läses aldrig');
  assert.ok(svar.lage === 'gar');
  const { ur, rorelse } = svar;
  assert.deepEqual(ur, { id: kort2.kalla.id, version: 3 });
  assert.deepEqual(rorelse.gjordUr, { rorelse: kort2.kalla.id, version: 3, satt: 'flyttat kort' });
  assert.deepEqual([rorelse.handling, rorelse.plats, rorelse.hand, rorelse.kort, rorelse.fran, rorelse.till], ['ge-kort', 2, 1, 3, SKON, SKON]);
  assert.deepEqual(rorelse.spar.frames[rorelse.landning!]!.card!.c, [...kortplats('P2H1C3').mitt]);
  assert.deepEqual(provaRorelse(rorelse), []);
  assert.equal(franSkon(rorelse), rorelse);
});

test('når den första inte prövas nästa, och når ingen är svaret nej', async () => {
  const [kort1, kort2] = [giv('P2H1C1'), giv('P2H1C2', utanByte)];
  const { svar, lasta } = await prova(P2C3, [kort1, kort2]);
  assert.deepEqual(lasta, [kort2.kalla.id, kort1.kalla.id]);
  assert.deepEqual(svar.lage === 'gar' && svar.ur.id, kort1.kalla.id);
  assert.deepEqual((await prova(P2C3, [kort2])).svar, nej('nar-inte'));
  // Flytten går, men rörelsen håller inte kontrollen: kortet lämnar skon i en ruta som inte finns.
  const trasig = giv('P2H1C2', (rorelse) => ({ ...rorelse, spar: { ...rorelse.spar, leavesShoe: 999 } }));
  assert.deepEqual((await prova(P2C3, [trasig])).svar, nej('nar-inte'));
});

test('en rad med en annan plats, handling eller ett annat ankare är ingen källa, och läses aldrig', async () => {
  const annat = { namn: 'A2.3', version: 'en annan' };
  const filmer = [
    giv('P3H1C2'), giv('DC3'), giv('P2H1C2', (rorelse) => ({ ...rorelse, handling: 'ratta-kort' })),
    giv('P2H1C2', (rorelse) => ({ ...rorelse, fran: annat })), giv('P2H1C2', (rorelse) => ({ ...rorelse, till: annat })), marker(),
  ];
  const utan = [P2C3, ge({}), ge({ plats: 2, kort: 3 }), { ...ge({ plats: 5, riktning: 'ut' }), handling: 'marker' }];
  for (const kort of utan) {
    const { svar, lasta } = await prova(kort, filmer);
    assert.deepEqual([svar, lasta], [nej('ingen-kalla'), []], JSON.stringify(kort.mal));
  }
});

test('dealerns kort räknas ur ett annat av dealerns kort, utan plats och hand', async () => {
  const kort3 = giv('DC3');
  const { svar } = await prova(ge({ kort: 4 }), [giv('P2H1C1'), kort3]);
  assert.ok(svar.lage === 'gar');
  assert.deepEqual([svar.ur.id, svar.rorelse.plats, svar.rorelse.hand, svar.rorelse.kort], [kort3.kalla.id, null, null, 4]);
});

test('hand 3 och 4 räknas fram som hand 1 och 2, ur kortet med kortast flytt', async () => {
  for (const hand of [3, 4] as const) {
    const [egen, annan] = [giv(`P2H${hand}C2`), giv('P2H1C1')];
    for (const [filmer, kalla] of [[[annan, egen], egen], [[annan], annan]] as const) {
      const { svar, lasta } = await prova(ge({ plats: 2, hand, kort: 3 }), filmer);
      assert.ok(svar.lage === 'gar', `hand ${hand}: ${JSON.stringify(svar)}`);
      assert.deepEqual([svar.ur.id, lasta], [kalla.kalla.id, [kalla.kalla.id]]);
      const { rorelse } = svar;
      assert.deepEqual([rorelse.plats, rorelse.hand, rorelse.kort], [2, hand, 3]);
      assert.deepEqual(rorelse.spar.frames[rorelse.landning!]!.card!.c, [...kortplats(`P2H${hand}C3`).mitt]);
      assert.deepEqual(provaRorelse(rorelse), []);
    }
  }
});

test('en delning räknas aldrig fram: målet säger ingen plats för kortet', async () => {
  const delning = film({ ...helGiv(kallkort('P2H2C1')), handling: 'dela', kort: null, landning: null, handbyte: null });
  const { fran, till } = delning.rorelse;
  const { svar, lasta } = await prova({ handling: 'dela', mal: { plats: 2, hand: 3 }, fran, till }, [delning]);
  assert.deepEqual([svar, lasta], [nej('ingen-kalla'), []]);
});

test('ett klipp som saknas ger aldrig ja, och nästa källa prövas', async () => {
  const [kort1, kort2] = [giv('P2H1C1'), giv('P2H1C2')];
  for (const fel of [new FilFel('saknas'), new FilFel('inaktuell'), new Paketfel('Klippet finns inte i paketet.')]) {
    const ensam = await prova(P2C3, [kort2], new Map([[kort2, fel]]));
    assert.deepEqual(ensam.svar, nej('sparen-saknas'));
    const { svar, lasta } = await prova(P2C3, [kort1, kort2], new Map([[kort2, fel]]));
    assert.deepEqual([svar.lage === 'gar' && svar.ur.id, lasta], [kort1.kalla.id, [kort2.kalla.id, kort1.kalla.id]]);
  }
  // Ingen vet om den som inte gick att läsa når, så det skälet går före.
  const nara = giv('P2H1C2', utanByte);
  assert.deepEqual((await prova(P2C3, [nara, kort1], new Map([[kort1, new FilFel('saknas')]]))).svar, nej('sparen-saknas'));
  // Spåret är en annan rörelse än raden säger, eller slutar inte vid skon.
  const annan = { ...kort2, kalla: { ...kort2.kalla, rad: { ...kort2.kalla.rad, rutor: 5 } } };
  const kvar = film({ ...helGiv(kallkort('P2H1C2')), handling: 'ge-kort' });
  for (const en of [annan, kvar]) assert.deepEqual((await prova(P2C3, [en])).svar, nej('sparen-saknas'));
});

test('svarar inte lagret läses inget mer, och ett fel i databasen går ut som det är', async () => {
  const [kort1, kort2] = [giv('P2H1C1'), giv('P2H1C2')];
  for (const kod of ['lagring', 'avbruten'] as const) {
    const { svar, lasta } = await prova(P2C3, [kort1, kort2], new Map([[kort2, new FilFel(kod)]]));
    assert.deepEqual([svar, lasta], [nej('sparen-saknas'), [kort2.kalla.id]], kod);
  }
  for (const fel of [new Lagringsfel('otillganglig'), new TypeError('ett fel i koden')]) {
    await assert.rejects(prova(P2C3, [kort1, kort2], new Map([[kort2, fel]])), (ut) => ut === fel);
  }
});

test('en kortbunt i handen går inte att visa, så källan duger inte', async () => {
  const bunt = giv('P2H1C2', (rorelse) => {
    const { frames } = rorelse.spar;
    return { ...rorelse, spar: { ...rorelse.spar, frames: frames.map((ruta, n) => (n === 5 ? { ...ruta, card: { ...ruta.card!, stack: 2 } } : ruta)) } };
  });
  assert.deepEqual((await prova(P2C3, [bunt])).svar, nej('saker-pa-bordet'));
  assert.deepEqual((await prova(P2C3, [bunt, giv('P2H2C1', utanByte)])).svar, nej('saker-pa-bordet'));
});

test('en delning bär sin källhand in i rörelsen, och en rad som säger en annan hand beskriver den inte', async () => {
  const delning = (franHand?: 1): Film =>
    film({ ...helGiv(kallkort('P2H3C1')), handling: 'dela', hand: 3, ...(franHand && { franHand }), kort: null, landning: null, handbyte: null });
  for (const [en, ur, fel] of [[delning(1), 1, {}], [delning(), undefined, { franHand: 1 }]] as const) {
    const { lista, paket } = await prova(P2C3, [en]);
    const { rorelse } = rorelsenUr(en.kalla.rad, lista, paket, 'Delning');
    assert.deepEqual([rorelse.franHand, Object.hasOwn(rorelse, 'franHand'), provaRorelse(rorelse)], [ur, ur !== undefined, []]);
    assert.throws(() => rorelsenUr({ ...en.kalla.rad, mal: { plats: 2, hand: 3, ...fel } }, lista, paket, 'Delning'), Nekat);
  }
});

test('in är ut baklänges, mellan samma ankare i omvänd ordning, och stoppas bara av markern på bordet', async () => {
  const ut = marker();
  const { fran, till } = ut.rorelse;
  const markerIn = { handling: 'marker', mal: { plats: 5, riktning: 'in' }, fran: till, till: fran } as const;
  const { svar, lasta, lista, paket } = await prova(markerIn, [giv('P5H1C1'), ut]);
  assert.deepEqual([svar, lasta], [nej('saker-pa-bordet'), [ut.kalla.id]]);
  // Raden bär riktningen och landningen in i rörelsen. Utan landning går den inte att vända.
  const { rorelse } = rorelsenUr(ut.kalla.rad, lista, paket, 'Marker ut');
  assert.deepEqual([rorelse.riktning, rorelse.landning, provaRorelse(rorelse)], ['ut', ut.rorelse.landning, []]);
  assert.deepEqual((await prova(markerIn, [marker({ landning: null })])).svar, nej('nar-inte'));
  // Går ankarna åt samma håll är det inte samma väg tillbaka.
  assert.deepEqual((await prova({ ...markerIn, fran, till }, [ut])).svar, nej('ingen-kalla'));
});
