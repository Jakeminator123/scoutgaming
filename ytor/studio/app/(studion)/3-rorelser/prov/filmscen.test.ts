// Filmscenen med påhittad scen, hämtning och klocka, och den riktiga filmdealern: när något hämtas, vad läget säger när filmen inte går
// att visa, och vilket tryck som gäller. Ingen riktig tid går.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import type { Bordsbild, Filmhuvud, Uppspelare, Uppspelarval } from '@scout/visning-scen3d';
import { skapaFilmdealer } from '@scout/visning-scen3d';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import type { Klippfilm } from '../../../../klippvalsrutter.ts';
import { kartan as ord } from '../../../../texter/kartan.ts';
import { type Filmfel, type Filmlage, skapaFilmscen } from '../filmscen.ts';
import type { Vald } from '../grannar.ts';
import { kartunderlag } from '../underlag.ts';

const { rutor } = kartunderlag();
/** Kortet till plats 2, och klippets film. Kort 2 kräver att kort 1 redan ligger. */
const giv = (kort: number): Vald => {
  const ruta = rutor.find(({ id }) => id === `ge-kort.p2.h1.k${kort}`)!;
  return { ruta, vag: ruta.vagar[0]! };
};
const [ETTAN, TVAAN] = [giv(1), giv(2)];

/** Vägen har ett eget snedstreck, som i lagret. */
const FILER = '/lokala-filer/publikt';
const SKON = { namn: 'A2.3', version: '1' } as const;
const filmen = (namn: string, falt: Partial<Klippfilm> = {}): Klippfilm => ({
  handling: 'ge-kort', plats: 2, hand: 1, kort: 1, riktning: null, fran: SKON, till: SKON, rutor: 61, bilderPerSekund: 30,
  bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 }, genomskinlighet: 'mask', handbyte: null, slappruta: 40,
  film: `filmklipp/${namn}/film.webm`, spar: `filmklipp/${namn}/spar.json`, tagning: 'tagningen', ...falt,
});
const [A, B] = [filmen('a'), filmen('b')];
/** Kortet syns i handen från ruta 2 till släppet. */
const sparet = (antal: number): Kortspar => ({
  form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: Array.from({ length: antal }, (_, r) => (r < 2 || r > 40 ? null : [[r, 0, 0], [r, 0, 0], [r, 0, 0], [r, 0, 0]])) }],
});

const lugn = async (): Promise<void> => {
  for (let varv = 0; varv < 8; varv++) await new Promise(setImmediate);
};
type Svar = (signal: AbortSignal) => Response | Promise<Response>;
const HANGER: Svar = (signal) => new Promise((_, neka) => signal.addEventListener('abort', () => neka(signal.reason as Error)));
type Fel = {
  /** Ett svar per väg, annars rätt fil. Byts under provet. */
  svar?: Record<string, Svar>;
  /** Hur 3D-koden går att hämta, försök för försök. */
  ladda?: (boolean | 'hanger')[];
  /** Vad huvudet gör med filmen: nekar den, visar aldrig en bild, eller står still från en ruta. */
  huvud?: 'nekar' | 'hanger' | number;
  /** Bordet går inte att hämta. */
  utanBord?: boolean;
};

