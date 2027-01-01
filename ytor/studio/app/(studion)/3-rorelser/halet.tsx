import { Marke } from '@scout/visning-utseende';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Halskal } from './karta.ts';

/** Varför kortet inte har något som spelas, och vad som behövs när klippen går att välja. */
export function Halet({ skal, kanValjas, skaGodkannas, kravs }: { skal: Halskal; kanValjas: boolean; skaGodkannas: boolean; kravs: boolean }) {
  const behovs = skal === 'bortvald' || skal === 'utan-forval' ? ord.behovs[skal] : null;
  return (
    <div data-halskal={skal} className="flex min-w-0 flex-col items-start gap-2">
      <Marke ton="varning">{ord.halet[skal]}</Marke>
      <p className="text-md text-pretty">{ord.skal[skal]}</p>
      {behovs && kanValjas ? (
        <p className="text-base text-pretty text-svag">{[behovs, ...(skaGodkannas ? [ord.godkannForst] : []), ...(kravs ? [ord.utanKortet] : [])].join(' ')}</p>
      ) : null}
    </div>
  );
}
