// Ett enda nytt klipp bland dealerns gamla, med den riktiga filmdealern och den riktiga filmkön. Det nya finns, saknas, är trasigt,
// hänger eller kommer efter vakterna. Korten är desamma som före. Huvudena och klockan är påhittade, och skärmen går 60 bilder i sekunden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, KortId } from '@scout/innehall-bord/format';
import { type Filmdealerled, type Filmrorelse, skapaFilmdealer } from '../filmdealer.ts';
import { kravLed, skapaFilmspelare } from '../filmspelare.ts';
import type { Bordsbild, Bordskort, Filmhuvud, Uppspelare } from '../typer.ts';

const BILD = 1000 / 60;
const NYTT = 'ny';
const horn = (x: number): Fyrhorning => [[x, 0, 0], [x, 0, 0], [x, 0, 0], [x, 0, 0]];
/** En sekund. Kortet syns i handen till släppet i ruta 20. */
const filmen = (adress: string): Filmrorelse => ({
  klipp: { adress, bilderPerSekund: 30, bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 }, genomskinlighet: 'mask' },
  rutor: 31, slappruta: 20, spar: Array.from({ length: 31 }, (_, r) => (r >= 2 && r <= 20 ? horn(r / 20) : null)),
});
const VALORER = ['10', '9', '8', '7'] as const;
const led = (nr: number, tidigast: number, film: Filmrorelse | null): Filmdealerled =>
  ({ film, lagger: { id: `P${nr}H1C1` as KortId, motiv: { r: VALORER[nr - 1]!, s: '♠' } }, tar: [], tidigast });
const TIDERNA = [500, 1500, 2500, 3500] as const;
/** Fyra kort i en giv. Kort `plats` är det nya klippets. Null är en film som inte gick att hämta. */
const planen = (plats: number, nya: string | null): readonly Filmdealerled[] =>
  TIDERNA.map((tidigast, i) => led(i + 1, tidigast, i + 1 !== plats ? filmen(`gammal-${i + 1}`) : nya === null ? null : filmen(nya)));

type Hur = { readonly film: string | null; /** Så länge, i ms, dröjer det nya klippets film i huvudet. Infinity kommer aldrig. */ readonly drojer?: number; readonly trasig?: true };
const TILLSTAND: Readonly<Record<string, Hur>> = {
  finns: { film: NYTT },
  saknas: { film: null },
  'är trasig': { film: NYTT, trasig: true },
  hänger: { film: NYTT, drojer: Infinity },
  // Filmens kö väntar 3 sekunder på en film, och filmdealern 7.
  'kommer efter köns vakt': { film: NYTT, drojer: 3500 },
  'kommer efter filmdealerns vakt': { film: NYTT, drojer: 8000 },
};