function rigga(fel: Fel = {}) {
  let nu = 0;
  const ko = new Set<{ vid: number; gor: () => void }>();
  const efter = (ms: number, gor: () => void): (() => void) => {
    const min = { vid: nu + ms, gor };
    ko.add(min);
    return () => void ko.delete(min);
  };
  const ga = async (ms: number): Promise<void> => {
    const slut = nu + ms;
    for (;;) {
      await lugn();
      const nasta = [...ko].filter(({ vid }) => vid <= slut).toSorted((a, b) => a.vid - b.vid)[0];
      if (!nasta) break;
      ko.delete(nasta);
      nu = Math.max(nu, nasta.vid);
      nasta.gor();
    }
    nu = slut;
  };

  const svar = fel.svar ?? {};
  const hamtat: string[] = [];
  const avbrutna: string[] = [];
  const lagen: Filmlage[] = [];
  /** Det som händer på skärmen, i ordning: korten på bordet, filmens bilder och läget. */
  const hande: string[] = [];
  const bord: { bild: Bordsbild } = { bild: { kort: [] } };
  const scener: { val: Uppspelarval; stangd: boolean }[] = [];
  let laddningar = 0;
  let rutan = 0;
  const lagg = (bild: Bordsbild): void => {
    bord.bild = bild;
  };
  /** Filmens kö i kort form: den frågar huvudet, och när det står still räknar klockan rutorna. */
  const film: Uppspelare['film'] = (val) => {
    const huvud = val.huvud();
    val.huvud();
    const { klipp, sista } = val.led[0]!;
    let av = (): void => {};
    const visa = (ruta: number, syns: boolean): void => {
      if (syns) hande.push(`bild ${ruta}`);
      lagg(val.kort(0, ruta, syns));
    };
    const spela = (ruta: number): void => {
      rutan = Math.min(ruta, typeof fel.huvud === 'number' ? fel.huvud : sista);
      visa(ruta, huvud.ruta() === ruta);
      if (ruta === sista) return val.klar?.();
      av = efter(200, () => spela(Math.min(ruta + 6, sista)));
    };
    return {
      redo: Promise.resolve(huvud.ladda(klipp, 0)).then(() => visa(0, true), () => visa(0, false)),
      spela: () => spela(0), stall: async () => {}, stang: () => av(),
    };
  };
  const scen = skapaFilmscen(
    {} as HTMLCanvasElement,
    { filer: FILER, bordsfil: '/filer/bord.glb', bord: BORDEN[0]!, sko: SKOR[0]!, slask: SLASKAR[0]! },
    (lage) => {
      lagen.push(lage);
      hande.push(lage.slag);
    },
    {
      efter,
      async hamta(adress, val) {
        const vag = String(adress).slice(FILER.length + 1);
        assert.equal(String(adress), `${FILER}/${vag}`);
        hamtat.push(vag);
        val!.signal!.addEventListener('abort', () => avbrutna.push(vag));
        return svar[vag]?.(val!.signal!) ?? (vag.endsWith('.json') ? Response.json(sparet(61)) : new Response(vag));
      },
      async ladda() {
        const gar = fel.ladda?.[laddningar++] ?? true;
        if (gar === 'hanger') await new Promise(() => {});
        if (!gar) throw new Error('Loading chunk failed');
        return {
          skapaFilmdealer,
          videohuvud: (urMinnet) => ({
            bild: null,
            async ladda({ adress }) {
              if (fel.huvud === 'nekar') throw new Error('Filmen går inte att läsa.');
              if (fel.huvud === 'hanger') await new Promise(() => {});
              assert.equal(await (await urMinnet!(adress, AbortSignal.timeout(1000))).text(), adress);
            },
            ruta: () => rutan, spela() {}, stanna() {}, slapp() {},
          }) as Filmhuvud,
          skapaUppspelare(val) {
            const denna = { val, stangd: false };
            scener.push(denna);
            return {
              klar: fel.utanBord ? Promise.reject(new Error('Bordets 3D-fil gick inte att hämta.')) : Promise.resolve(),
              bytTillbehor() {}, film, lagg, stang: () => void (denna.stangd = true),
            } as Partial<Uppspelare> as Uppspelare;
          },
        };
      },
    },
  );
  const korten = (): string => bord.bild.kort.map(({ id }) => id).join(' ');
  return { scen, svar, fel, hamtat, avbrutna, lagen, hande, bord, korten, scener, ga, ko, laddningar: () => laddningar };
}
const felet = (fel: Exclude<Filmfel, 'bordet'>): Filmlage => ({ slag: 'fel', fel, mening: ord.filmfel[fel] });

test('inget hämtas före första trycket, den första bilden syns innan filmen går, och en gång till hämtar inget', async () => {
  const r = rigga();
  await lugn();
  assert.deepEqual([r.hamtat, r.laddningar(), r.lagen, r.scener], [[], 0, [], []]);

  await r.scen.spela(ETTAN, A);
  assert.deepEqual(r.hamtat.toSorted(), [A.film, A.spar]);
  assert.deepEqual([r.hande, r.korten()], [['hamtar', 'bild 0', 'spelar'], '']);
  await r.ga(3000);
  assert.deepEqual([r.lagen.map(({ slag }) => slag), r.hande.at(-2), r.korten()], [['hamtar', 'spelar', 'klar'], 'bild 60', 'P2H1C1']);
  // Studion som bakgrund: mot det gröna hade en dålig kant inte synts.
  assert.deepEqual(r.scener.map(({ val: { scen } }) => [scen.bakgrund, scen.dealer]), [[{ slag: 'studio' }, { slag: 'stillbild' }]]);

  await r.scen.spela(ETTAN, A);
  await r.ga(3000);
  assert.deepEqual([r.hamtat.length, r.scener.length, r.lagen.at(-1)?.slag], [2, 1, 'klar']);
  await r.scen.spela(ETTAN, B);
  assert.deepEqual([r.hamtat.slice(2).toSorted(), r.scener.length], [[B.film, B.spar], 1]);
});

