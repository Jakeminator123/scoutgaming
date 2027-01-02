// Dealerns hantverk: tar kort ur skon, lägger, vänder, samlar in och betalar. Känner inga regler: den som spelar säger vad som ska
// ligga var. Allt går i tur och ordning, och `avbryt` stoppar det som pågår.
import { skomynning, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { Object3D, Vector3 } from 'three';
import { klamp, mjuk } from '../rum/tal.ts';
import type { Dealer, Kort, Kortdel, Kortet, Kortlage, Markdel, Punkt, Sida } from '../typer.ts';
import { BRICKAN, MIN_HOG } from './platser.ts';

/** Kastas i det som väntar när rundan avbryts. Fånga den med `tyst`. */
export class Avbruten extends Error {
  constructor() {
    super('Given avbröts.');
  }
}

/** Sväljer ett avbrott och låter andra fel gå vidare. */
export const tyst = (fel: unknown): void => {
  if (!(fel instanceof Avbruten)) throw fel;
};

export type Giv = {
  /** Tempot, 1 är en lugn dealer. */
  fart: number;
  /** Ett kort ur skon till platsen. null läggs med baksidan upp. Klart när kortet ligger, men handen är fri tidigare. */
  dela(lage: Kortlage, kort: Kort | null): Promise<Kortet>;
  /** Vänder ett kort som ligger på bordet. */
  vand(kortet: Kortet, kort: Kort): Promise<void>;
  /** Öppen hand mot platsen: din tur. */
  bjudIn(mot: Punkt): Promise<void>;
  /** Insatsen läggs av spelaren, från bildens nederkant. */
  satsa(stapel: string, belopp: number, mitt: Punkt): Promise<void>;
  /** Dealern tar ur brickan och lägger på platsen. */
  betala(stapel: string, belopp: number, mitt: Punkt): Promise<void>;
  /** Staplarna går till dealern eller till spelaren. */
  hamta(staplar: readonly string[], till: 'dealern' | 'spelaren'): Promise<void>;
  /** Alla kort samlas in, och bordet är tomt. */
  samla(): Promise<void>;
  /** Båda händerna tillbaka. */
  vila(): Promise<void>;
  /** Väntar i scenens tid. */
  vanta(sekunder: number): Promise<void>;
  /** Stoppar allt som pågår. Det som väntar får `Avbruten`. Med `stada` är bordet tomt efteråt. */
  avbryt(stada?: boolean): void;
  readonly upptagen: boolean;
  tick(dt: number): void;
};

/** Så långt från axeln når en hand utan att dealern lutar sig onaturligt. Resten av vägen glider kortet. */
const RACKVIDD = 0.66;
/** Så långt glider ett kort rakt ut ur skon innan det följer handen. Kortare, och överkanten skulle gå genom skons framsida. */
const UTDRAG = 0.058;
const AXEL = { vanster: [0.175, 0.27, -1.7], hoger: [-0.175, 0.27, -1.7] } as const satisfies Record<Sida, Punkt>;

function inomRackhall(sida: Sida, mal: Punkt, over: number): Punkt {
  const fran = AXEL[sida];
  const v = [mal[0] - fran[0], mal[1] + over - fran[1], mal[2] - fran[2]] as const;
  const langd = Math.hypot(...v);
  const k = Math.min(1, RACKVIDD / langd);
  // Handen stannar ovanför filten, också när den inte når fram.
  return [fran[0] + v[0] * k, Math.max(0.012, fran[1] + v[1] * k), fran[2] + v[2] * k];
}

export function skapaGiv({ dealer, kort, marker }: { dealer: Dealer; kort: Kortdel; marker: Markdel }): Giv {
  const { mitt: skon, ut } = skomynning(MATT);
  const slask = slaskmitt(MATT).mitt;
  const utat = new Vector3(...ut);
  /** Kortet som handen drar ur skon. `tog` är där handen höll när den tog det. */
  let hallet: { readonly kortet: Kortet; readonly sida: Sida; readonly tog: Vector3 } | null = null;
  const greppet = new Object3D();
  /** Där kortet låg i skon. */
  const fran = new Object3D();
  let omgang = 0;
  let tur: Promise<unknown> = Promise.resolve();
  let antal = 0;
  const klockor = new Set<{ kvar: number; klar: () => void }>();

  /** Kör när det förra är klart. Varje steg frågar `kvar` om rundan fortfarande gäller. */
  function iTur<T>(gor: (kvar: () => void) => Promise<T>): Promise<T> {
    const min = omgang;
    const kvar = (): void => {
      if (min !== omgang) throw new Avbruten();
    };
    antal++;
    const svar = tur.then(() => {
      kvar();
      return gor(kvar);
    });
    tur = svar.then(() => undefined, () => undefined).finally(() => void antal--);
    return svar;
  }

  const giv: Giv = {
    fart: 1,
    get upptagen() {
      return antal > 0;
    },
    async dela(lage, motiv) {
      const { kortet, landar } = await iTur(async (kvar) => {
        const nytt = kort.nytt(motiv);
        dealer.se(skon);
        await dealer.hand('vanster', { punkt: [skon[0] - 0.01, skon[1] + 0.006, skon[2] + 0.01], grepp: 'nyp' }, 0.24 / giv.fart);
        kvar();
        nytt.objekt.visible = true;
        fran.position.copy(nytt.objekt.position);
        fran.quaternion.copy(nytt.objekt.quaternion);
        dealer.grepp('vanster', greppet);
        hallet = { kortet: nytt, sida: 'vanster', tog: greppet.position.clone() };
        dealer.se(lage.mitt);
        await dealer.hand('vanster', { punkt: inomRackhall('vanster', lage.mitt, 0.03), grepp: 'nyp' }, 0.4 / giv.fart);
        kvar();
        hallet = null;
        // Landningen väntar ingen på här: handen hämtar nästa kort medan det här glider fram.
        return { kortet: nytt, landar: nytt.till(lage, { sekunder: 0.36 / giv.fart, upp: motiv ? 'fram' : 'bak', lyft: 0.012 }) };
      });
      await landar;
      return kortet;
    },
    vand: (kortet, motiv) =>
      iTur(async (kvar) => {
        const { x, z } = kortet.objekt.position;
        const sida: Sida = x < -0.05 ? 'hoger' : 'vanster';
        dealer.se([x, 0, z]);
        await dealer.hand(sida, { punkt: inomRackhall(sida, [x + (sida === 'vanster' ? 0.03 : -0.03), 0.008, z - 0.03], 0), grepp: 'nyp' }, 0.3 / giv.fart);
        kvar();
        kortet.motiv(motiv);
        void dealer.hand(sida, { punkt: [x, 0.055, z - 0.045], grepp: 'nyp' }, 0.22 / giv.fart);
        await kortet.vand(0.42 / giv.fart);
        kvar();
      }),
    bjudIn: (mot) =>
      iTur(async () => {
        dealer.se(null);
        void dealer.hand('vanster', { punkt: [0.2, 0.02, -1.42], grepp: 'vila' }, 0.4 / giv.fart);
        await dealer.hand('hoger', { punkt: inomRackhall('hoger', [mot[0] - 0.12, 0.05, mot[2] - 0.22], 0), grepp: 'oppen' }, 0.5 / giv.fart);
      }),
    satsa: (stapel, belopp, mitt) => marker.lagg(stapel, belopp, mitt, { fran: MIN_HOG, sekunder: 0.45 }),
    betala: (stapel, belopp, mitt) =>
      iTur(async (kvar) => {
        dealer.se(BRICKAN);
        await dealer.hand('hoger', { punkt: [BRICKAN[0] - 0.02, 0.03, BRICKAN[2] + 0.01], grepp: 'nyp' }, 0.3 / giv.fart);
        kvar();
        dealer.se(mitt);
        void dealer.hand('hoger', { punkt: inomRackhall('hoger', mitt, 0.03), grepp: 'nyp' }, 0.45 / giv.fart);
        await marker.lagg(stapel, belopp, mitt, { fran: BRICKAN, sekunder: 0.5 / giv.fart });
        kvar();
      }),
    hamta: (staplar, till) =>
      iTur(async () => {
        const mal = till === 'dealern' ? BRICKAN : MIN_HOG;
        if (till === 'dealern' && staplar.length) void dealer.hand('hoger', { punkt: inomRackhall('hoger', [0, 0, -1.2], 0.02), grepp: 'platt' }, 0.3 / giv.fart);
        await Promise.all(staplar.map((stapel) => marker.flytta(stapel, mal, { sekunder: 0.55 / giv.fart, bort: true })));
      }),
    samla: () =>
      iTur(async (kvar) => {
        dealer.se([0, 0, -1.25]);
        await dealer.hand('hoger', { punkt: [0.06, 0.012, -1.3], grepp: 'platt' }, 0.32 / giv.fart);
        kvar();
        const klart = kort.samla(0.62 / giv.fart);
        void dealer.hand('hoger', { punkt: inomRackhall('hoger', [slask[0] + 0.06, 0.06, slask[2] + 0.06], 0), grepp: 'platt' }, 0.5 / giv.fart);
        await klart;
        kvar();
        kort.tom();
      }),
    vila: () =>
      iTur(async () => {
        dealer.se(null);
        await dealer.vila(0.45 / giv.fart);
      }),
    vanta: (sekunder) =>
      iTur((kvar) => new Promise<void>((klar) => void klockor.add({ kvar: sekunder / giv.fart, klar })).then(kvar)),
    avbryt(stada = false) {
      omgang++;
      hallet = null;
      for (const klocka of klockor) klocka.klar();
      klockor.clear();
      if (stada) {
        kort.tom();
        marker.tom();
      }
      void dealer.vila(0.4);
      dealer.se(null);
    },
    tick(dt) {
      for (const klocka of klockor) {
        klocka.kvar -= dt;
        if (klocka.kvar <= 0) {
          klockor.delete(klocka);
          klocka.klar();
        }
      }
      if (!hallet) return;
      // Kortet glider först rakt ut lika långt som handen har gått. När det är fritt från skon rätar det upp sig i handen.
      dealer.grepp(hallet.sida, greppet);
      const { objekt } = hallet.kortet;
      const gatt = greppet.position.distanceTo(hallet.tog);
      const t = mjuk(klamp(gatt / UTDRAG - 1));
      objekt.position.copy(fran.position).addScaledVector(utat, Math.min(gatt, UTDRAG)).lerp(greppet.position, t);
      objekt.quaternion.slerpQuaternions(fran.quaternion, greppet.quaternion, t);
    },
  };
  return giv;
}
