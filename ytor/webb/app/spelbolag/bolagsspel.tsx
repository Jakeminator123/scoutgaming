import { Marke, type Ton } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { Spelbild } from '../../delar/spelbild.tsx';
import { start } from '../../texter/spelbolag/start.ts';
import type { Spelkortet } from './[bolag]/spelen.ts';

const TON: Record<Spelkortet['lage'], Ton> = {
  oppet: 'godkant',
  pausat: 'varning',
  pausat_av_scout: 'varning',
  pausat_radering: 'varning',
  inte_oppnat: 'neutral',
};

const KORT = 'flex h-full min-w-0 flex-col overflow-hidden rounded-xl border bg-yta text-left text-skrift';
const LANK = 'border-faltkant transition-colors duration-150 hover:border-accent hover:bg-upphojd';

/** Ett av bolagets spel. Bara ett öppet spel är en länk, till sitt kort i lobbyn. */
export function Bolagsspel({ spel: { namn, ton, lage, href, fakta } }: { spel: Spelkortet }) {
  const innehall = (
    <>
      <div className={klassnamn('h-32 overflow-hidden sm:h-36 [&>svg]:size-full', href === null && 'opacity-50')}>
        <Spelbild ton={ton} />
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 className="min-w-0 text-xl wrap-anywhere">{namn}</h2>
          <Marke ton={TON[lage]}>{start.lage[lage]}</Marke>
        </div>
        <dl className="mt-auto grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-6 gap-y-3">
          {fakta.map((rad) => (
            <div key={rad.namn} className="min-w-0">
              <dt className="text-xs text-svag">{rad.namn}</dt>
              <dd className="mt-0.5 text-md font-medium tabular-nums">{rad.varde}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
  if (href === null) return <article className={klassnamn(KORT, 'border-linje')}>{innehall}</article>;
  return (
    <a href={href} className={klassnamn(KORT, LANK)}>
      {innehall}
    </a>
  );
}
