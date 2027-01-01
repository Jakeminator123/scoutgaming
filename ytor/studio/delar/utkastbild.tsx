import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Scenutkast } from '@scout/innehall-scener/format';
import Image from 'next/image';
import type { Utbud } from '../utbud.ts';
import { visningen } from '../valen.ts';

// Samma bord som i scenbild.tsx: rakt där dealern står, och runt och brett mot spelaren.
const SKIVA = 'M66 232H574C640 252 684 300 700 372H-60C-44 300 0 252 66 232Z';
const FYLLER = 'absolute inset-0 size-full';

function Bakgrunden({ visning }: { visning: Bakgrundsvisning | null }) {
  if (visning?.slag === 'farg') return <div className={FYLLER} style={{ backgroundColor: visning.farg }} />;
  // Den grå studion är byggd i kod. Så ser också en bakgrund ut som inte längre finns att välja.
  if (!visning || visning.slag === 'studio') return <div className={`${FYLLER} bg-upphojd`} />;
  // unoptimized: Next hade annars hämtat bilden från studions egen adress, där den inte finns.
  return <Image src={visning.bild} alt="" width={640} height={360} unoptimized className={`${FYLLER} object-cover`} />;
}

/**
 * En enkel bild av scenen, ritad ur valen: rummet eller färgen, och bordet i sin färg. Ett val som inte finns i utbudet lämnas
 * tomt. Bilden är bara till för ögat: namnen på valen står i texten bredvid.
 */
export function Utkastbild({ utkast, utbud }: { utkast: Scenutkast; utbud: Utbud }) {
  const bord = utbud.bord.find(({ id }) => id === utkast.bord);
  return (
    <div aria-hidden className="relative aspect-video w-full overflow-hidden">
      <Bakgrunden visning={visningen(utkast.bakgrund, utbud)} />
      {bord ? (
        <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" className={FYLLER}>
          <path d={SKIVA} fill={bord.filt} stroke={bord.tra} strokeWidth={20} strokeLinejoin="round" paintOrder="stroke" />
          <path d="M120 262Q320 330 520 262" fill="none" stroke={bord.tryck} strokeWidth={3} opacity={0.7} />
        </svg>
      ) : null}
    </div>
  );
}
