'use client';

import { Knapp } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { useSearchParams } from 'next/navigation';
import { type SyntheticEvent, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { lasPekaren } from '../../../scenadress.ts';
import { spara as ord } from '../../../texter/spara.ts';
import type { Utbud } from '../../../utbud.ts';
import { harVal, lasValen, type Scenval, skrivValen } from '../../../valen.ts';
import { Krock } from './krock.tsx';
import { senastValda } from './minnet.ts';
import { minnsScenen, senasteScenen } from './scenminnet.ts';
import { type Grund, hamtaSparad, type Lasfel, skapaSparforsok, type Sparfel } from './sparforsok.ts';
import { jamka, samma, urSparad, type Utkast, type Valda } from './utkast.ts';

/** `senast` är det servern senast sade att scenen är. Dit går Ångra. Den skiljer sig från `grund` när en annan flik har sparat. */
type Scen = { grund: Grund; senast: Grund & { bas: Utkast } };

type Val = {
  val: Scenval;
  utbud: Utbud;
  /** Byter valen på sidan och i adressen. */
  visa: (val: Scenval) => void;
  /** Sant när Spara är nästa steg: scenen är ny, eller ändrad sedan den sparades. */
  onOsparat: (osparat: boolean) => void;
};

/** Raden överst: namnet i stor text, med Ångra och Spara, och krocken under. */
export function Spara({ val, utbud, visa, onOsparat }: Val) {
  const fraga = useSearchParams();
  const [namn, setNamn] = useState('');
  /** Null är en ny scen. */
  const [scen, setScen] = useState<Scen | null>(null);
  /** Sant tills vi vet vilken scen valen hör till, och varför inte när det inte gick att ta reda på. Då är Spara låst. */
  const [hamtar, setHamtar] = useState<boolean | Lasfel>(true);
  const [omgang, setOmgang] = useState(0);
  /** Valen i krocken, och utkastet de gällde. Null när det inte är någon krock. */
  const [valda, setValda] = useState<{ val: Valda; mitt: Utkast } | null>(null);
  const [sparar, setSparar] = useState(false);
  const [besked, setBesked] = useState<keyof typeof ord.besked | null>(null);
  const [fel, setFel] = useState<Sparfel | null>(null);
  const [forsok] = useState(() => skapaSparforsok());
  const falt = useRef<HTMLInputElement>(null);
  const id = useId();

  const mitt: Utkast = { namn, val };
  // Ändrar man något efter sitt val i krocken får man välja igen. Annars hade ändringen försvunnit utan ett ord.
  const valt: Valda = valda && samma(valda.mitt, mitt) ? valda.val : {};
  const krock = scen && valda ? jamka(scen.grund.bas, mitt, scen.senast.bas, valt) : null;
  const andrat = scen !== null && !samma(mitt, scen.senast.bas);
  const osparat = hamtar === false && (scen === null || andrat);
  useEffect(() => onOsparat(osparat), [onOsparat, osparat]);
  /** Ett val som inte finns i utbudet blir förvalet, som när sidan öppnas. */
  const visbart = (sparat: Scenval) => lasValen(new URLSearchParams(skrivValen(sparat)), utbud);
  // Man kan byta bord medan svaret väntas. Det som gäller när svaret kommer läses här.
  const nu = useRef({ mitt, visa });
  useEffect(() => {
    nu.current = { mitt, visa };
  });

  /** Härifrån bygger utkastet på det sparade. Valen skrivs om, så att adressen får den nya sparningen. */
  const byggPa = (senast: Scen['senast'], utkast: Utkast) => {
    setScen({ grund: senast, senast });
    setValda(null);
    setNamn(utkast.namn);
    minnsScenen(senast);
    nu.current.visa(visbart(utkast.val).val);
  };
  const blirNy = () => {
    setScen(null);
    setValda(null);
    minnsScenen(null);
    nu.current.visa(nu.current.mitt.val);
  };

  const oppna = useEffectEvent(async (avbrott: AbortSignal) => {
    // Val utan scen i adressen är en ny scen. Utan val kommer man från ett annat steg, och då gäller det som fliken minns.
    const pekare = harVal(fraga) ? lasPekaren(fraga) : senastValda(utbud) ? senasteScenen() : null;
    minnsScenen(pekare);
    if (!pekare) return setHamtar(false);
    const svar = await hamtaSparad(pekare.id, { avbrott });
    if (avbrott.aborted) return;
    if ('fel' in svar) {
      if (svar.fel !== 'saknas') return setHamtar(svar.fel);
      setHamtar(false);
      setFel('saknas');
      return blirNy();
    }
    const { id, revision } = svar.scen;
    const har = nu.current.mitt.val;
    const senast = { id, revision, bas: urSparad(svar.scen, har) };
    setHamtar(false);
    setNamn(svar.scen.namn);
    if (samma(senast.bas, { namn: svar.scen.namn, val: har })) return byggPa(senast, senast.bas);
    // Har någon sparat sedan adressen skrevs vet vi inte vad valen byggde på.
    setScen({ grund: revision === pekare.revision ? senast : { ...pekare, bas: null }, senast });
  });
  useEffect(() => {
    const styr = new AbortController();
    // Före gra-studio.tsx, som skriver adressen i sin egen väntan: den ska veta vilken scen valen hör till.
    const vantar = setTimeout(() => void oppna(styr.signal));
    return () => {
      clearTimeout(vantar);
      styr.abort();
    };
  }, [omgang]);

  const spara = async (handelse: SyntheticEvent) => {
    handelse.preventDefault();
    let grund = scen?.grund ?? null;
    let utkast = mitt;
    if (scen && krock) {
      // Allt är valt. Först nu ändras utkastet, och det bygger på det sparade.
      utkast = krock.utkast;
      grund = scen.senast;
      byggPa(scen.senast, utkast);
    }
    setFel(null);
    setBesked(null);
    setSparar(true);
    const utfall = await forsok(grund, utkast);
    if (utfall.lage === 'pagar') return;
    setSparar(false);
    if (utfall.lage === 'fel') {
      setFel(utfall.fel);
      if (utfall.fel === 'saknas') blirNy();
      if (utfall.fel === 'namnet' || utfall.fel === 'personens_namn') falt.current?.focus();
      return;
    }
    const { id, revision } = utfall.scen;
    const senast = { id, revision, bas: urSparad(utfall.scen, utkast.val) };
    if (utfall.lage === 'krock') {
      setScen({ grund: utfall.grund, senast });
      return setValda({ val: {}, mitt: utkast });
    }
    // Det man ändrade medan svaret väntades ligger kvar.
    byggPa(senast, jamka(utkast, nu.current.mitt, senast.bas).utkast);
    setBesked(utfall.jamkat ? 'jamkat' : 'sparat');
  };
  const angra = () => {
    if (!scen) return;
    byggPa(scen.senast, scen.senast.bas);
    setFel(null);
    setBesked('tillbaka');
  };

  const vidFaltet = fel === 'namnet' || fel === 'personens_namn';
  const felet = typeof hamtar === 'string' ? hamtar : vidFaltet ? null : fel;
  const rad = (() => {
    if (hamtar !== false) return hamtar === true && lasPekaren(fraga) ? ord.hamtar : null;
    if (scen === null || krock) return null;
    if (andrat) return visbart(scen.senast.bas.val).okant ? ord.borta : ord.andrat;
    return besked && ord.besked[besked];
  })();
  return (
    <section aria-label={ord.omradet} className="flex min-w-0 flex-col gap-5">
      <div className="min-w-0">
        {/* Fältet har inget name: då kan namnet aldrig hamna i sidans adress. */}
        <form
          noValidate
          onSubmit={(handelse) => void spara(handelse)}
          className="flex min-w-0 items-center gap-x-4 border-b border-faltkant pb-1.5 transition-[border-color] duration-200 focus-within:border-skrift max-sm:flex-wrap max-sm:gap-y-3"
        >
          <label htmlFor={id} className="sr-only">
            {ord.namn}
          </label>
          <input
            ref={falt}
            id={id}
            aria-invalid={vidFaltet || undefined}
            aria-describedby={`${id}-hjalp`}
            placeholder={ord.namn}
            value={namn}
            onChange={({ target }) => {
              setNamn(target.value);
              setFel(null);
            }}
            readOnly={hamtar !== false || sparar}
            autoComplete="off"
            spellCheck={false}
            required
            className="min-h-13 min-w-0 flex-1 rounded-sm bg-transparent font-rubrik text-nyckeltal font-medium tracking-tight text-ellipsis text-skrift placeholder:text-svag/70 max-sm:basis-full"
          />
          {scen === null ? null : (
            <Knapp slag="tyst" disabled={hamtar !== false || sparar} onClick={angra}>
              {ord.angra}
            </Knapp>
          )}
          <Knapp type="submit" slag={osparat ? 'primar' : 'sekundar'} laddar={sparar} disabled={hamtar !== false || (krock !== null && krock.kvar.length > 0)}>
            {ord.spara}
          </Knapp>
        </form>
        <div className="mt-2 flex min-h-6 flex-wrap justify-between gap-x-8 gap-y-1 text-base">
          <p id={`${id}-hjalp`} role={vidFaltet ? 'alert' : undefined} className={vidFaltet ? 'flex min-w-0 items-start gap-2 text-fel' : 'min-w-0 text-svag'}>
            {vidFaltet ? <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
            <span className="min-w-0">{vidFaltet ? ord.fel[fel] : ord.hjalp}</span>
          </p>
          {/* Finns från början, så att skärmläsaren läser det som kommer. */}
          <output className={`min-w-0 text-pretty ${besked && !andrat ? 'text-godkant' : 'text-svag'}`}>{rad}</output>
        </div>
      </div>
      {felet === null ? null : (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-3 text-md text-pretty text-fel">
          <p className="flex min-w-0 items-start gap-2">
            <Varningsikon aria-hidden className="mt-1 size-4 shrink-0" />
            <span className="min-w-0">{ord.fel[felet]}</span>
          </p>
          {typeof hamtar === 'string' ? (
            <Knapp
              onClick={() => {
                setHamtar(true);
                setOmgang(omgang + 1);
              }}
            >
              {ord.igen}
            </Knapp>
          ) : null}
        </div>
      )}
      {scen && krock ? (
        <Krock krockar={krock.krockar} mitt={mitt} sparat={scen.senast.bas} valda={valt} onVal={(nya) => setValda({ val: { ...valt, ...nya }, mitt })} utbud={utbud} />
      ) : null}
    </section>
  );
}
