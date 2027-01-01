import { Marke } from '@scout/visning-utseende';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Halskal } from './karta.ts';

/** Varför rutan är ett hål. */
export function Halet({ skal }: { skal: Halskal }) {
  return (
    <div data-halskal={skal} className="flex min-w-0 flex-col items-start gap-2">
      <Marke ton="varning">{skal === 'bortvald' ? ord.halet.bortvald : ord.halet.saknas}</Marke>
      <p className="text-md text-pretty">{ord.skal[skal]}</p>
    </div>
  );
}
