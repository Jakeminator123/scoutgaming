// Webbläsarproven av film med mask, bilden överst och masken under: node verktyg/prov.ts prov/klick
// Det första provet tar provsidans egen ritade film. De andra skickar egna påhittade huvuden till scenens film().
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Bordsbild, Filmhuvud, Uppspelare } from '@scout/visning-scen3d';
import type { Filmsida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { formen } from '../../sida/ritad-film.ts';
import type { Duk } from '../../sida/webbtyper.ts';
import { oppnaSida } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Filmsida & Pick<Uppspelare, 'film'>> } };
type Farg = readonly [number, number, number];
type Par = readonly [x: number, y: number];
type Ruta = { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };

const server = await startaProvsida();
after(() => server.stang());
const { sida, fel, stang } = await oppnaSida(`${server.adress}/?scen=paketfilmen&genomskinlighet=mask`);
after(stang);
await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));

const { ringar, yta, start } = await sida.evaluate(async () => {
  const scen = await (globalThis as unknown as Sidan).provsida.klar;
  const { document } = globalThis as unknown as { document: { getElementById(id: string): { clientWidth: number; clientHeight: number } } };
  const { clientWidth, clientHeight } = document.getElementById('yta');
  let platser: Parameters<Parameters<Filmsida['vidPlatser']>[0]>[0] = [];
  scen.vidPlatser((nu) => void (platser = nu))();
  return { ringar: platser, yta: [clientWidth, clientHeight] as const, start: scen.plan.led[0]! };
});

const { bredd: BREDD, hojd: HOJD } = MATT.kamera.bild;
/** En punkt i kamerans bild, som andel av ytan. Ring 1 och 7 säger hur kamerans bild ligger på ytan. */
const paYtan = ({ x, y }: { readonly x: number; readonly y: number }): Par => {
  const [ett, sju] = [ringar.find(({ plats }) => plats === 1)!, ringar.find(({ plats }) => plats === 7)!];
  const [forsta, sista] = [MATT.ringar.mitt[0]!, MATT.ringar.mitt[6]!].map((ring) => tillBild(ring, MATT.kamera)!);
  const skala = (ett.x - sju.x) / (forsta!.x - sista!.x);
  return [(ett.x + (x - forsta!.x) * skala) / yta[0], (ett.y + (y - forsta!.y) * skala) / yta[1]];
};
/** En punkt i andelar av en ruta i kamerans bild. */
const iRutan = (ruta: Ruta, x: number, y: number): Par => paYtan({ x: ruta.x + x * ruta.bredd - 0.5, y: ruta.y + y * ruta.hojd - 0.5 });
const HELA: Ruta = { x: 0, y: 0, bredd: BREDD, hojd: HOJD };

const arPapper = ([r, g, b]: Farg): boolean => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
const lika = (a: Farg, b: Farg, hogst: number): boolean => a.every((del, i) => Math.abs(del - b[i]!) <= hogst);

test('bakgrunden syns där masken är svart, och formen täcker där den är vit', async () => {
  const { x, y, bredd, hojd } = formen(start.forsta + 1);
  const svart = [iRutan(HELA, 0.05, 0.1), iRutan(HELA, 0.9, 0.1), iRutan(HELA, 0.5, 0.75)];
  // Mitten, och nära två av formens hörn: ligger masken fel mot bilden syns det där.
  const vitt = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.9]].map(([a, b]) => iRutan(HELA, x + a! * bredd, y + b! * hojd));
  const { med, utan } = await sida.evaluate(async ({ punkter, ruta }) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    const farger = () => punkter.map(([px, py]) => scen.farg(px, py));
    await scen.stall(ruta);
    const forst = farger();
    scen.lagg({ kort: [] });
    return { med: forst, utan: farger() };
  }, { punkter: [...svart, ...vitt], ruta: 1 });
  for (const i of svart.keys()) assert.ok(lika(med[i]!, utan[i]!, 2), `punkt ${i}: ${med[i]} i stället för ${utan[i]}`);
  for (let i = svart.length; i < med.length; i++) {
    assert.ok(lika(med[i]!, [205, 190, 200], 3), `formen är ${med[i]} i punkt ${i}`);
    assert.ok(!lika(utan[i]!, [205, 190, 200], 12), 'formen syns bara med film');
  }
});

