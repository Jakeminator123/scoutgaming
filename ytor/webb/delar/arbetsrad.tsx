import { PilHoger } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Link from 'next/link';
import { type CSSProperties, Fragment, type ReactNode } from 'react';

/** En lista av rader. Skärmläsaren läser namn. */
export function Radlista({ namn, children }: { namn: string; children: ReactNode }) {
  return (
    <ul aria-label={namn} className="min-w-0 border-t border-t-linje">
      {children}
    </ul>
  );
}

/** Det som står i stället för en lista: att den är tom, eller att den inte gick att läsa. */
export function Listbesked({ rubrik, children }: { rubrik: string; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-rubrik text-2xl leading-tight font-medium">{rubrik}</p>
      {children ? <p className="mt-2 max-w-[44ch] text-md text-pretty text-skrift/75">{children}</p> : null}
    </div>
  );
}

/** Ett läge som inte är det vanliga, till exempel pausat eller avstängt. Ordet bär betydelsen, och färgen gör att det hittas. */
export const Avvikelse = ({ children }: { children: ReactNode }) => <span className="text-varning">{children}</span>;

/**
 * Klasserna för ett ord som går att trycka på, på en rad. Det är tyst tills någon pekar på raden eller har fokus i den, och på en
 * telefon syns det alltid. Till `className` på en knapp med slag="tyst".
 */
export const RADORD =
  'px-3 [@media(hover:hover)]:group-hover/rad:text-skrift [@media(hover:hover)]:group-focus-within/rad:text-skrift [@media(hover:none)]:text-skrift/90';

type Val = {
  namn: ReactNode;
  /** På namnet, så att en knapp på raden kan säga vilken rad den gäller. */
  id?: string;
  /** Hela raden är en länk, och knapparna ligger ovanpå den. */
  href?: string | undefined;
  /** Länken laddar en hel sida. För en sida i en annan app, eller med egna regler för bilder. */
  hel?: boolean;
  /** Ett ord eller ett tal till höger. */
  lage?: ReactNode;
  /** Det som skiljer raden från de andra. Flera delar bryts bara mellan sig, aldrig mitt i ett belopp. null hoppas över. */
  fakta?: ReactNode | readonly (string | null)[];
  /** En enda knapp, till höger. */
  knapp?: ReactNode;
  /** Flera knappar, på en egen rad under namnet. */
  knappar?: ReactNode;
  /** Namnet som rummet känner igen raden på. */
  rum?: string;
  /** En stilla stapel längs radens linje, 0 till 1 av den största. Talet på raden säger vad den är. */
  andel?: number;
  /** Mindre text, för en lista med många rader. */
  liten?: boolean;
};

/**
 * Delarna med en punkt emellan. Punkten står i luften före sin del, och luften längst till vänster är bortklippt. Bryts raden
 * börjar den därför med ordet, och ingen rad slutar med en ensam punkt.
 */
const Delar = ({ delar }: { delar: readonly (string | null)[] }) => (
  <span className="block overflow-x-clip">
    <span className="-ml-[0.65em] block">
      {delar
        .filter((del) => del !== null)
        .map((del, nr) => (
          <Fragment key={del}>
            <span className="relative inline-block max-w-full pl-[0.65em] wrap-anywhere">
              {nr > 0 ? <><span className="absolute left-[0.05em]">·</span>{' '}</> : null}
              {del}
            </span>{' '}
          </Fragment>
        ))}
    </span>
  </span>
);

/** En rad i en lista: namnet stort, det som skiljer raden från de andra under, och läget som ord till höger. */
export function Arbetsrad({ namn, id, href, hel = false, lage, fakta, knapp, knappar, rum, andel, liten = false }: Val) {
  const klass = klassnamn('font-rubrik font-medium wrap-anywhere', liten ? 'text-xl' : 'text-2xl leading-tight');
  const lank = klassnamn(
    klass,
    '-mx-px -my-2 block rounded-sm border-x border-x-transparent py-2 after:absolute after:inset-0 after:content-[""]',
  );
  // Det är ordet som glider, aldrig länken: en länk som flyttas får en tryckyta som bara är ordet, och inte hela raden.
  const ordet = <span className="block transition-[translate] duration-300 ease-mjuk group-hover/rad:translate-x-1.5">{namn}</span>;
  return (
    <li
      data-rad={rum}
      style={andel === undefined ? undefined : ({ '--andel': andel } as CSSProperties)}
      className={klassnamn(
        'group/rad relative -mx-px min-w-0 border-x border-b border-x-transparent border-b-linje py-3.5',
        andel !== undefined && 'before:absolute before:inset-x-0 before:-bottom-px before:h-0.5 before:origin-left before:scale-x-(--andel) before:bg-skrift/55',
      )}
    >
      {/* Läget står på samma rad som namnet, och under det när raden är för smal. Skärmläsaren läser namnet, fakta och sedan läget. */}
      <div className="flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-x-5">
        <div className="max-w-full min-w-0">
          {href === undefined ? (
            <p id={id} className={klass}>{namn}</p>
          ) : hel ? (
            <a id={id} href={href} className={lank}>{ordet}</a>
          ) : (
            <Link id={id} href={href} prefetch={false} transitionTypes={['framat']} className={lank}>{ordet}</Link>
          )}
        </div>
        {fakta ? (
          <div className="order-1 basis-full text-md text-pretty text-skrift/75 tabular-nums">{Array.isArray(fakta) ? <Delar delar={fakta} /> : fakta}</div>
        ) : null}
        {lage || knapp || href !== undefined ? (
          <div className="flex min-w-0 items-center gap-4 text-md text-svag">
            {lage ? <p className="min-w-0">{lage}</p> : null}
            {knapp ? <div className="relative z-1 -mr-3">{knapp}</div> : null}
            {href === undefined ? null : (
              <PilHoger
                aria-hidden
                className="size-6 shrink-0 transition-[translate,color] duration-300 ease-mjuk group-hover/rad:translate-x-1 group-hover/rad:text-skrift"
              />
            )}
          </div>
        ) : null}
      </div>
      {knappar ? <div className="relative z-1 mt-0.5 -ml-3 flex flex-wrap items-center">{knappar}</div> : null}
    </li>
  );
}
