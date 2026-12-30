import { Lankknapp } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { STEG, type Stegid, studioadress } from '../steg.ts';
import { studio } from '../texter/studio.ts';

/** Förra och nästa steg, nederst på varje steg. */
export function Stegnav({ id }: { id: Stegid }) {
  const plats = STEG.findIndex((ett) => ett.id === id);
  const forra = STEG[plats - 1];
  const nasta = STEG[plats + 1];
  return (
    <nav aria-label={studio.bladdra} className="flex flex-wrap items-center gap-3 max-sm:flex-col max-sm:items-stretch">
      {forra ? (
        <Lankknapp href={studioadress(`/${forra.id}`)} storlek="stor">
          {studio.forra(studio.steg[forra.id].namn)}
        </Lankknapp>
      ) : null}
      {nasta ? (
        <Lankknapp href={studioadress(`/${nasta.id}`)} slag="primar" storlek="stor" ikonEfter={<PilHoger aria-hidden />}>
          {studio.nasta(studio.steg[nasta.id].namn)}
        </Lankknapp>
      ) : null}
    </nav>
  );
}
