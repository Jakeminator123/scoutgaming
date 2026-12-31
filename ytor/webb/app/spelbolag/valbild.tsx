import type { Bakgrundsval, Bordsval } from '@scout/innehall-scener/format';
import Image from 'next/image';

/** Bilden i ett val. Utan fil ritas bakgrundens färg och bordets filt. En person ritas aldrig. */
export function Valbild({ bild, visning, bord }: { bild: string | null; visning?: Bakgrundsval['visning']; bord?: Bordsval['bord'] }) {
  // unoptimized: Next hade annars hämtat bilden från webbens egen adress, där den inte finns.
  if (bild !== null) return <Image src={bild} alt="" width={320} height={180} unoptimized />;
  return (
    <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden className="bg-upphojd">
      {visning?.slag === 'farg' ? <rect width={320} height={180} fill={visning.farg} /> : null}
      {bord ? (
        <>
          <path d="M26 98H294C323 107 342 134 348 186H-28C-22 134-3 107 26 98Z" fill={bord.filt} stroke={bord.tra} strokeWidth={11} strokeLinejoin="round" />
          <path d="M59 122Q160 152 261 122" fill="none" stroke={bord.tryck} strokeWidth={2} />
        </>
      ) : null}
    </svg>
  );
}
