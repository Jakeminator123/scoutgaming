import { Knapp, Rullista, Segment } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Urval } from './karta.ts';

const ALLA = 'alla';

type Val = {
  urval: Urval;
  nivaer: readonly number[];
  baraSaknas: boolean;
  onUrval: (urval: Urval) => void;
  onBaraSaknas: (bara: boolean) => void;
};

/** Vad som räknas, och om det som finns ska döljas. Det sista ändrar aldrig en summa. */
export function Filtren({ urval, nivaer, baraSaknas, onUrval, onBaraSaknas }: Val) {
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-x-5 gap-y-4 max-sm:w-full">
      <div className="w-full min-w-0 sm:w-80">
        <Segment
          etikett={ord.visa}
          val={(['kravs', 'allt'] as const).map((varde) => ({ varde, namn: ord.bara[varde] }))}
          valt={urval.bara}
          onByt={(bara) => onUrval({ ...urval, bara })}
        />
      </div>
      <Rullista
        etikett={ord.niva}
        val={[{ varde: ALLA, namn: ord.allaNivaer }, ...nivaer.map((niva) => ({ varde: String(niva), namn: ord.uppTill(niva) }))]}
        valt={urval.hogstaNiva === null ? ALLA : String(urval.hogstaNiva)}
        onByt={(varde) => onUrval({ ...urval, hogstaNiva: varde === ALLA ? null : Number(varde) })}
        className="w-full min-w-0 sm:w-44"
      />
      <Knapp aria-pressed={baraSaknas} ikon={baraSaknas ? <Bock aria-hidden /> : undefined} onClick={() => onBaraSaknas(!baraSaknas)}>
        {ord.baraSaknas}
      </Knapp>
    </div>
  );
}
