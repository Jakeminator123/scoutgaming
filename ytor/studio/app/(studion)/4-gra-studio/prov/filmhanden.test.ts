// En hel hand med en filmdealer: den riktiga handen, filmhanden och filmdealern mot serverns egna provhänder. Scenens film, hämtningen
// och klockan är påhittade. Ingen riktig tid går.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import type { Dealerklipp } from '@scout/innehall-filmklipp/lagring';
import { provhand, PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import type { Bordsbild, Filmhuvud, Filmval, Uppspelare } from '@scout/visning-scen3d';
import * as scen3d from '@scout/visning-scen3d';
import { filmdealernDelar, filmenSaknas } from '../../../../texter/gra-studio.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { filmrader, skapaFilmhanden } from '../filmhanden.ts';
import { skapaHanden } from '../handen.ts';
import { handrader } from '../handrader.ts';
import type { Handlage } from '../handtyper.ts';

const handen = (id: string) => PROVHANDER.find((en) => en.id === id)!;
/** Vägarna har ett eget snedstreck, som i lagret. */
const FILER = '/lokala-filer/publikt';
const SKON = { namn: 'A2.3', version: '1' } as const;

const klippet = (nr: number, falt: Partial<Dealerklipp>): Dealerklipp => ({
  dealer: 'dealern', handling: 'ge-kort', plats: null, hand: null, kort: null, riktning: null, fran: SKON, till: SKON, rutor: 61, bilderPerSekund: 30,
  bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 }, genomskinlighet: 'mask', handbyte: null, slappruta: 40,
  film: `filmklipp/${nr}/film.mp4`, spar: `filmklipp/${nr}/spar.json`, ...falt,
});
/** Det som filmas av dockan: kort 1 till plats 1 till 4. */
const FYRA = ([1, 2, 3, 4] as const).map((plats) => klippet(plats, { plats, hand: 1, kort: 1 }));
/** En dealer som har film till allt som dockan har en rörelse till. */
const ALLT = handrader(kartunderlag().rutor).map(({ handling, mal, fran, till, rutor }, nr) =>
  klippet(nr, { handling, plats: (mal.plats ?? null) as Dealerklipp['plats'], hand: (mal.hand ?? null) as Dealerklipp['hand'], kort: mal.kort ?? null,
    ...(mal.franHand && { franHand: mal.franHand as NonNullable<Dealerklipp['franHand']> }), riktning: mal.riktning ?? null, fran, till, rutor, slappruta: null }));

test('en filmdealers rad har klippets hela mål, också handen som en delning tar kortet från', () => {
  const malen = (rader: readonly { readonly handling: string; readonly mal: object }[]) => rader.map(({ handling, mal }) => ({ handling, mal }));
  assert.ok(ALLT.some(({ franHand }) => franHand === 1));
  assert.deepEqual(malen(filmrader(ALLT)), malen(handrader(kartunderlag().rutor)));
});

/** Kortet syns i handen från ruta 2 till släppet. */
const sparet = ({ rutor, slappruta }: Dealerklipp): Kortspar => ({
  form: 1, bilderPerSekund: 30,
  drag: [{ nr: 1, rutor: Array.from({ length: rutor }, (_, r) => (r < 2 || r > (slappruta ?? rutor) ? null : [[r, 0, 0], [r, 0, 0], [r, 0, 0], [r, 0, 0]])) }],
});

/** En klocka som bara går när någon väntar på den. */
function skapaKlocka() {
  let nu = 0;
  const ko = new Set<{ vid: number; gor: () => void }>();
  return {
    nu: () => nu,
    vantar: () => ko.size,
    efter(ms: number, gor: () => void) {
      const min = { vid: nu + ms, gor };
      ko.add(min);
      return () => void ko.delete(min);
    },
    async ga(framme: () => boolean) {
      for (let varv = 0; varv < 200_000; varv++) {
        await new Promise(setImmediate);
        if (framme()) return;
        const nasta = [...ko].reduce<{ vid: number; gor: () => void } | null>((a, b) => (!a || b.vid < a.vid ? b : a), null);
        assert.ok(nasta, 'handen står still, och inget väntar på klockan');
        ko.delete(nasta);
        nu = Math.max(nu, nasta.vid);
        nasta.gor();
      }
      assert.fail('handen blev aldrig klar');
    },
  };
}

