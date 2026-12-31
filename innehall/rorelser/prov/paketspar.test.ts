// Provar lasSpar på minipaketet: ett klipps rutor, kedjan till en hel giv, och det som nekas.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { flyttaKort } from '../harled.ts';
import { provaRorelse } from '../kontroll.ts';
import type { Kvitto } from '../paket/format.ts';
import { lasPaket } from '../paket/las.ts';
import { raderUr } from '../paket/rader.ts';
import { lasSpar } from '../paket/spar.ts';
import { FILMER, minipaket, type Andring, type Kalla, type Kallfilm } from './minipaket.ts';

const NY = { id: 'prov-kort', version: 1, namn: 'Provkortet' };

async function oppna(t: TestContext, andring: Andring = {}) {
  const mapp = minipaket(t, andring);
  const paket = await lasPaket(mapp);
  const { lista } = raderUr(paket);
  const kvitto = { paket: paket.avtryck, underlag: paket.underlag } as Kvitto;
  const avtryck = (namn: keyof typeof FILMER) => paket.filmer.find(({ fil }) => fil === FILMER[namn])!.sha256;
  return { mapp, paket, lista, kvitto, avtryck, spar: await lasSpar(mapp, lista, kvitto) };
}

test('ett klipp har bara formatets fält, och landningen när det lägger ett kort', async (t) => {
  const { paket, lista, avtryck, spar } = await oppna(t);
  const giv = spar.klipp(avtryck('giv'));
  const rad = lista.rader.find((r) => r.avtryck === avtryck('giv'))!;
  assert.equal(giv.frames.length, rad.rutor);
  assert.equal(giv.rests, rad.kort![0]!.rutor[1]);
  assert.deepEqual(giv.hip, paket.hoft);
  assert.deepEqual(Object.keys(giv).sort(), ['frames', 'hip', 'rests', 'synligt']);
  // Paketet bär k på armarna och id på kortet, som formatet inte har.
  assert.deepEqual(Object.keys(giv.frames[0]!.R).sort(), ['e', 'p', 's', 'w']);
  assert.deepEqual(Object.keys(giv.frames[0]!.card!).sort(), ['c', 'l', 'n']);
  assert.deepEqual(giv.synligt!.map((syns, n) => (syns ? n : -1)).filter((n) => n >= 0), Array.from({ length: giv.rests! + 1 }, (_, n) => n));
  assert.equal(Object.hasOwn(spar.klipp(avtryck('vantan')), 'rests'), false);
});

test('drag, kort och hem blir en hel giv som kontrollen och flytten godtar', async (t) => {
  const { lista, avtryck, spar } = await oppna(t);
  const giv = spar.helGiv([avtryck('drag'), avtryck('giv'), avtryck('hem')], NY);
  assert.deepEqual(provaRorelse(giv), []);

  const { spar: rutor, fran, till, ...uppgifter } = giv;
  const drag = spar.klipp(avtryck('drag')).frames.length;
  assert.deepEqual(uppgifter, {
    ...NY,
    handling: 'ge-kort',
    plats: 2,
    hand: 1,
    kort: 1,
    riktning: null,
    bordsform: MATT.form,
    bilderPerSekund: lista.bilderPerSekund,
    landning: drag - 1 + spar.klipp(avtryck('giv')).rests!,
    handbyte: drag - 1,
    gjordUr: null,
  });
  const skon = { namn: 'A2.3', version: lista.poser['A2.3']!.version };
  assert.deepEqual([fran, till], [skon, skon]);

  const kort = rutor.frames.map(({ card }) => card!.c);
  const flyttat = (n: number) => Math.hypot(...kort[n]!.map((x, i) => x - kort[0]![i]!));
  assert.ok(flyttat(rutor.leavesShoe!) > 0.05 && flyttat(rutor.leavesShoe! - 1) <= 0.05);
  assert.ok(rutor.leavesShoe! < giv.handbyte!);

  const mal = { id: 'prov-kort-2', version: 1, namn: 'Provkort 2', plats: 2, hand: 1, kort: 2, lage: kortplats('P2H1C2') } as const;
  const flyttad = flyttaKort(giv, mal, MATT);
  assert.deepEqual(provaRorelse(flyttad), []);
  assert.deepEqual(flyttad.spar.frames[giv.landning!]!.card!.c.filter((_, i) => i !== 1), mal.lage.mitt.filter((_, i) => i !== 1));
});

