// En hel hand, utan React. Servern avgör varje kort och utfallet och lämnar ett steg i taget, så det dolda kortet finns inte här
// före steget där det vänds. Här väljs bara hur det visas: en rörelse som saknas, är trasig eller hänger stoppar aldrig handen.
//
// Klockan, hämtningen och dockan skickas in. Förlagan är prov/klick/sida/handen.ts. Det som står om dockan gäller också filmdealern,
// i filmhanden.ts: då är rörelsen en film i stället för en bakad fil.
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import { avgjord } from '@scout/spel-blackjack-klient';
import { type Steg, valjRorelser } from '@scout/spel-blackjack-klient/valj-rorelse';
import type { Bordsbild, Bordskort, Docka, Dockled, Uppspelare } from '@scout/visning-scen3d';
import type { Provrundsbegaran, Provrundssvar } from '../../../provrundsrutter.ts';
import type { Handlage, Handled, Handrad, Handval, Provhandval } from './handtyper.ts';
import { type Landning, landningarna, type Ljud, ljudetAv } from './ljud.ts';

/** Så länge väntar handen på dockan, i ms. Kommer hon senare är hon med från nästa steg. */
const DOCKANS_TID = 10_000;
/** Så länge får servern lämna ett steg, i ms. */
const STEGETS_TID = 10_000;
/** Så länge får en rörelse hämtas, i ms. Den som inte har kommit då väljs inte igen i den handen. */
const RORELSENS_TID = 4000;
/** Så länge, i ms, och så många gånger får ett steg välja rörelser. Sedan läggs korten utan. */
const VALETS_TID = 6000;
const FLEST_VAL = 3;
/** Har dockan inte rört sig på så länge, i ms, ställs hon i stegets slut. */
const STILLA = 4000;
/** Så länge ligger korten kvar efter avräkningen, i ms, så att utfallet hinner läsas innan de samlas in. */
const UTFALLETS_TID = 3000;
/** Så ofta läses dockans ruta för ljudet, i ms. */
const LJUDETS_TAKT = 50;

export type Handscen = {
  /**
   * Från början, och det senaste trycket gäller. `stega`, `halvFart` och `ljud` läses ur `val` medan handen spelas, och halv fart
   * gäller från nästa steg. `bort` gäller hela handen.
   */
  spela(hand: Provhandval, val: Handval): void;
  /** Till slutet av det som spelas, eller vidare till nästa steg när handen väntar. */
  nasta(): void;
  /** Tömmer bordet. Gör inget när ingen hand har spelats. */
  stoppa(): void;
};

/** Ett led att spela. `R` är det som hämtas till ett klipp: dockans bakade fil, eller en film. */
export type Handensled<R> = Steg<Handrad> & { readonly bakning: R | null };

/** Den som spelar leden. `landningar` är rutorna där korten landar, för ljudet. Utan den räknas de som dockans. */
export type Handdealer<R> = Pick<Docka, 'stall' | 'ruta' | 'rutor'> & {
  spela(led: readonly Handensled<R>[], val: { readonly bord: Bordsbild; klar(): void }): void;
  landningar?(led: readonly Handensled<R>[]): readonly Landning[];
};

export type Handdelar<R = Bakning> = {
  /** Null när dockan inte går att hämta. Frågas en gång per hand. */
  readonly docka: () => Promise<Handdealer<R> | null>;
  readonly lagg: Uppspelare['lagg'];
  /** Null när servern inte svarar eller nekar. */
  readonly steg: (begaran: Provrundsbegaran, avbrott: AbortSignal) => Promise<Provrundssvar | null>;
  /** Null när filen saknas eller är trasig. */
  readonly rorelse: (fil: string, avbrott: AbortSignal) => Promise<R | null>;
  readonly rader: readonly Handrad[];
  /** Kör `gor` efter så många ms. Svaret avbryter. */
  readonly efter: (ms: number, gor: () => void) => () => void;
  readonly ljud: Ljud;
  readonly vidLage: (lage: Handlage) => void;
};