test('en film som saknas, är trasig eller inte svarar får var sin mening, och nästa tryck går i samma scen', async () => {
  const nej: Svar = () => new Response('nej', { status: 404 });
  const FALL: readonly (readonly [string, Exclude<Filmfel, 'bordet'>, Record<string, Svar>])[] = [
    ['filmen är borta', 'saknas', { [A.film]: nej }],
    ['spåret är borta', 'saknas', { [A.spar!]: nej }],
    ['filmen är tom', 'trasig', { [A.film]: () => new Response('') }],
    ['spåret är trasigt', 'trasig', { [A.spar!]: () => new Response('{"form":1,') }],
    ['spåret hör till en annan film', 'trasig', { [A.spar!]: () => Response.json(sparet(62)) }],
    ['lagret svarar fel', 'sen', { [A.film]: () => new Response('fel', { status: 500 }) }],
    ['nätet är borta', 'sen', { [A.film]: () => Promise.reject(new Error('nätet')) }],
  ];
  for (const [namn, fel, svar] of FALL) {
    const r = rigga({ svar });
    await r.scen.spela(ETTAN, A);
    assert.deepEqual(r.lagen, [{ slag: 'hamtar' }, felet(fel)], namn);
    for (const vag of Object.keys(svar)) delete r.svar[vag];
    await r.scen.spela(ETTAN, A);
    await r.ga(3000);
    assert.deepEqual([r.lagen.at(-1), r.scener.length, r.korten()], [{ slag: 'klar' }, 1, 'P2H1C1'], namn);
  }
  const meningarna = Object.values(ord.filmfel);
  assert.equal(new Set(meningarna).size, 4);
  assert.ok(meningarna.every((mening) => mening.length > 0));
});

test('en film som hänger ger ett fel efter 20 sekunder, hämtningen avbryts, och nästa tryck går', async () => {
  for (const vag of [A.film, A.spar!]) {
    const r = rigga({ svar: { [vag]: HANGER } });
    const forsta = r.scen.spela(ETTAN, A);
    await r.ga(19_999);
    assert.deepEqual(r.lagen, [{ slag: 'hamtar' }], vag);
    await r.ga(1);
    assert.deepEqual([r.lagen.at(-1), r.avbrutna.includes(vag), r.ko.size], [felet('sen'), true, 0], vag);
    await forsta;
    delete r.svar[vag];
    await r.scen.spela(ETTAN, A);
    assert.equal(r.lagen.at(-1)?.slag, 'spelar', vag);
  }
});

test('en film som inte går att visa sägs vara trasig eller för sen, aldrig klar, och bordet spelar inget', async () => {
  const nekar = rigga({ huvud: 'nekar' });
  await nekar.scen.spela(ETTAN, A);
  assert.deepEqual([nekar.lagen.at(-1), nekar.korten()], [felet('trasig'), '']);
  const hanger = rigga({ huvud: 'hanger' });
  const forsta = hanger.scen.spela(ETTAN, A);
  await hanger.ga(20_000);
  assert.deepEqual([hanger.lagen.at(-1), hanger.korten()], [felet('sen'), '']);
  await forsta;
  for (const r of [nekar, hanger]) {
    r.fel.huvud = undefined;
    await r.scen.spela(ETTAN, A);
    await r.ga(3000);
    assert.deepEqual([r.lagen.at(-1)?.slag, r.korten()], ['klar', 'P2H1C1']);
  }
});

