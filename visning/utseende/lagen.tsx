import type { ReactNode } from 'react';
import { Varningsikon } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';
import { ord } from './ord.ts';
import { Snurra } from './rad.tsx';

const RUTA = 'flex min-w-0 flex-col items-center justify-center gap-3 px-4 py-12 text-center';
const RUND = 'grid size-14 place-items-center rounded-full border [&_svg]:size-6';

function Innehall({ rubrik, atgard, children }: { rubrik: string; atgard?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <p className="font-rubrik text-xl font-medium text-balance">{rubrik}</p>
      {children ? <div className="max-w-sm text-base text-balance text-svag">{children}</div> : null}
      {atgard ? <div className="mt-2 flex flex-wrap justify-center gap-2">{atgard}</div> : null}
    </>
  );
}

/** När det inte finns något att visa än. Säg vad som ska komma hit, och ge gärna nästa steg som åtgärd. */
export function Tomt({ rubrik, ikon, atgard, children }: { rubrik: string; ikon?: ReactNode; atgard?: ReactNode; children?: ReactNode }) {
  return (
    <div className={RUTA}>
      {ikon ? <div className={klassnamn(RUND, 'border-linje bg-upphojd text-svag')}>{ikon}</div> : null}
      <Innehall rubrik={rubrik} atgard={atgard}>
        {children}
      </Innehall>
    </div>
  );
}

/** När något gick fel. Skriv vad man kan göra. Serverns egen text visas aldrig. */
export function Fel({ rubrik = ord.sv.gickInte, atgard, children }: { rubrik?: string; atgard?: ReactNode; children?: ReactNode }) {
  return (
    <div role="alert" className={RUTA}>
      <div className={klassnamn(RUND, 'border-fel/40 bg-fel/10 text-fel')}>
        <Varningsikon aria-hidden />
      </div>
      <Innehall rubrik={rubrik} atgard={atgard}>
        {children}
      </Innehall>
    </div>
  );
}

/** Medan något hämtas. Snurran läses av skärmläsaren, så det synliga ordet är dolt för den. */
export function Vantar({ namn = ord.sv.laser, className }: { namn?: string; className?: string }) {
  return (
    <div className={klassnamn(RUTA, 'text-svag', className)}>
      <Snurra namn={namn} className="size-7" />
      <p aria-hidden className="text-base">
        {namn}
      </p>
    </div>
  );
}