export const TOM_HAND: Handlage = { slag: 'tom', hand: null, steg: 0, kort: 0, led: [], utanDocka: false, utfall: [] };

/** Ett stegs led, och korten som ligger när det första börjar. */
type Plan<R> = { readonly kort: readonly Bordskort[]; readonly led: readonly Handensled<R>[] };

/** Samma led i halv fart. Bara när och hur fort det syns ändras, aldrig ett kort. */
export const iHalvFart = <L extends { readonly tidigast: number; readonly fart: number }>(led: L): L =>
  ({ ...led, tidigast: led.tidigast * 2, fart: led.fart / 2 });

/** Korten efter ett led. Det som tas försvinner först: ett vänt kort tas och läggs igen. */
const efterLedet = (kort: readonly Bordskort[], { lagger, tar = [] }: Pick<Dockled, 'lagger' | 'tar'>): readonly Bordskort[] =>
  [...kort.filter(({ id }) => !tar.includes(id)), ...(lagger ? [lagger] : [])];

/** Momenten som bara flyttar handen till och från ett kort. */
const VAGARNA: ReadonlySet<string> = new Set(['till-skon', 'fran-skon', 'dra-kort', 'hand-hem']);

/** Ledet så som raden under Rundan visar det: rörelsens egen uppgift, annars det som skulle göras. */
function visat({ klipp, moment, satt }: Steg<Handrad>, medDocka: boolean): Handled {
  if (klipp) return { handling: klipp.handling as Handled['handling'], mal: klipp.mal, satt, fil: klipp.fil };
  const { handling, mal } = moment.find((ett) => !VAGARNA.has(ett.handling)) ?? moment[0]!;
  // Utan docka glider inget kort.
  return { handling, mal, satt: medDocka ? satt : 'direkt', fil: null };
}

/** Serverns utfall per plats, ur kvittot. Aldrig ett belopp. Ruta 6 i läget är plats 1. */
const utfallet = ({ lage, presentation }: Provrundssvar): Handlage['utfall'] =>
  (avgjord({ lage, plan: presentation }, presentation.endAt)?.platser ?? [])
    .map(({ box, utfall }) => ({ plats: 7 - box, utfall }))
    .toSorted((a, b) => a.plats - b.plats);

