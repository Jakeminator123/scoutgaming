import { laget, type Ruta as Kartruta, type Urval } from './karta.ts';
import { Ruta } from './ruta.tsx';

/** Rutorna som inte ligger i rutnätet, med sina namn. */
export function Rutrad({ namn, rutor, urval, vald, onVal }: { namn: string; rutor: readonly Kartruta[]; urval: Urval; vald: string | null; onVal: (id: string) => void }) {
  return (
    <ul aria-label={namn} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-2">
      {rutor.map((ruta) => (
        <li key={ruta.id} className="grid min-w-0">
          <Ruta ruta={ruta} lage={laget(ruta, urval)} vald={ruta.id === vald} medNamn onVal={onVal} />
        </li>
      ))}
    </ul>
  );
}
