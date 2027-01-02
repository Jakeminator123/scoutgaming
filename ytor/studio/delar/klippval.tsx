'use client';

import { Knapp } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useRouter } from 'next/navigation';
import {
  type ComponentPropsWithoutRef, createContext, type ReactNode, startTransition, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition,
} from 'react';
import type { Granskningsbegaran, Klipprad, Klippvalsprops } from '../klippvalsrutter.ts';
import { klippval as ord } from '../texter/klippval.ts';
import { arOfardigt, farValjas, type Klippforsok, klippforsokFor, klipplaget, klippnyckeln, kortnyckeln, type Valhandelse, VILAR } from './klippforsok.ts';

const VALEN = ['forval', 'variant', 'bortvald'] as const;

/** Förval, Variant, Välj bort och Ångra för ett korts klipp. Steg 3 och 4 delar den, och ett val i det ena syns i det andra. */
export function Klippval({ dealerId, rader }: Klippvalsprops): ReactNode {
  return (
    <Klippforsoket dealerId={dealerId}>
      <ul className="flex flex-col divide-y divide-linje">
        {rader.map((rad) => (
          <Klippraden key={klippnyckeln(rad)} rad={rad} className="flex min-w-0 flex-col gap-2 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-md font-medium">{rad.namn}</p>
              <Klipplaget rad={rad} />
              <Ofardigt rad={rad} />
            </div>
            {farValjas(rad) ? <Valknapparna rad={rad} pa={rader} /> : <p className="text-base text-pretty text-svag">{ord.iStegTre}</p>}
            <Efterat nyckel={klippnyckeln(rad)} />
          </Klippraden>
        ))}
      </ul>
    </Klippforsoket>
  );
}

type Forsoket = {
  /** Sant från trycket tills sidan är omläst. Innan dess vet ingen vad som gäller. */
  sparar: (rad: Klipprad) => boolean;
  upptagen: boolean;
  lage: ReturnType<Klippforsok['lage']>;
  /** `pa` är kortets klipp, som skärmen visar dem. */
  valj: (rad: Klipprad, val: (typeof VALEN)[number], pa: readonly Klipprad[]) => void;
  /** Lägger klippet på ett annat kort. Samma väg som ett val: sidan läses om, och fokus följer klippet. */
  flytta: (...val: Parameters<Klippforsok['flytta']>) => void;
  granska: (rad: Klipprad, svar: Granskningsbegaran['svar'], pa: readonly Klipprad[]) => void;
  /** Nyckeln är `lage.angras`. */
  angra: (nyckel: string) => void;
  /** Det som skrivs på ett kort eller en variant. Det dämpar aldrig knapparna för valen på klippen. */
  skriv: Klippforsok['skriv'];
  lamna: (nyckel: string) => void;
  andraKort: (...val: Parameters<Klippforsok['andraKort']>) => void;
  andraVariant: (...val: Parameters<Klippforsok['andraVariant']>) => void;
  losKrock: (...val: Parameters<Klippforsok['losKrock']>) => void;
} & Pick<Klippforsok, 'kortetNu' | 'variantenNu' | 'foreStangning' | 'sagPassarInte'>;
const Forsok = createContext<Forsoket | null>(null);

/** Försöket som raden ligger i. */
export function useKlippforsok(): Forsoket {
  const forsok = useContext(Forsok);
  if (!forsok) throw new Error('Raden ligger utanför Klippforsoket.');
  return forsok;
}

/** Skickar det som sidan inte hann spara innan den stängdes eller laddades om. */
export function useOsparat(dealerId: string | null): void {
  const router = useRouter();
  useEffect(() => {
    if (dealerId === null) return;
    void klippforsokFor(dealerId).ateruppta().then((svar) => {
      if (svar) startTransition(() => router.refresh());
    });
  }, [dealerId, router]);
}

/**
 * Runt klippens rader, och allt annat som ändrar dem: skickar försöken, läser om sidan efter varje svar och håller kvar fokus på
 * raden. `onRor` ropas när någon trycker, så att kartan kan låta rutan och vägen stå kvar fast valet ändrar vad som visas först.
 */