test('ett kort som inte syns ändrar aldrig rutan där kortet lämnar skon', async (t) => {
  const lamnar = async (dolda: readonly number[], flytt?: number): Promise<number> => {
    const { avtryck, spar } = await oppna(t, {
      kalla: ({ filmer, poster }) => {
        const { bilder } = filmer.find(({ fil }) => fil === FILMER.drag)!;
        for (const n of dolda) {
          const post = poster.find(({ id }) => id === bilder[n])!;
          post.synlig = false;
          if (flytt !== undefined) post.f.card!.c = post.f.card!.c.map((x) => x + flytt);
        }
      },
    });
    return spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY).spar.leavesShoe!;
  };
  const facit = await lamnar([]);
  // Den första rutan är dold redan i minipaketet. De andra ligger före rutan där kortet lämnar skon, och i den.
  for (const n of [0, 3, facit]) {
    const orord = await lamnar([n]);
    assert.equal(orord, n === facit ? facit + 1 : facit);
    for (const flytt of [-1, 0.04, 1]) assert.equal(await lamnar([n], flytt), orord, `dold ruta ${n}, flytt ${flytt}`);
  }
});

test('tre delar och två hela filmer ger samma giv, och skarvrutan räknas en gång', async (t) => {
  const { avtryck, spar } = await oppna(t);
  const delar = ['drag', 'giv', 'hem'] as const;
  const giv = spar.helGiv(delar.map(avtryck), NY);
  assert.deepEqual(giv, spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY));
  assert.equal(giv.spar.frames.length, delar.reduce((summa, namn) => summa + spar.klipp(avtryck(namn)).frames.length, 0) - 2);
  assert.equal(giv.spar.synligt!.length, giv.spar.frames.length);
  // Serien är samma väg i en enda film.
  assert.deepEqual(giv.spar.frames, spar.klipp(avtryck('serie')).frames);
});

test('ett kort till dealern som läggs utan eget drag har inget handbyte', async (t) => {
  const { avtryck, spar } = await oppna(t, {
    kalla: ({ filmer }) => {
      filmer.find(({ fil }) => fil === FILMER.serie)!.id = 'DC2';
    },
  });
  const giv = spar.helGiv([avtryck('serie')], NY);
  assert.deepEqual([giv.plats, giv.hand, giv.kort, giv.handbyte], [null, null, 2, null]);
  assert.deepEqual(provaRorelse(giv), []);
});

const DEALERKORT = 'L2/prov/film-12.mp4';
/** Bilderna som proven bygger egna filmer av: vid skon, kortet hem till skon, och därifrån till vilan. `landar` är rutan i `hemat`. */
const delarna = ({ filmer, poser }: Kalla) => {
  const bilder = (namn: keyof typeof FILMER): number[] => filmer.find(({ fil }) => fil === FILMER[namn])!.bilder;
  return { skon: poser['A2.3']!, hemat: bilder('tillSkon'), vidare: bilder('vantan').slice(0, -1).reverse(), landar: bilder('giv').length - 2 };
};
/** Ett kort till dealern som läggs från handbytet, går förbi skon och slutar i vilan. `gor` ändrar filmen innan den skrivs. */
const medDealerkort =
  (gor: (film: Kallfilm, delar: ReturnType<typeof delarna>) => void = () => {}) =>
  (kalla: Kalla): void => {
    const delar = delarna(kalla);
    const film: Kallfilm = { fil: DEALERKORT, kategori: 'klipp', id: 'DC3', fran: 'A2M', till: 'A1', bilder: [...delar.hemat, ...delar.vidare] };
    gor(film, delar);
    kalla.filmer.push(film);
  };
async function medKort(t: TestContext, gor?: Parameters<typeof medDealerkort>[0], mer: (kalla: Kalla) => void = () => {}) {
  const oppnat = await oppna(t, {
    kalla: (kalla) => {
      medDealerkort(gor)(kalla);
      mer(kalla);
    },
  });
  const kortet = oppnat.paket.filmer.find(({ fil }) => fil === DEALERKORT)!.sha256;
  return { ...oppnat, kortet, rad: oppnat.lista.rader.find(({ avtryck }) => avtryck === kortet)! };
}
const HEL_GIV = /^En hel giv börjar och slutar vid skon\.$/;

test('dealerns kort som går förbi skon till vilan blir en giv som slutar vid skon', async (t) => {
  const { lista, avtryck, spar, kortet, rad } = await medKort(t);
  assert.deepEqual([rad.fran, rad.till, rad.mal], ['A2M', 'A1', { kort: 3 }]);
  const giv = spar.helGiv([avtryck('drag'), kortet], NY);
  // Samma väg som en spelares kort hem till skon. Bara målet är ett annat.
  assert.deepEqual(giv, { ...spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY), plats: null, hand: null, kort: 3 });
  assert.equal(giv.handbyte, spar.klipp(avtryck('drag')).frames.length - 1);
  assert.deepEqual(giv.till, { namn: 'A2.3', version: lista.poser['A2.3']!.version });
  assert.deepEqual(provaRorelse(giv), []);
});

