import type { LobbySpel } from '@scout/grund-publicering/lobbyform';
import { Marke } from '@scout/visning-utseende';
import { belopp } from '@scout/visning-utseende/belopp';
import { Bock } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Link from 'next/link';
import { lobby } from '../texter/spelare/lobby.ts';
import type { Sprak } from '../texter/sprak.ts';
import { Overbild } from './overbild.tsx';
import { Spelbild } from './spelbild.tsx';

export type Kortspel = Pick<LobbySpel, 'namn' | 'adress' | 'sprak' | 'valuta' | 'minMinor' | 'maxMinor'>;

const KORT = 'group flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-faltkant bg-bakgrund/70 text-left text-skrift backdrop-blur';
// Marginalen gör att Ditt val, som ligger kvar nederst, aldrig täcker kortet som har fokus.
const LANK = 'scroll-mb-48 transition-[border-color,translate] duration-200 hover:-translate-y-1 hover:border-accent';

/**
 * Ett spelbord i en lobby. Med href går det att välja, utan är det bara en bild av kortet. bild är adressen till scenens bild,
 * ur bildadress på servern. Den ligger över den ritade, som syns när bilden saknas eller inte laddar.
 * Rutan har bildens form, så att bordet under dealern syns.
 */
export function Spelkort({ spel, sprak, bild, href, vald = false }: { spel: Kortspel; sprak: Sprak; bild: string | null; href?: string; vald?: boolean }) {
  const ord = lobby[sprak].kort;
  const klass = klassnamn(KORT, href !== undefined && LANK, vald && 'border-accent ring-1 ring-accent');
  const innehall = (
    <>
      <div className="relative aspect-video overflow-hidden [&>svg:first-child]:size-full">
        <Spelbild ton={spel.adress} />
        <Overbild bild={bild} />
        {/* Tät botten och ett ord, så att valet inte bara är en färg. */}
        {vald ? (
          <Marke className="absolute top-3 right-3 border-accent bg-bakgrund px-2.5 text-xs text-accent">
            <Bock aria-hidden className="mr-1 inline size-3.5 align-[-0.15em]" strokeWidth={3} />
            {ord.valt}
          </Marke>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <h2 className="text-2xl wrap-anywhere">{spel.namn}</h2>
        <dl className="mt-auto flex flex-wrap gap-x-8 gap-y-3">
          <Fakta namn={ord.insats}>{ord.franTill(belopp(spel.minMinor, spel.valuta, sprak), belopp(spel.maxMinor, spel.valuta, sprak))}</Fakta>
          <Fakta namn={ord.sprak}>{ord.spraknamn[spel.sprak]}</Fakta>
        </dl>
      </div>
    </>
  );
  if (href === undefined) return <article className={klass}>{innehall}</article>;
  // Sidan står kvar där den är när ett bord väljs. Lobbyn läses först vid trycket.
  return (
    <Link href={href} prefetch={false} scroll={false} aria-current={vald || undefined} className={klass}>
      {innehall}
    </Link>
  );
}

function Fakta({ namn, children }: { namn: string; children: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-svag">{namn}</dt>
      <dd className="mt-0.5 font-rubrik text-lg leading-tight font-medium tabular-nums">{children}</dd>
    </div>
  );
}
