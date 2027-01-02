// Ett övningsbord med kort: markerna, rundan och det som har hunnit synas. Samma gång för blackjack, baccarat och trekort. Ingen
// React: sidan prenumererar på läget och ritar det.
import {
  angra, bokfor, type Korthandelse, lagg, nyPase, type Pase, type Slump, type Svar, VALORER, webbslump,
} from '@scout/visning-ovningsspel/motor';
import type { Salong } from '@scout/visning-salong';
import { type Hog, type Kortspelet, type Regi, skapaRegi } from './regi.ts';

/** Det som skiljer spelen åt. `Val` är fältet man satsar på, i baccarat. */
export type Spelet<Lage extends { readonly fas: 'spelare' | 'slut' }, Drag extends string, Val extends string> = {
  readonly id: Kortspelet;
  readonly val: Val;
  starta(insats: number, val: Val, slump: Slump): Svar<Lage, Korthandelse>;
  dra?(lage: Lage, drag: Drag): Svar<Lage, Korthandelse>;
  mojliga?(lage: Lage, marker: number): readonly Drag[];
  /** Så många insatser till måste finnas kvar för att kunna spela vidare. Trekort behöver en, annars måste man lägga sig. */
  readonly tillagg?: number;
  /** Hur markerna ligger på bordet. `forsta` är insatsen som rundan började med. */
  hogar(insats: number, forsta: number, val: Val): readonly Hog[];
};

export type Bordslage<Drag extends string = string, Val extends string = string> = {
  readonly pase: Pase;
  /** Markerna var slut, och spelaren har fått nya. */
  readonly pafyllt: boolean;
  /** `satsa`: lägg marker. `delas`: korten är på väg. `val`: spelarens tur. `slut`: rundan är avgjord. */
  readonly fas: 'satsa' | 'delas' | 'val' | 'slut';
  readonly val: Val;
  /** Händelserna som har hunnit synas. Korten och summorna på sidan räknas ur dem. */
  readonly visade: readonly Korthandelse[];
  readonly drag: readonly Drag[];
  /** Vad rundan gav, utöver insatsen. null medan den pågår. */
  readonly netto: number | null;
  readonly utfall: string | null;
};

export type Kortbord<Drag extends string = string, Val extends string = string> = {
  las(): Bordslage<Drag, Val>;
  prenumerera(sag: () => void): () => void;
  /** Den största marker som går att lägga till nu. */
  kvar(): number;
  lagg(varde: number): void;
  angra(): void;
  byt(val: Val): void;
  dela(): Promise<void>;
  dra(drag: Drag): Promise<void>;
  /** Kameran är framme vid bordet. Svaret körs när den går vidare. */
  framme(salong: Salong): () => void;
};

/** Så mycket ligger redan på bordet, så att ett tryck räcker för den första handen. */
const FORSTA_INSATS = 100;

export function skapaKortbord<Lage extends { readonly fas: 'spelare' | 'slut' }, Drag extends string, Val extends string>(
  spel: Spelet<Lage, Drag, Val>,
  { slump = webbslump(), regi = skapaRegi(spel.id) }: { slump?: Slump; regi?: Regi } = {},
): Kortbord<Drag, Val> {
  const lyssnare = new Set<() => void>();
  let lage: Bordslage<Drag, Val> = {
    pase: lagg(nyPase(), FORSTA_INSATS), pafyllt: false, fas: 'satsa', val: spel.val, visade: [], drag: [], netto: null, utfall: null,
  };
  let rundan: Lage | null = null;
  /** Insatsen som rundan började med. Nästa hand börjar med lika mycket. */
  let forsta = FORSTA_INSATS;

  const byt = (nytt: Partial<Bordslage<Drag, Val>>): void => {
    lage = { ...lage, ...nytt };
    for (const sag of lyssnare) sag();
  };
  const { tillagg = 0 } = spel;
  const racker = ({ marker, insats }: Pase): number => Math.floor((marker - insats * tillagg) / (1 + tillagg));
  const hogar = (): readonly Hog[] => {
    const { insats } = lage.pase;
    if (!insats) return [];
    return spel.hogar(insats, lage.fas === 'satsa' ? insats : forsta, lage.val);
  };

  /** Ett nytt tomt bord med samma insats som sist, eller så mycket som räcker. Klart när de gamla korten är borta. */
  function dukaOm(): Promise<void> {
    const stadat = regi.stada();
    // Räcker markerna inte till en hand till är de slut.
    const pase = racker(lage.pase) < VALORER[0] ? nyPase() : lage.pase;
    byt({
      pase: lagg(pase, racker(pase) >= forsta ? forsta : VALORER[0]), pafyllt: pase !== lage.pase,
      fas: 'satsa', visade: [], drag: [], netto: null, utfall: null,
    });
    regi.satsa(hogar());
    return stadat;
  }

  async function spela(svar: Svar<Lage, Korthandelse>): Promise<void> {
    rundan = svar.lage;
    byt({ fas: 'delas', drag: [] });
    const innan = lage.pase;
    await regi.spela(svar.handelser, (handelse) => {
      const insatt = lage.pase.insats;
      byt({
        pase: bokfor(lage.pase, handelse),
        visade: [...lage.visade, handelse],
        ...(handelse.slag === 'utfall' && { netto: handelse.utbetalt - insatt, utfall: handelse.utfall }),
      });
    }, hogar);
    if (svar.lage.fas === 'spelare') {
      byt({ fas: 'val', drag: spel.mojliga?.(svar.lage, lage.pase.marker) ?? [] });
      regi.bjudIn();
      return;
    }
    byt({ fas: 'slut' });
    const utfall = svar.handelser.find((handelse) => handelse.slag === 'utfall');
    const hojning = svar.handelser.find((handelse) => handelse.slag === 'hojning');
    if (utfall) await regi.gorUpp(hojning?.insats ?? innan.insats, utfall.utbetalt);
  }

  return {
    las: () => lage,
    prenumerera(sag) {
      lyssnare.add(sag);
      return () => void lyssnare.delete(sag);
    },
    kvar: () => racker(lage.pase),
    lagg(varde) {
      if (lage.fas === 'slut') void dukaOm();
      if (lage.fas !== 'satsa' || varde > racker(lage.pase)) return;
      byt({ pase: lagg(lage.pase, varde) });
      regi.satsa(hogar());
    },
    angra() {
      if (lage.fas !== 'satsa') return;
      byt({ pase: angra(lage.pase) });
      regi.satsa([]);
    },
    byt(val) {
      if (lage.fas === 'slut') void dukaOm();
      if (lage.fas !== 'satsa' || val === lage.val) return;
      byt({ val });
      regi.satsa(hogar());
    },
    async dela() {
      if (lage.fas === 'slut') await dukaOm();
      if (lage.fas !== 'satsa' || !lage.pase.insats) return;
      forsta = lage.pase.insats;
      await spela(spel.starta(forsta, lage.val, slump));
    },
    async dra(drag) {
      if (lage.fas !== 'val' || !rundan || !spel.dra || !lage.drag.includes(drag)) return;
      await spela(spel.dra(rundan, drag));
    },
    framme(salong) {
      regi.rummet(salong, lage.visade, hogar());
      return () => regi.lamna();
    },
  };
}