test('står filmen still vid skon slutar given i den första av rutorna', async (t) => {
  const { avtryck, spar, kortet, rad } = await medKort(t, (film, { skon, hemat, vidare }) => {
    film.bilder = [...hemat, skon, skon, ...vidare];
  });
  const vidSkon = rad.skarvar!.find(([, , pos]) => pos === 'A2.3')!;
  assert.equal(vidSkon[1] - vidSkon[0], 2);
  const giv = spar.helGiv([avtryck('drag'), kortet], NY);
  assert.deepEqual(giv.spar, spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY).spar);
});

test('en skarv vid skon före landningen kapar inte', async (t) => {
  // Handen går först till vilan. Dealerns kort börjar där, går till skon, drar, lägger och går förbi skon en gång till.
  const TILL_VILAN = 'L2/prov/film-13.mp4';
  const { paket, avtryck, spar, kortet, rad } = await medKort(t, undefined, ({ filmer }) => {
    const bilder = (namn: keyof typeof FILMER) => filmer.find(({ fil }) => fil === FILMER[namn])!.bilder;
    const hemat = bilder('vantan').toReversed();
    filmer.push({ fil: TILL_VILAN, kategori: 'klipp', id: 'hem', fran: 'A2.3', till: 'A1', bilder: hemat });
    const film = filmer.find(({ fil }) => fil === DEALERKORT)!;
    film.fran = 'A1';
    film.bilder = [...bilder('vantan'), ...bilder('serie').slice(1), ...hemat.slice(1)];
  });
  assert.equal(rad.skarvar!.filter(([, , pos]) => pos === 'A2.3').length, 2);
  const giv = spar.helGiv([paket.filmer.find(({ fil }) => fil === TILL_VILAN)!.sha256, kortet], NY);
  const [vag, serie] = [spar.klipp(avtryck('vantan')).frames.length - 1, spar.klipp(avtryck('serie'))];
  assert.deepEqual(giv.spar.frames.slice(2 * vag), serie.frames);
  assert.equal(giv.landning, 2 * vag + serie.rests!);
  assert.deepEqual(provaRorelse(giv), []);
});

test('kapningen följer bilden vid skon, också när bilden har ett annat namn', async (t) => {
  const { lista, avtryck, spar, kortet, rad } = await medKort(t, undefined, (kalla) => {
    // Namnet står först både i filen och i namnordning.
    kalla.poser = { 'A2.1': kalla.poser['A2.3']!, ...kalla.poser };
  });
  assert.ok(rad.skarvar!.some(([, , pos]) => pos === 'A2.1') && !rad.skarvar!.some(([, , pos]) => pos === 'A2.3'));
  const giv = spar.helGiv([avtryck('drag'), kortet], NY);
  assert.deepEqual(giv.till, { namn: 'A2.3', version: lista.poser['A2.3']!.version });
  assert.deepEqual(giv.spar.frames, spar.klipp(avtryck('serie')).frames);
});

test('ett sista klipp efter kortet kapas också vid skon, men inget klipp mitt i kedjan och inte det första', async (t) => {
  const [HEMAT, TILLBAKA, ENSAM, RAKT] = ['L2/prov/film-13.mp4', 'L2/prov/film-14.mp4', 'L2/prov/film-15.mp4', 'L2/prov/film-16.mp4'] as const;
  const { paket, avtryck, spar, kortet } = await medKort(t, undefined, (kalla) => {
    const { skon, hemat, vidare, landar } = delarna(kalla);
    const film = (fil: string) => kalla.filmer.find((en) => en.fil === fil)!;
    kalla.filmer.push(
      // Handen från det lagda kortet, förbi skon, till vilan.
      { fil: HEMAT, kategori: 'klipp', id: 'hem', fran: 'A3P2C1', till: 'A1', bilder: [...hemat.slice(landar + 1), ...vidare] },
      { fil: TILLBAKA, kategori: 'klipp', id: 'till-skon', fran: 'A1', till: 'A2.3', bilder: film(FILMER.vantan).bilder },
      { fil: ENSAM, kategori: 'klipp', id: 'DC4', fran: 'A2.3', till: 'A1', bilder: [...film(FILMER.serie).bilder, ...vidare] },
      // Når skon i en tidigare ruta än den där kortklippet landar. Landningen räknas bara i sitt eget klipp.
      { fil: RAKT, kategori: 'klipp', id: 'hem', fran: 'A3P2C1', till: 'A1', bilder: [hemat[landar + 1]!, skon, ...vidare] },
    );
  });
  const med = (fil: string) => paket.filmer.find((en) => en.fil === fil)!.sha256;
  assert.deepEqual(spar.helGiv([avtryck('drag'), avtryck('giv'), med(HEMAT)], NY), spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY));
  const rakt = spar.helGiv([avtryck('drag'), avtryck('giv'), med(RAKT)], NY);
  assert.equal(rakt.spar.frames.length, spar.klipp(avtryck('drag')).frames.length + spar.klipp(avtryck('giv')).frames.length);

  const lang = spar.helGiv([avtryck('drag'), kortet, med(TILLBAKA)], NY);
  const rutor = [avtryck('drag'), kortet, med(TILLBAKA)].map((en) => spar.klipp(en).frames.length);
  assert.equal(lang.spar.frames.length, rutor.reduce((a, b) => a + b) - 2);
  assert.throws(() => spar.helGiv([med(ENSAM)], NY), { message: HEL_GIV });
});