test('en film som stannar halvvägs sägs ha stannat, men den som bara hoppar över de sista bilderna är klar', async () => {
  for (const [stannar, slut] of [[0, felet('stannade')], [30, felet('stannade')], [44, felet('stannade')], [45, { slag: 'klar' }], [60, { slag: 'klar' }]] as const) {
    const r = rigga({ huvud: stannar });
    await r.scen.spela(ETTAN, A);
    await r.ga(20_000);
    // Kortet ligger där rutan på kartan säger, vad filmen än gjorde.
    assert.deepEqual([r.lagen.at(-1), r.korten()], [slut, 'P2H1C1'], `ruta ${stannar}`);
  }
});

test('korten kommer ur rutan på kartan: det som redan låg ligger från första bilden, och klippets egna uppgifter ändrar inget', async () => {
  // Uppgifterna på filmen säger plats 5. Rutan på kartan säger plats 2, kort 2.
  const r = rigga();
  await r.scen.spela(TVAAN, filmen('c', { plats: 5, kort: 1 }));
  assert.equal(r.korten(), 'P2H1C1');
  await r.ga(3000);
  assert.equal(r.korten(), 'P2H1C1 P2H1C2');
  // Ett klipp utan spår spelas också. Då syns inget kort i handen.
  await r.scen.spela(ETTAN, filmen('d', { spar: null }));
  assert.deepEqual([r.hamtat.at(-1), r.korten(), r.bord.bild.losa], ['filmklipp/d/film.webm', '', undefined]);
});

test('det senaste trycket gäller, och den förra hämtningen avbryts', async () => {
  const r = rigga({ svar: { [A.film]: HANGER } });
  const langsam = r.scen.spela(ETTAN, A);
  await lugn();
  await r.scen.spela(TVAAN, B);
  await langsam;
  assert.ok(r.avbrutna.includes(A.film));
  await r.ga(30_000);
  assert.deepEqual([r.lagen.map(({ slag }) => slag), r.korten(), r.scener.length], [['hamtar', 'hamtar', 'spelar', 'klar'], 'P2H1C1 P2H1C2', 1]);

  // Ett nytt tryck mitt i filmen: den förra säger aldrig att den är klar.
  await r.scen.spela(ETTAN, B);
  await r.ga(500);
  await r.scen.spela(TVAAN, B);
  await r.ga(3000);
  assert.deepEqual(r.lagen.slice(4).map(({ slag }) => slag), ['hamtar', 'spelar', 'hamtar', 'spelar', 'klar']);
});

test('utan 3D-koden, utan bordet eller med tappad grafik blir läget ett fel om bordet, och nästa försök börjar om', async () => {
  for (const fel of [{ ladda: [false] }, { ladda: ['hanger'] }, { utanBord: true }] satisfies Fel[]) {
    const r = rigga(fel);
    const forsta = r.scen.spela(ETTAN, A);
    await r.ga(30_000);
    const lage = r.lagen.at(-1)!;
    assert.ok(lage.slag === 'fel' && lage.fel === 'bordet' && lage.mening.length > 0, JSON.stringify([fel, lage]));
    await forsta;
    r.fel.utanBord = false;
    await r.scen.spela(ETTAN, A);
    assert.equal(r.lagen.at(-1)?.slag, 'spelar');
  }
  const r = rigga();
  await r.scen.spela(ETTAN, A);
  r.scener[0]!.val.fel('Bilden tappades.');
  assert.deepEqual([r.lagen.at(-1), r.scener[0]!.stangd], [{ slag: 'fel', fel: 'bordet', mening: 'Bilden tappades.' }, true]);
  await r.ga(10_000);
  assert.equal(r.lagen.at(-1)?.slag, 'fel');
  await r.scen.spela(ETTAN, A);
  assert.deepEqual([r.lagen.at(-1)?.slag, r.scener.length], ['spelar', 2]);
});

test('en stängd scen börjar inget, och det som kommer sent ändrar inget', async () => {
  const r = rigga({ svar: { [A.film]: HANGER } });
  const forsta = r.scen.spela(ETTAN, A);
  await lugn();
  r.scen.stang();
  await forsta;
  await r.scen.spela(ETTAN, B);
  await r.ga(30_000);
  assert.deepEqual([r.lagen, r.hamtat.length, r.scener.every(({ stangd }) => stangd), r.ko.size], [[{ slag: 'hamtar' }], 2, true, 0]);
});
