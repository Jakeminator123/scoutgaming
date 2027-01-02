import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Scenutkast } from '@scout/innehall-scener/format';
import Image from 'next/image';
import { useId } from 'react';
import type { Utbud } from '../utbud.ts';
import { visningen } from '../valen.ts';

const FYLLER = 'absolute inset-0 size-full';
/** Fyller rutan, men utan egen bredd och höjd. Då visar webbläsaren ingenting när bilden inte laddar, i stället för sin trasiga ikon. */
export const OVER = 'absolute inset-0 size-auto max-h-full min-h-full max-w-full min-w-full object-cover';

// Bordet är rakt där dealern står, och runt och brett mot spelaren. Som i 3D-scenen går det ut utanför bilden.
const SKIVA = 'M52 236H588C668 258 716 306 732 384H-92C-76 306 -28 258 52 236Z';
/** Dealern bakom bordet, bara som en skugga: kroppen med händerna på filten, och huvudet. Bilden säger inte vem det är. */
const KROPPEN =
  'M300 120H340V144C344 154 356 158 378 162 420 168 440 186 450 220L462 262C466 276 456 284 442 284L388 288C374 288 368 276 380 270L412 262 404 236H236L228 262 260 270C272 276 266 288 252 288L198 284C184 284 174 276 178 262L190 220C200 186 220 168 262 162 284 158 296 154 300 144Z';
const HUVUDET = 'M320 36C347 36 358 56 357 82 356 110 340 130 320 130S284 110 283 82C282 56 293 36 320 36Z';
/** Platserna på filten, från vänster. */
const PLATSER = [[96, 318], [208, 340], [320, 347], [432, 340], [544, 318]] as const;

function Bakgrunden({ visning }: { visning: Bakgrundsvisning | null }) {
  if (visning?.slag === 'farg') return <div className={FYLLER} style={{ backgroundColor: visning.farg }} />;
  // Den grå studion är byggd i kod. Så ser också en bakgrund ut som inte längre finns att välja, och ett rum som inte har laddat.
  return (
    <div className={`${FYLLER} bg-upphojd`}>
      {/* unoptimized: Next hade annars hämtat bilden från studions egen adress, där den inte finns. */}
      {visning?.slag === 'rum' ? <Image src={visning.bild} alt="" width={640} height={360} unoptimized className={OVER} /> : null}
    </div>
  );
}

/**
 * En enkel bild av scenen, ritad ur valen: rummet eller färgen, en dealer som bara är en skugga, och bordet i sin färg. Ett val som inte
 * finns i utbudet lämnas tomt. Bilden är bara till för ögat: namnen på valen står i texten bredvid.
 *
 * `bild` är adressen till scenens riktiga bild. Den ligger över ritningen, som syns tills bilden har laddat och när den inte gör det.
 */
export function Utkastbild({ utkast, utbud, bild = null }: { utkast: Scenutkast; utbud: Utbud; bild?: string | null }) {
  const id = useId();
  const bord = utbud.bord.find((ett) => ett.id === utkast.bord);
  return (
    <div aria-hidden className="relative aspect-video w-full overflow-hidden bg-dampad">
      <Bakgrunden visning={visningen(utkast.bakgrund, utbud)} />
      <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" className={FYLLER}>
        <defs>
          <radialGradient id={`${id}ljus`} cx="50%" cy="18%" r="62%">
            <stop offset="0" stopColor="var(--color-skrift)" stopOpacity={0.22} />
            <stop offset="1" stopColor="var(--color-skrift)" stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`${id}morkt`} cx="50%" cy="42%" r="74%">
            <stop offset="0.45" stopColor="var(--color-bakgrund)" stopOpacity={0} />
            <stop offset="1" stopColor="var(--color-bakgrund)" stopOpacity={0.72} />
          </radialGradient>
          <linearGradient id={`${id}kant`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-skrift)" stopOpacity={0.5} />
            <stop offset="0.7" stopColor="var(--color-skrift)" stopOpacity={0.04} />
          </linearGradient>
          <radialGradient id={`${id}filt`} cx="50%" cy="-10%" r="95%">
            <stop offset="0" stopColor="var(--color-skrift)" stopOpacity={0.26} />
            <stop offset="1" stopColor="var(--color-bakgrund)" stopOpacity={0.4} />
          </radialGradient>
        </defs>
        <rect width={640} height={360} fill={`url(#${id}ljus)`} />
        {bord ? (
          <>
            <path d={SKIVA} fill={bord.filt} stroke={bord.tra} strokeWidth={14} strokeLinejoin="round" paintOrder="stroke" />
            <path d={SKIVA} fill={`url(#${id}filt)`} />
            <g fill="none" stroke={bord.tryck}>
              <path d="M92 274Q320 322 548 274" strokeWidth={2.5} opacity={0.6} />
              {PLATSER.map(([x, y]) => (
                <ellipse key={x} cx={x} cy={y} rx={30} ry={11} strokeWidth={1.5} opacity={0.45} />
              ))}
            </g>
          </>
        ) : null}
        <g className="fill-dampad" stroke={`url(#${id}kant)`} strokeWidth={1.5}>
          <path d={KROPPEN} />
          <path d={HUVUDET} />
        </g>
        <rect width={640} height={360} fill={`url(#${id}morkt)`} />
      </svg>
      {bild === null ? null : <Image src={bild} alt="" width={1280} height={720} unoptimized className={OVER} />}
    </div>
  );
}
