import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { CSSProperties, ReactNode } from 'react';
import { Forandring } from './forandring.tsx';

/** valuta är null för ett antal. fore är null utan en period att jämföra med. */
export type Ettal = { ord: string; nu: number; fore?: number | null; valuta: string | null };

const skrivet = (nu: number, valuta: string | null): string => (valuta === null ? antal(nu) : belopp(nu, valuta));

/** Ett tal på en enda rad. Det krymper när det är långt, i en ruta som är en egen behållare, och siffrorna är lika breda. */
function Siffror({ text, som: Del, storst, className }: { text: string; som: 'p' | 'dd'; storst: string; className: string }) {
  return (
    <Del
      style={{ '--tecken': text.length, '--storst': storst } as CSSProperties}
      className={`font-rubrik text-[length:min(var(--storst),calc(166cqi/var(--tecken)))] font-medium whitespace-nowrap tabular-nums ${className}`}
    >
      {text}
    </Del>
  );
}

/**
 * Sidans stora tal, med sin mening under.
 * `rad` står under meningen i stället för förändringen, till exempel att perioden är tom.
 */
export function Storttal({ nu, fore = null, valuta, mening, rad }: Omit<Ettal, 'ord'> & { mening: string; rad?: string | null }) {
  return (
    <div className="@container min-w-0">
      <Siffror som="p" text={skrivet(nu, valuta)} storst="min(4.75rem,13svh)" className="leading-none tracking-[-0.035em]" />
      <p className="mt-4 text-lg text-pretty text-skrift/90">{mening}</p>
      {rad ? <p className="mt-1 text-md text-svag">{rad}</p> : <Forandring nu={nu} fore={fore} valuta={valuta} className="mt-1 text-md" />}
    </div>
  );
}

/** Ord med sitt värde under, två i bredd utan rutor. Med stor text på en liten skärm står de under varandra. */
export const Faktalista = ({ children }: { children: ReactNode }) => <dl className="grid w-full max-w-md min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-x-6 gap-y-5">{children}</dl>;

export const Fakta = ({ ord, children }: { ord: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-base text-svag">{ord}</dt>
    <dd className="mt-0.5 text-lg wrap-anywhere tabular-nums">{children}</dd>
  </div>
);

/** De andra talen på sidan. Förändringen står under varje. */
export function Talrad({ talen }: { talen: readonly Ettal[] }) {
  return (
    <Faktalista>
      {talen.map(({ ord, nu, fore = null, valuta }) => (
        <div key={ord} className="@container min-w-0">
          <dt className="text-base text-svag">{ord}</dt>
          <Siffror som="dd" text={skrivet(nu, valuta)} storst="var(--text-xl)" className="mt-0.5" />
          {fore === null ? null : (
            <dd className="mt-1">
              <Forandring nu={nu} fore={fore} valuta={valuta} />
            </dd>
          )}
        </div>
      ))}
    </Faktalista>
  );
}