type Svar = Response | Promise<Response>;
type Fel = {
  /** Serverns svar på en fil, i stället för filen. */
  fil?: (klipp: Dealerklipp, slag: 'film' | 'spar') => Svar | undefined;
  /** Scenen kan inte visa filmen, eller så kommer aldrig en ruta. */
  film?: 'kastar' | 'star-still';
  /** Ingen dealer alls: korten läggs som utan film. */
  utan?: true;
};

/** En öppen scen. Flera dealrar efter varandra kan använda den. */
function skapaScen({ film: hur }: Fel = {}) {
  const klocka = skapaKlocka();
  const bord: { bild: Bordsbild } = { bild: { kort: [] } };
  const filmer: Filmval[] = [];
  /** Korten i dealerns hand, och hur många som ligger då. */
  const ihanden = new Set<string>();
  /** Filmen som syns. Null när ingen gör det. */
  let oppen: { stang(): void } | null = null;
  const lagg = (bild: Bordsbild): void => {
    assert.equal(new Set(bild.kort.map(({ id }) => id)).size, bild.kort.length, 'samma kort ligger två gånger');
    bord.bild = bild;
    for (const { motiv } of bild.losa ?? []) ihanden.add(`${bild.kort.length} ${motiv ? motiv.r + motiv.s : 'baksidan'}`);
  };
  const film: Uppspelare['film'] = (val) => {
    if (hur === 'kastar') throw new Error('Scenen kan inte visa filmen.');
    oppen?.stang();
    filmer.push(val);
    let av = (): void => {};
    let senast: Bordsbild | null = null;
    const visa = (led: number, ruta: number): void => {
      const bild = val.kort(led, ruta);
      if (bild !== senast) lagg((senast = bild));
    };
    const ga = (led: number, ruta: number): void => {
      const ett = val.led[led];
      if (!ett) return val.klar?.();
      visa(led, ruta);
      av = klocka.efter(1000 / 5, () => (ruta < ett.sista ? ga(led, Math.min(ruta + 6, ett.sista)) : ga(led + 1, 1)));
    };
    val.huvud();
    val.huvud();
    const denna = {
      redo: Promise.resolve(),
      spela: () => (hur === 'star-still' ? undefined : ga(0, 0)),
      async stall(led: number, ruta: number) {
        av();
        visa(led, ruta);
      },
      stang() {
        av();
        if (oppen === denna) oppen = null;
      },
    };
    oppen = denna;
    return denna;
  };
  return { klocka, bord, filmer, ihanden, scen: { film, lagg }, syns: () => oppen !== null };
}

function rigga(klippen: readonly Dealerklipp[], fel: Fel = {}, yta = skapaScen(fel)) {
  const { klocka, bord, scen } = yta;
  const lagen: Handlage[] = [];
  const hamtat: string[] = [];
  const huvuden: ((fil: string) => Promise<Blob>)[] = [];
  const steg: number[] = [];
  /** Korten på bordet varje gång ett steg är färdigt. */
  const fardiga: string[] = [];
  const film = skapaFilmhanden(scen, { klipp: klippen, filer: FILER }, {
    efter: klocka.efter,
    hamta: (async (adress: string, { signal }: { signal: AbortSignal }) => {
      hamtat.push(adress);
      const vag = adress.slice(FILER.length + 1);
      const klipp = klippen.find(({ film: fil, spar }) => fil === vag || spar === vag)!;
      const avbrott = new Promise<never>((_, neka) => signal.addEventListener('abort', () => neka(signal.reason)));
      return Promise.race([avbrott, fel.fil?.(klipp, klipp.film === vag ? 'film' : 'spar') ?? (klipp.film === vag ? new Response(vag) : Response.json(sparet(klipp)))]);
    }) as typeof fetch,
    ladda: async () => ({
      ...scen3d,
      videohuvud(hamta) {
        huvuden.push((fil) => hamta!(fil, AbortSignal.timeout(1000)));
        return {} as Filmhuvud;
      },
    }),
  });
  const hand = skapaHanden({
    docka: fel.utan ? async () => null : film.dealer,
    rorelse: film.rorelse, rader: film.rader, lagg: scen.lagg, efter: klocka.efter,
    async steg({ hand: id, steg: nr }) {
      steg.push(nr);
      return provhand({ id, steg: nr, startAt: 1_000_000 });
    },
    ljud: { kort() {}, vand() {}, stang() {} },
    vidLage(lage) {
      if (lage.steg > 0 && lage.steg !== lagen.at(-1)?.steg) {
        fardiga.push(bord.bild.kort.map(({ id, motiv }) => `${id} ${motiv ? motiv.r + motiv.s : 'baksidan'}`).sort().join(', '));
        assert.equal(lage.kort, bord.bild.kort.length, 'läget säger ett annat antal kort än bordet');
      }
      lagen.push(lage);
    },
  });
  const nu = (): Handlage => lagen.at(-1)!;
  const spela = (id: string) => hand.spela(handen(id), { stega: false, halvFart: false, ljud: false, bort: new Set() });
  /** Hela handen: korten efter varje steg, utfallet, och filmerna som valdes. */
  const hel = async (id: string) => {
    fardiga.length = 0;
    spela(id);
    await klocka.ga(() => nu().slag === 'klar');
    return { svar: { kort: [...fardiga], utfall: nu().utfall }, filmer: nu().led.flatMap(({ fil }) => fil ?? []) };
  };
  return { ...yta, film, hand, lagen, hamtat, huvuden, steg, nu, spela, hel };
}