export function Klippforsoket({ dealerId, onRor, children }: { dealerId: string; onRor?: () => void; children: ReactNode }): ReactNode {
  const forsok = useMemo(() => klippforsokFor(dealerId), [dealerId]);
  const lage = useSyncExternalStore(forsok.lyssna, forsok.lage, () => VILAR);
  const router = useRouter();
  const [laserOm, lasOm] = useTransition();
  /** Från trycket tills omläsningen har börjat. Svaret syns strax innan, och då står det gamla valet kvar på raden. */
  const [skickar, setSkickar] = useState(false);
  /** Klippet eller kortet som trycket gällde senast. Nytt för varje tryck, så att fokus hålls också andra gången på samma. */
  const [rord, setRord] = useState<{ readonly nyckel: string; readonly iFaltet?: true } | null>(null);
  const yta = useRef<HTMLDivElement>(null);
  const upptagen = lage.pagar !== null || skickar || laserOm;

  // Godkänn och Ångra försvinner när de har gjort sitt, och då tappar sidan fokus. Raden tar det när den är omläst, på valet som gäller.
  useEffect(() => {
    if (upptagen || rord === null || document.activeElement !== document.body) return;
    const raden = [...(yta.current?.querySelectorAll<HTMLElement>('[data-klippnyckel]') ?? [])].find((en) => en.dataset.klippnyckel === rord.nyckel);
    if (rord.iFaltet) return (raden?.querySelector<HTMLElement>('textarea') ?? raden)?.focus();
    (raden?.querySelector<HTMLElement>('button[aria-pressed=true]') ?? raden?.querySelector<HTMLElement>('button') ?? raden)?.focus();
  }, [upptagen, rord]);

  // Det skrivna sparas på sitt eget kort också när en annan dealer öppnas. Stängs hela sidan gör försöket det självt.
  useEffect(() => () => forsok.lamnaAlla(), [forsok]);
  useOsparat(dealerId);

  const gor = async (nyckel: string, forsoket: () => Promise<boolean>): Promise<void> => {
    if (upptagen) return;
    const svaret = forsoket();
    // Ett val som redan gäller skickar inget, och då händer inget på raden.
    if (forsok.lage().pagar === null) return;
    setRord({ nyckel });
    setSkickar(true);
    onRor?.();
    // Utan svar läses sidan inte om: Next hade då lämnat den för webbläsarens egen felsida.
    if (!(await svaret)) return setSkickar(false);
    lasOm(() => {
      router.refresh();
      setSkickar(false);
    });
  };
  /** Sidan läses om utan att något dämpas: ett val som trycks under tiden ska gå fram. */
  const sparaFalt = async (forsoket: Promise<boolean>): Promise<void> => {
    if (await forsoket) startTransition(() => router.refresh());
  };
  const varde: Forsoket = {
    lage,
    upptagen,
    sparar: (rad) => lage.pagar === klippnyckeln(rad) || ((skickar || laserOm) && rord?.nyckel === klippnyckeln(rad)),
    valj: (rad, val, pa) => void gor(klippnyckeln(rad), () => forsok.valj(rad, val, pa)),
    flytta: (rad, ...till) => void gor(klippnyckeln(rad), () => forsok.flytta(rad, ...till)),
    sagPassarInte: forsok.sagPassarInte,
    granska: (rad, svar, pa) => void gor(klippnyckeln(rad), () => forsok.granska(rad, svar, pa)),
    angra: (nyckel) => void gor(nyckel, () => forsok.angra()),
    skriv: forsok.skriv,
    lamna: (nyckel) => void sparaFalt(forsok.lamna(nyckel)),
    andraKort: (kort, andring) => {
      onRor?.();
      void sparaFalt(forsok.andraKort(kort, andring));
    },
    andraVariant: (rad, andring) => {
      onRor?.();
      void sparaFalt(forsok.andraVariant(rad, andring));
    },
    losKrock: (mal, val) => {
      onRor?.();
      // Knapparna försvinner, och då tar fältet fokus.
      void sparaFalt(forsok.losKrock(mal, val)).then(() => setRord({ nyckel: 'klipp' in mal ? klippnyckeln(mal) : kortnyckeln(mal.kort), iFaltet: true }));
    },
    kortetNu: forsok.kortetNu,
    variantenNu: forsok.variantenNu,
    foreStangning: forsok.foreStangning,
  };
  return (
    <Forsok value={varde}>
      <div ref={yta} className="min-w-0">
        {children}
      </div>
    </Forsok>
  );
}