export function skapaHanden<R = Bakning>({ docka: hamtaDockan, lagg, steg: hamtaSteget, rorelse, rader, efter, ljud, vidLage }: Handdelar<R>): Handscen {
  /** Rörelserna som har kommit, till nästa hand. En som inte kom står inte här, och hämtas då igen. */
  const lasta = new Map<string, R>();

  const varje = (ms: number, gor: () => void): (() => void) => {
    let av = efter(ms, function igen() {
      av = efter(ms, igen);
      gor();
    });
    return () => av();
  };

  function borja(hand: Provhandval, val: Handval): Pick<Handscen, 'nasta' | 'stoppa'> {
    let lage: Handlage = TOM_HAND;
    let stoppad = false;
    let docka: Handdealer<R> | null = null;
    let ligger: readonly Bordskort[] = [];
    /** Går förbi det som handen väntar på just nu. En hämtning går inte att gå förbi. */
    let forbi = (): void => {};
    const borta = new Set(val.bort);
    const kommer = new Map<string, Promise<R | null>>();
    const hamtas = new Set<AbortController>();

    const visa = (nytt: Partial<Handlage>): void => {
      if (stoppad) return;
      lage = { ...lage, ...nytt };
      vidLage(lage);
    };

    /** Svaret, eller null när det inte kom i tid, gick fel eller handen är stoppad. */
    const inom = <T>(ms: number, hamta: (avbrott: AbortSignal) => Promise<T | null>): Promise<T | null> =>
      new Promise((klar) => {
        const styr = new AbortController();
        const svara = (svar: T | null): void => {
          av();
          hamtas.delete(styr);
          klar(svar);
        };
        styr.signal.addEventListener('abort', () => svara(null));
        const av = efter(ms, () => styr.abort());
        hamtas.add(styr);
        hamta(styr.signal).then(svara, () => svara(null));
      });

    /** Väntar tills `klar` körs, av det som `starta` satte igång eller av ett tryck. Svaret från `starta` städar. */
    const vanta = (starta: (klar: () => void) => () => void): Promise<void> =>
      new Promise((slappt) => {
        let stada = (): void => {};
        const klar = (): void => {
          if (forbi !== klar) return;
          forbi = () => {};
          stada();
          slappt();
        };
        forbi = klar;
        stada = starta(klar);
      });

    const rorelsen = (fil: string): Promise<R | null> => {
      const redan = lasta.get(fil) ?? kommer.get(fil);
      if (redan) return Promise.resolve(redan);
      const den = inom(RORELSENS_TID, (avbrott) => rorelse(fil, avbrott)).then((bakning) => {
        if (bakning) lasta.set(fil, bakning);
        else borta.add(fil);
        return bakning;
      });
      kommer.set(fil, den);
      return den;
    };

    const utanRorelser = (svar: Provrundssvar): Plan<R> => {
      const { bord, steg } = valjRorelser<Handrad>({ ...svar, rader: [], ligger });
      return { kort: bord.kort, led: steg.map((ett) => ({ ...ett, bakning: null })) };
    };
    /** Spelets eget val. Det görs om utan rörelserna som inte kom, och till sist utan någon. */
    const valj = async (svar: Provrundssvar): Promise<Plan<R>> => {
      const { promise: forSent, resolve } = Promise.withResolvers<null>();
      const av = efter(VALETS_TID, () => resolve(null));
      try {
        for (let gang = 0; gang < FLEST_VAL && !stoppad; gang++) {
          const { bord, steg } = valjRorelser({ ...svar, rader: rader.filter(({ fil }) => !borta.has(fil)), ligger });
          const bakningar = await Promise.race([forSent, Promise.all(steg.map(({ klipp }) => klipp && rorelsen(klipp.fil)))]);
          if (!bakningar) break;
          const led = steg.map((ett, i) => ({ ...ett, bakning: bakningar[i]! }));
          if (led.every(({ klipp, bakning }) => !klipp || bakning)) return { kort: bord.kort, led };
        }
      } finally {
        av();
      }
      return utanRorelser(svar);
    };

    const lat = (vilket: 'kort' | 'vand'): void => {
      if (val.ljud) ljud[vilket]();
    };
    const visaLeden = ({ led }: Plan<R>, medDocka: boolean): void =>
      visa({ slag: 'spelar', led: [...lage.led, ...led.map((ett) => visat(ett, medDocka))], utanDocka: !medDocka });

    /** Dockan spelar steget. Svaret är planen som spelades. */
    const medDockan = async (den: Handdealer<R>, svar: Provrundssvar): Promise<Plan<R>> => {
      let plan = await valj(svar);
      if (stoppad || plan.led.length === 0) return plan;
      const halv = val.halvFart;
      let framme = (): void => {};
      const starta = (): readonly Handensled<R>[] => {
        const led = halv ? plan.led.map(iHalvFart) : plan.led;
        den.spela(led, { bord: { kort: plan.kort }, klar: () => framme() });
        return led;
      };
      let led: readonly Handensled<R>[];
      try {
        led = starta();
      } catch {
        // Filerna gick att läsa, men de möts inte eller är gjorda för en annan docka. Vilken säger felet inte.
        for (const { klipp } of plan.led) {
          if (!klipp) continue;
          lasta.delete(klipp.fil);
          borta.add(klipp.fil);
        }
        plan = utanRorelser(svar);
        led = starta();
      }
      visaLeden(plan, true);

      // Bara dockan räknas här, och hennes rörelser är bakade.
      const landningar = (den.landningar?.(led) ?? landningarna(led as readonly Dockled[])).values();
      let nasta = landningar.next().value;
      const lyssna = (): void => {
        for (; nasta && nasta.ruta <= den.ruta(); nasta = landningar.next().value) lat(nasta.ljud);
      };
      await vanta((klar) => {
        framme = () => {
          lyssna();
          klar();
        };
        // En långsam dator visar rörelsen långsammare, och då väntar handen. Står hon still hade den väntat för alltid.
        let sedd = den.ruta();
        const vakten = varje(STILLA, () => {
          const nu = den.ruta();
          if (nu === sedd) klar();
          sedd = nu;
        });
        const orat = varje(LJUDETS_TAKT, lyssna);
        return () => {
          vakten();
          orat();
          den.stall(den.rutor() - 1);
        };
      });
      return plan;
    };

    /** Utan docka läggs varje kort när dess led hade börjat, och hela stegets tid väntas ut. */
    const utanDocka = async (svar: Provrundssvar): Promise<Plan<R>> => {
      const plan = utanRorelser(svar);
      const halv = val.halvFart;
      visaLeden(plan, false);
      let kort = plan.kort;
      lagg({ kort });
      await vanta((klar) => {
        const tiderna = (halv ? plan.led.map(iHalvFart) : plan.led).map((ett) =>
          efter(ett.tidigast, () => {
            kort = efterLedet(kort, ett);
            lagg({ kort });
            const vilket = ljudetAv(ett);
            if (vilket) lat(vilket);
          }));
        const { startAt, endAt } = svar.presentation;
        tiderna.push(efter((endAt - startAt) * (halv ? 2 : 1), klar));
        return () => {
          for (const av of tiderna) av();
        };
      });
      if (!stoppad) lagg({ kort: plan.led.reduce(efterLedet, plan.kort) });
      return plan;
    };

    const spela = async (): Promise<void> => {
      visa({ slag: 'hamtar', hand: hand.id });
      lagg({ kort: [] });
      await inom(DOCKANS_TID, async () => {
        const den = await hamtaDockan();
        if (stoppad || !den) return null;
        // Hon kan vara mitt i ett kort som någon tryckte på. Kommer hon sent ligger handens egna kort redan, och de är kvar.
        den.stall(den.rutor() - 1);
        if (lage.slag === 'hamtar' && lage.steg === 0) lagg({ kort: [] });
        return (docka = den);
      });
      for (let nr = 1; nr <= hand.antalSteg && !stoppad; nr++) {
        const svar = await inom(STEGETS_TID, (avbrott) => hamtaSteget({ hand: hand.id, steg: nr }, avbrott));
        if (stoppad) return;
        if (!svar) return visa({ slag: 'stannade' });
        const avraknad = svar.lage.phase === 'settled';
        if (avraknad) visa({ utfall: utfallet(svar) });
        const { kort, led } = docka ? await medDockan(docka, svar) : await utanDocka(svar);
        if (stoppad) return;
        ligger = led.reduce(efterLedet, kort);
        const klara = { steg: nr, kort: ligger.length };
        if (nr === hand.antalSteg) return visa({ ...klara, slag: 'klar' });
        if (val.stega) {
          visa({ ...klara, slag: 'vantar' });
          await vanta(() => () => {});
          visa({ slag: 'hamtar' });
        } else {
          visa(klara);
          if (avraknad) await vanta((klar) => efter(UTFALLETS_TID, klar));
        }
      }
    };
    spela().catch(() => visa({ slag: 'stannade' }));

    return {
      nasta: () => forbi(),
      stoppa() {
        if (stoppad) return;
        stoppad = true;
        for (const styr of hamtas) styr.abort();
        forbi();
        lagg({ kort: [] });
      },
    };
  }

  let nu: ReturnType<typeof borja> | null = null;
  return {
    spela(hand, val) {
      nu?.stoppa();
      nu = borja(hand, val);
    },
    nasta: () => nu?.nasta(),
    stoppa() {
      if (!nu) return;
      nu.stoppa();
      nu = null;
      vidLage(TOM_HAND);
    },
  };
}