/** Spelar given till slutet, och låter sedan tiden gå, så att det som kommer sent hinner komma. */
async function giv(plats: number, { film: nya, drojer, trasig }: Hur, paTid: boolean) {
  let nu = 0;
  const ko = new Set<{ vid: number; gor: () => void }>();
  const efter = (ms: number, gor: () => void): (() => void) => {
    const min = { vid: nu + ms, gor };
    if (ms !== Infinity) ko.add(min);
    return () => void ko.delete(min);
  };
  let bord: readonly Bordskort[] = [];
  const lagg = ({ kort }: Bordsbild): void => {
    bord = kort;
  };
  /** Varje ändring som syns på skärmen: korten med sin valör, och när. Innan filmen går visar kön båda huvudena i samma bild. */
  const lagda: { kort: string; vid: number }[] = [];
  const visade = new Set<string>();
  let syns: string | null = null;
  const skarmen = (): void => {
    if (syns !== null) visade.add(syns);
    const nya = bord.map(({ id, motiv }) => `${id} ${motiv!.r}${motiv!.s}`).join(', ');
    if (nya !== (lagda.at(-1)?.kort ?? '')) lagda.push({ kort: nya, vid: nu });
  };
  const huvud = (): Filmhuvud => {
    let [fran, start] = [0, null as number | null];
    const rutan = (): number => (start === null ? fran : fran + Math.floor(((nu - start) * 30) / 1000 + 0.01));
    return {
      bild: null,
      ladda({ adress }, ruta) {
        [fran, start] = [ruta, null];
        if (adress !== NYTT) return undefined;
        if (trasig) return Promise.reject(new Error('trasig'));
        return drojer === undefined ? undefined : new Promise((klart) => void efter(drojer, klart));
      },
      spela: () => void (start = nu),
      stanna: () => void ([fran, start] = [rutan(), null]),
      ruta: rutan,
      slapp() {},
    };
  };
  let tick = (_nu: number): void => {};
  const film: Uppspelare['film'] = (val) => {
    kravLed(val.led);
    let senast: Bordsbild | null = null;
    const spelare = skapaFilmspelare(val.led, [val.huvud(), val.huvud()], {
      framme: () => true,
      visa(nr, ledet, ruta) {
        if (nr !== null) syns = val.led[ledet]!.klipp.adress;
        const bild = val.kort(ledet, ruta, nr !== null);
        if (bild !== senast) lagg((senast = bild));
      },
      klar: () => val.klar?.(),
    });
    tick = spelare.tick;
    return { redo: Promise.resolve(spelare.forbered()), spela: () => spelare.spela(nu), stall: spelare.stall, stang: spelare.stang };
  };
  const dealer = skapaFilmdealer({ scen: { film, lagg }, huvud, efter, nu: () => nu });
  let klara = 0;
  let klarVid = 0;
  dealer.spela(planen(plats, nya), {
    bord: { kort: [] }, paTid,
    klar() {
      klara++;
      klarVid = nu;
    },
  });
  while (nu < 30_000) {
    nu += BILD;
    for (const min of [...ko].toSorted((a, b) => a.vid - b.vid)) if (min.vid <= nu && ko.delete(min)) min.gor();
    tick(nu);
    await new Promise(setImmediate);
    skarmen();
  }
  return { lagda, slut: bord.map(({ id, motiv }) => `${id} ${motiv!.r}`), klara, klarVid, visade, vantar: ko.size };
}

for (const paTid of [false, true]) {
  test(`ett nytt klipp ändrar aldrig ett kort, vad som än händer med dess film: ${paTid ? 'på tid, som vid spelarens bord' : 'i ett svep, som i studion'}`, async () => {
    const fore = await giv(1, { film: 'gammal-1' }, paTid);
    assert.deepEqual([fore.slut, fore.lagda.length, fore.klara], [['P1H1C1 10', 'P2H1C1 9', 'P3H1C1 8', 'P4H1C1 7'], 4, 1]);
    // Det första klippet väntar hela filmen på, och det tredje ställs fram medan filmen går.
    for (const plats of [1, 3]) {
      for (const [namn, hur] of Object.entries(TILLSTAND)) {
        const vad = `kort ${plats}, filmen ${namn}`;
        const efter = await giv(plats, hur, paTid);
        // Korten kan komma flera på en gång när filmen står still, men aldrig i en annan ordning och aldrig någon annanstans.
        const ordning = efter.lagda.map(({ kort }) => fore.lagda.findIndex((ett) => ett.kort === kort));
        assert.ok(ordning.every((ett, i) => ett > (ordning[i - 1] ?? -1)), `${vad}: ${ordning.join()}`);
        assert.deepEqual([efter.slut, efter.klara, efter.vantar], [fore.slut, 1, 0], vad);
        if (namn === 'finns') assert.ok(efter.visade.has(NYTT), vad);
        if (hur.film === null || hur.trasig || hur.drojer === Infinity) assert.ok(!efter.visade.has(NYTT), vad);
        // På tid är det klockan som lägger korten, så där är varje tid densamma.
        if (!paTid) continue;
        assert.equal(efter.lagda.length, 4, vad);
        for (const [i, { vid }] of efter.lagda.entries()) {
          // Ett kort helt utan film läggs när dess led börjar, inte där handen hade släppt det.
          const vantat = hur.film === null && i + 1 === plats ? TIDERNA[i]! : fore.lagda[i]!.vid;
          assert.ok(Math.abs(vid - vantat) <= 2 * BILD, `${vad}: kort ${i + 1} kom vid ${vid} ms, inte ${vantat}`);
        }
        assert.ok(Math.abs(efter.klarVid - fore.klarVid) <= 2 * BILD, `${vad}: klar vid ${efter.klarVid} ms, inte ${fore.klarVid}`);
      }
    }
  });
}