/** Raden runt ett klipp. Klickprovet läser `data-klipp`, som är klippets namn, och `data-klipplage`. Under ett försök är läget `sparar`. */
export function Klippraden({ rad, ...resten }: ComponentPropsWithoutRef<'li'> & { rad: Klipprad }): ReactNode {
  const { sparar } = useKlippforsok();
  return <li {...resten} tabIndex={-1} data-klipp={rad.namn} data-klipplage={sparar(rad) ? 'sparar' : klipplaget(rad)} data-klippnyckel={klippnyckeln(rad)} />;
}

/** Det som gäller nu, i ord. */
export function Klipplaget({ rad }: { rad: Klipprad }): ReactNode {
  const { sparar } = useKlippforsok();
  return <p className="text-base text-pretty text-svag">{sparar(rad) ? ord.sparar : ord.lagen[klipplaget(rad)]}</p>;
}

/** Varför en scen inte går att lägga ut med klippet som förval eller variant. Under ett försök vet ingen vad som gäller. */
export function Ofardigt({ rad }: { rad: Klipprad }): ReactNode {
  const { sparar } = useKlippforsok();
  return arOfardigt(rad) && !sparar(rad) ? <p className="text-base text-pretty text-varning">{ord.ofardigt}</p> : null;
}

/** De tre valen. Knappar, inte radioknappar: med piltangenter hade varje steg sparats. Under ett försök är de dämpade men behåller fokus. */
export function Valknapparna({ rad, pa }: { rad: Klipprad; pa: readonly Klipprad[] }): ReactNode {
  const { upptagen, valj } = useKlippforsok();
  const lage = klipplaget(rad);
  return (
    <fieldset aria-label={ord.valj(rad.namn)} className="grid min-w-0 grid-cols-3 gap-2">
      {VALEN.map((val) => (
        <Knapp key={val} aria-pressed={lage === val} aria-busy={upptagen || undefined} className="min-w-0 px-2" onClick={() => valj(rad, val, pa)}>
          {ord.val[val]}
        </Knapp>
      ))}
    </fieldset>
  );
}

/**
 * Ångra för det senaste, och en mening när raden inte själv säger vad som hände. `nyckel` är klippets eller kortets. `hande` är orden,
 * och utan den är de valens.
 */
export function Efterat({ nyckel, hande: orden = ord.hande }: { nyckel: string; hande?: (hande: Valhandelse) => string }): ReactNode {
  const { lage: { sist, angras }, upptagen, angra } = useKlippforsok();
  const hande = sist?.klipp === nyckel ? sist.hande : null;
  const fel = hande !== null && hande.slag !== 'angrat' && hande.slag !== 'flyttat';
  return (
    <>
      {/* Finns från början, så att skärmläsaren läser det som kommer. Tom tar den ingen plats. */}
      <output className={klassnamn('flex items-start gap-2 text-base text-pretty empty:absolute', fel ? 'text-fel' : 'text-svag')}>
        {fel ? <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
        {hande ? <span className="min-w-0">{orden(hande)}</span> : null}
      </output>
      {angras === nyckel ? (
        <Knapp className="self-start" aria-busy={upptagen || undefined} onClick={() => angra(nyckel)}>
          {ord.angra}
        </Knapp>
      ) : null}
    </>
  );
}
