import type { Bakgrundsval, Bordsval } from '@scout/innehall-scener/format';
import { Overbild } from '../../delar/overbild.tsx';

/** Bilden i ett val: bakgrundens färg och bordets filt, ritade. bild ligger över, och laddar den inte syns ritningen. En person ritas aldrig. */
export function Valbild({ bild, visning, bord }: { bild: string | null; visning?: Bakgrundsval['visning']; bord?: Bordsval['bord'] }) {
  return (
    <>
      <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden className="bg-upphojd">
        {visning?.slag === 'farg' ? <rect width={320} height={180} fill={visning.farg} /> : null}
        {bord ? (
          <>
            <path d="M26 98H294C323 107 342 134 348 186H-28C-22 134-3 107 26 98Z" fill={bord.filt} stroke={bord.tra} strokeWidth={11} strokeLinejoin="round" />
            <path d="M59 122Q160 152 261 122" fill="none" stroke={bord.tryck} strokeWidth={2} />
          </>
        ) : null}
      </svg>
      <Overbild bild={bild} />
    </>
  );
}
