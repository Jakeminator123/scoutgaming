import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Scenutkast } from '@scout/innehall-scener/format';
import Image from 'next/image';
import type { Utbud } from '../utbud.ts';
import { visningen } from '../valen.ts';

// Samma bord som i scenbild.tsx: rakt där dealern står, och runt och brett mot spelaren.
const SKIVA = 'M66 232H574C640 252 684 300 700 372H-60C-44 300 0 252 66 232Z';
const FYLLER = 'absolute inset-0 size-full';
/** Fyller också rutan, men utan egen bredd och höjd. Då visar webbläsaren ingenting när bilden inte laddar, i stället för sin trasiga ikon. */
const OVER = 'absolute inset-0 size-auto max-h-full min-h-full max-w-full min-w-full object-cover';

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
 *
 * `bild` är adressen till scenens riktiga bild. Den ligger över ritningen, som syns tills bilden har laddat och när den inte gör det.
 */
export function Utkastbild({ utkast, utbud, bild = null }: { utkast: Scenutkast; utbud: Utbud; bild?: string | null }) {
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
      {bild === null ? null : <Image src={bild} alt="" width={1280} height={720} unoptimized className={OVER} />}
    </div>
  );
}