const FARG: Farg = [230, 210, 190];
/** Filmen är liten, så att en av dess punkter är flera på skärmen. */
const FILMEN = { bredd: 64, hojd: 36 };
/** Kortet läggs i den här rutan, som ingen av de två trasiga filmerna når. */
const LANDAR = 8;
const KORTET: Bordsbild = { kort: [{ id: 'P2H1C1', motiv: { r: 'K', s: '♠' } }] };
const kortet = ((): Par => {
  const [nv, nh, , bv] = kortHorn(kortplats('P2H1C1')) as [Punkt, Punkt, Punkt, Punkt];
  const punkt = [0, 1, 2].map((axel) => nv[axel]! + (nh[axel]! - nv[axel]! + bv[axel]! - nv[axel]!) * 0.15);
  return paYtan(tillBild(punkt as unknown as Punkt, MATT.kamera)!);
})();

/**
 * Spelar en film med mask och läser punkterna, och sedan samma punkter på det tomma bordet. Hela bilden har färgen, också där
 * masken är svart, så att allt som läcker över skarven syns. `vitt` är maskens vita del, i filmens punkter.
 *
 * `hel` stannar på första rutan. `aldrig` nekar filmen utan att ha visat något, som `videohuvud` gör när tiden är ute.
 * `fastnar` visar tre rutor till och sedan inga fler.
 */
const medFilm = (lage: 'hel' | 'aldrig' | 'fastnar', utsnitt: Ruta, vitt: Ruta, punkter: readonly Par[]) =>
  sida.evaluate(
    async ({ lage: laget, utsnitt: plats, vitt: del, punkter: alla, film: matt, farg, landar, bilden }) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      const { document } = globalThis as unknown as { document: { createElement(namn: 'canvas'): Duk } };
      const huvud = (): Filmhuvud => {
        const duk = document.createElement('canvas');
        [duk.width, duk.height] = [matt.bredd, 2 * matt.hojd];
        const pensel = duk.getContext('2d', { willReadFrequently: true })!;
        let nu: number | null = null;
        let sista = 0;
        let gar = false;
        return {
          bild: duk,
          ladda(_, ruta) {
            if (laget === 'aldrig') return new Promise((_klart, neka) => setTimeout(() => neka(new Error('Filmen kom aldrig.')), 200));
            pensel.fillStyle = `rgb(${farg.join()})`;
            pensel.fillRect(0, 0, matt.bredd, matt.hojd);
            pensel.fillStyle = 'black';
            pensel.fillRect(0, matt.hojd, matt.bredd, matt.hojd);
            pensel.fillStyle = 'white';
            pensel.fillRect(del.x, matt.hojd + del.y, del.bredd, del.hojd);
            nu = ruta;
            sista = ruta + 3;
          },
          spela: () => void (gar = true),
          stanna: () => void (gar = false),
          ruta() {
            if (gar && nu !== null && nu < sista) nu++;
            return nu;
          },
          slapp() {},
        };
      };
      const farger = () => alla.map(([x, y]) => scen.farg(x, y));
      const tomt: Bordsbild = { kort: [] };
      scen.lagg(tomt);
      const klipp = { adress: `/pahittad-${laget}.mp4`, bilderPerSekund: 24, bild: matt, utsnitt: plats, genomskinlighet: 'mask' as const };
      const rutor: number[] = [];
      let vidSlutet = (): void => {};
      const slutet = new Promise<void>((klart, neka) => {
        vidSlutet = klart;
        setTimeout(() => neka(new Error(`Rundan stannade i ruta ${rutor.at(-1)}.`)), 45_000);
      });
      slutet.catch(() => {});
      const film = scen.film({
        led: [{ klipp, forsta: 0, sista: landar + 4 }],
        huvud,
        kort(_, ruta) {
          rutor.push(ruta);
          return ruta < landar ? tomt : bilden;
        },
        klar: () => vidSlutet(),
      });
      await film.redo;
      const forst = farger();
      if (laget !== 'hel') {
        film.spela();
        await slutet;
      }
      const sist = farger();
      film.stang();
      scen.lagg(tomt);
      return { forst, sist, utan: farger(), rutor };
    },
    { lage, utsnitt, vitt, punkter, film: FILMEN, farg: FARG, landar: LANDAR, bilden: KORTET },
  );