test('en kedja från handbyte till handbyte nekas, också för dealerns kort, och ett klipp som aldrig når skon', async (t) => {
  const { avtryck, spar, kortet } = await medKort(t, (film, { hemat }) => {
    film.till = 'A2M';
    film.bilder = [...hemat, hemat[0]!];
  });
  assert.throws(() => spar.helGiv([kortet], NY), { message: HEL_GIV });
  assert.throws(() => spar.helGiv([avtryck('kort')], NY), { message: HEL_GIV });
  // Med draget före går samma kort förbi skon på väg till handbytet, och kapas där.
  assert.deepEqual(provaRorelse(spar.helGiv([avtryck('drag'), kortet], NY)), []);

  const utan = await medKort(t, (film, { hemat, vidare }) => {
    film.bilder = [...hemat.slice(0, -1), ...vidare];
  });
  assert.throws(() => utan.spar.helGiv([utan.avtryck('drag'), utan.kortet], NY), { message: HEL_GIV });
});

test('ett paket utan ställningen vid skon har ingen hel giv', async (t) => {
  const { avtryck, spar } = await oppna(t, {
    kalla: (kalla) => {
      const { 'A2.3': skon, ...andra } = kalla.poser;
      kalla.poser = { ...andra, 'A2.1': skon! };
      for (const film of kalla.filmer) {
        if (film.fran === 'A2.3') film.fran = 'A2.1';
        if (film.till === 'A2.3') film.till = 'A2.1';
      }
    },
  });
  assert.throws(() => spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY), { name: 'Paketfel', message: 'Paketet saknar ställningen vid skon.' });
});

test('en mapp med ett annat paket nekas, i manifestet eller i underlaget', async (t) => {
  const { mapp, lista, kvitto } = await oppna(t);
  const annat = /Mappen har ett annat paket/;
  const manifestet = minipaket(t, { filer: ({ manifest }) => (manifest.profil = 'något annat') });
  await assert.rejects(lasSpar(manifestet, lista, kvitto), annat);
  const sparet = minipaket(t, { filer: ({ spar }) => (spar[0].f.h[0] += 0.01) });
  await assert.rejects(lasSpar(sparet, lista, kvitto), annat);
  await assert.rejects(lasSpar(mapp, lista, { ...kvitto, underlag: { ...kvitto.underlag, 'mer.json': 'x' } }), annat);
  await lasSpar(mapp, lista, kvitto);
});

test('en kedja som inte är en hel giv nekas, och felet nämner varken id eller filnamn', async (t) => {
  const { avtryck, spar } = await oppna(t, {
    kalla: ({ filmer }) => {
      filmer.find(({ fil }) => fil === FILMER.serie)!.id = 'P2H1C1';
    },
  });
  const nekas = (kedja: readonly string[], mening: RegExp) =>
    assert.throws(
      () => spar.helGiv(kedja, NY),
      (fel: Error) => mening.test(fel.message) && !/P2H1C1|\.mp4|Kapat|prov-?\d|prov\//.test(fel.message),
    );
  nekas([avtryck('drag'), avtryck('hem')], new RegExp(`^Filmen ${avtryck('hem').slice(0, 12)}: klippet börjar inte i samma bild`));
  nekas([avtryck('drag'), avtryck('kort')], HEL_GIV);
  nekas([], HEL_GIV);
  nekas([avtryck('serie')], /behöver draget/);
  nekas([avtryck('drag'), avtryck('kort'), avtryck('tillSkon')], /varken fler eller färre/);
  nekas([avtryck('parkerad')], /varken fler eller färre/);
  nekas([avtryck('drag'), 'finns-inte'], /finns inte i paketet/);
  assert.throws(() => spar.klipp('finns-inte'), /finns inte i paketet/);
});