/** Allt som kan hända filmerna. I de tre första väljs de. */
const LAGEN: Readonly<Record<string, Fel>> = {
  hel: {},
  'aldrig en ruta': { film: 'star-still' },
  'vartannat klipp hänger': { fil: ({ film }) => (Number(film.split('/')[1]) % 2 ? new Promise(() => {}) : undefined) },
  'scenen kan inte visa den': { film: 'kastar' },
  'filmen är borta': { fil: (_, slag) => (slag === 'film' ? new Response('nej', { status: 404 }) : undefined) },
  'spåret är borta': { fil: (_, slag) => (slag === 'spar' ? new Response('nej', { status: 404 }) : undefined) },
  'nätet är borta': { fil: () => Promise.reject(new Error('nätet')) },
  'filmen är tom': { fil: (_, slag) => (slag === 'film' ? new Response('') : undefined) },
  'spåret är trasigt': { fil: (_, slag) => (slag === 'spar' ? new Response('{"form":1,') : undefined) },
  'spåret hör till en annan film': { fil: (klipp, slag) => (slag === 'spar' ? Response.json(sparet({ ...klipp, rutor: klipp.rutor + 1 })) : undefined) },
  'spåret har ett halvt hörn': { fil: ({ rutor }, slag) => (slag === 'spar' ? Response.json({ form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: Array(rutor).fill([[0, 0]]) }] }) : undefined) },
  'hämtningen hänger': { fil: () => new Promise(() => {}) },
};

test('filmen hel, borta, trasig eller hängande: alla tolv händer ger samma kort på samma plats och samma utfall som utan film', async () => {
  const facit = new Map<string, unknown>();
  const utan = rigga([], { utan: true });
  for (const { id, antalSteg } of PROVHANDER) {
    const { svar } = await utan.hel(id);
    assert.deepEqual([svar.kort.length, svar.kort.at(-1), svar.utfall.length > 0], [antalSteg, '', true], id);
    facit.set(id, svar);
  }
  for (const [nr, [namn, fel]] of Object.entries(LAGEN).entries()) {
    const r = rigga(ALLT, fel);
    const filmade: string[] = [];
    for (const { id } of PROVHANDER) {
      const { svar, filmer } = await r.hel(id);
      assert.deepEqual(svar, facit.get(id), `${namn}: ${id}`);
      if (filmer.length > 0) filmade.push(id);
    }
    if (nr === 2) assert.ok(filmade.length > 0, namn);
    else assert.deepEqual(filmade, nr < 2 ? PROVHANDER.map(({ id }) => id) : [], namn);
  }
  // Dealern som bara har de fyra första korten.
  const fyra = rigga(FYRA);
  for (const { id } of PROVHANDER) assert.deepEqual((await fyra.hel(id)).svar, facit.get(id), id);
});