test('ingen rand syns där bilden möter masken i filmen', async () => {
  // Mitt i bilden, så att alla kanter är på skärmen. Formen står på bildens nederkant, och masken är svart i överkanten.
  const utsnitt: Ruta = { x: 0.25 * BREDD, y: 0.05 * HOJD, bredd: 0.5 * BREDD, hojd: 0.5 * HOJD };
  const { bredd, hojd } = FILMEN;
  // En tiondel av en filmpunkt in från kanten. Där hade en blandning över skarven varit som störst.
  const kant = 0.1 / hojd;
  const langs = [0.1, 0.5, 0.9];
  const punkter = [...langs.map((x) => iRutan(utsnitt, x, kant)), ...langs.map((x) => iRutan(utsnitt, x, 1 - kant))];
  const { forst, utan } = await medFilm('hel', utsnitt, { x: 0, y: hojd - 12, bredd, hojd: 12 }, punkter);
  for (const [i, sedd] of forst.entries()) {
    const vantad = i < langs.length ? utan[i]! : FARG;
    assert.ok(lika(sedd, vantad, 3), `${i < langs.length ? 'överkanten' : 'nederkanten'}, punkt ${i}: ${sedd} i stället för ${vantad}`);
    assert.ok(!lika(utan[i]!, FARG, 30), `bordet är ${utan[i]} i punkt ${i} och går inte att skilja från filmen`);
  }
});

/** Formen i de två trasiga filmerna, i filmens punkter, och en punkt mitt i den. */
const FORMEN: Ruta = { x: 20, y: 2, bredd: 12, hojd: 12 };
const I_FORMEN = iRutan(HELA, 26 / FILMEN.bredd, 8 / FILMEN.hojd);

test('en film med mask vars första bild aldrig kommer: kortet ligger ändå på sin plats', async () => {
  const { forst, sist, utan, rutor } = await medFilm('aldrig', HELA, FORMEN, [kortet, I_FORMEN]);
  assert.ok(!arPapper(forst[0]!) && arPapper(sist[0]!), `Platsen går från ${forst[0]} till ${sist[0]}`);
  assert.ok(lika(sist[1]!, utan[1]!, 2), `ingen film syns: ${sist[1]} i stället för ${utan[1]}`);
  assert.ok(rutor.includes(LANDAR) && rutor.at(-1) === LANDAR + 4, `rutorna är ${rutor}`);
});

test('en film med mask som stannar mitt i: bilden står kvar, och kortet ligger ändå på sin plats', async () => {
  const { forst, sist, utan, rutor } = await medFilm('fastnar', HELA, FORMEN, [kortet, I_FORMEN]);
  assert.ok(!arPapper(forst[0]!) && arPapper(sist[0]!), `Platsen går från ${forst[0]} till ${sist[0]}`);
  assert.ok(lika(sist[1]!, FARG, 3) && !lika(utan[1]!, FARG, 30), `formen är ${sist[1]}, och bordet under ${utan[1]}`);
  assert.ok(rutor.includes(LANDAR) && rutor.at(-1) === LANDAR + 4, `rutorna är ${rutor}`);
  assert.deepEqual(fel, []);
});
