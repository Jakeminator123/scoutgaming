import { knappklass } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { STEG, type Stegid } from '../steg.ts';
import { studio } from '../texter/studio.ts';
import { Studiolank } from './studiolank.tsx';

/**
 * Förra och nästa steg, nederst på varje steg. Nästa är i lime. Med `lugn` har sidan redan en limeknapp, och då är Nästa grå.
 */
export function Stegnav({ id, lugn = false, className = '' }: { id: Stegid; lugn?: boolean; className?: string }) {
  const plats = STEG.findIndex((ett) => ett.id === id);
  const forra = STEG[plats - 1];
  const nasta = STEG[plats + 1];
  return (
    <nav aria-label={studio.bladdra} className={`flex flex-wrap items-center gap-x-2 gap-y-3 ${className}`}>
      {nasta ? (
        <Studiolank till={`/${nasta.id}`} className={knappklass({ slag: lugn ? 'sekundar' : 'primar', storlek: 'stor' })}>
          {studio.nasta(studio.steg[nasta.id].namn)}
          <PilHoger aria-hidden />
        </Studiolank>
      ) : null}
      {forra ? (
        <Studiolank till={`/${forra.id}`} className={knappklass({ slag: 'tyst', storlek: 'stor', className: 'first:-ml-7 max-[28rem]:-ml-7' })}>
          {studio.forra(studio.steg[forra.id].namn)}
        </Studiolank>
      ) : null}
    </nav>
  );
}