test('ett fullt bord: fyra kort i ett enda svep, rätt kort i handen, och varje fil hämtas en gång och spelas ur minnet', async () => {
  const r = rigga(FYRA);
  assert.deepEqual((await r.hel('fullt-bord')).filmer, FYRA.map(({ film }) => film));
  // Kortet i handen är serverns, och det är inte på bordet än.
  assert.deepEqual([...r.ihanden], ['0 10♠', '1 9♠', '2 8♠', '3 7♠']);
  assert.deepEqual(r.filmer.map(({ led }) => led.map(({ klipp: { adress }, forsta, sista }) => [adress, forsta, sista])), [FYRA.map(({ film }) => [film, 0, 60])]);
  assert.deepEqual(r.hamtat.toSorted(), FYRA.flatMap(({ film, spar }) => [`${FILER}/${film}`, `${FILER}/${spar}`]).toSorted());
  // Den sista bilden står kvar när handen är slut, och en hand till hämtar inget.
  assert.equal(r.syns(), true);
  await r.hel('fullt-bord');
  assert.deepEqual([r.hamtat.length, r.filmer.length], [8, 2]);
  for (const huvud of r.huvuden) for (const { film } of FYRA) assert.equal(await (await huvud(film)).text(), film);

  r.film.stang();
  assert.equal(r.syns(), false);
  await assert.rejects(r.huvuden[0]!(FYRA[0]!.film), 'filmerna är kvar i minnet');
});

test('sidan säger vilka kort som har film och att resten läggs ändå, räknat ur klippen, och Fullt bord visar flest', async () => {
  const raden = (klippen: readonly Dealerklipp[]): string => filmdealernDelar(filmrader(klippen), handen('fullt-bord').namn);
  assert.equal(raden(FYRA), 'Dealern har film till det här: Kort 1 till plats 1–4. Andra kort läggs utan film. Du ser flest av dem med handen Fullt bord, under Visa mer.');
  assert.match(raden([...FYRA, klippet(5, { plats: 2, hand: 1, kort: 2 })]), /det här: Kort 1 till plats 1–4 och Kort 2 till plats 2\. Andra/);
  assert.match(raden([klippet(6, { handling: 'svep' })]), /^Dealern har ingen film där ett kort delas\./);

  const fyra = rigga(FYRA);
  const filmade = new Map<string, number>();
  for (const { id } of PROVHANDER) filmade.set(id, (await fyra.hel(id)).filmer.length);
  assert.equal(Math.max(...filmade.values()), filmade.get('fullt-bord'));
  const varningen = async (klippen: readonly Dealerklipp[], fel?: Fel): Promise<string | null> => {
    const r = rigga(klippen, fel);
    await r.hel('vinst');
    return filmenSaknas(r.nu().led);
  };
  assert.match((await varningen(FYRA))!, /^Bara en del av korten har film\./);
  assert.match((await varningen(FYRA, LAGEN['filmen är borta']))!, /^Ingen film visas\./);
  assert.equal(await varningen(ALLT), null);
});

test('ett byte av dealer stoppar handen, mitt i filmen och medan den hämtas, och det som kommer sent ändrar inget', async () => {
  const { svar: facit } = await rigga([], { utan: true }).hel('vinst');
  for (const nar of ['filmen', 'hämtningen', '3D-koden'] as const) {
    const sent: (() => void)[] = [];
    const drojer: Fel = nar === 'hämtningen' ? { fil: (_, slag) => (slag === 'film' ? new Promise((klart) => sent.push(() => klart(new Response('film')))) : undefined) } : {};
    const yta = skapaScen();
    const forra = rigga(FYRA, drojer, yta);
    forra.spela('fullt-bord');
    await yta.klocka.ga(() => (nar === 'filmen' ? yta.bord.bild.kort.length === 2 : nar === 'hämtningen' ? sent.length === 4 : true));
    // Så som dockhallaren.ts gör när valet ändras.
    forra.hand.stoppa();
    forra.film.stang();
    const sagt = forra.lagen.length;
    assert.deepEqual([forra.nu().slag, yta.bord.bild, yta.syns()], ['tom', { kort: [] }, false], nar);

    // Den nya dealern spelar på samma scen, och svaren till den förra kommer nu.
    const ny = rigga(FYRA, {}, yta);
    const hel = ny.hel('vinst');
    for (const svara of sent) svara();
    assert.deepEqual((await hel).svar, facit, nar);
    assert.deepEqual([forra.lagen.length, forra.steg.length <= 1, yta.klocka.vantar()], [sagt, true, 0], nar);
  }
});
