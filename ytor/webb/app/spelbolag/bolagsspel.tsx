import { Lankknapp, Marke, type Ton } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { Spelbild } from '../../delar/spelbild.tsx';
import { kortleken as kortleksord } from '../../texter/kortleken.ts';
import { start } from '../../texter/spelbolag/start.ts';
import type { Spelknappar, Spelkortet } from './[bolag]/spelen.ts';
import { Lagesknapp } from './lagesknapp.tsx';

const TON: Record<Spelkortet['lage'], Ton> = {
  oppet: 'godkant',
  pausat: 'varning',
  pausat_av_scout: 'varning',
  pausat_radering: 'varning',
  inte_oppnat: 'neutral',
};

const KORT = 'flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-yta text-left text-skrift';
const LANK = 'border-faltkant transition-colors duration-150 hover:border-accent hover:bg-upphojd';

/**
 * Ett av bolagets spel. Bara ett öppet spel är en länk, till sitt kort i lobbyn. Knapparna och Kontrollera kortleken ligger på en
 * egen rad under, för de får inte ligga i en länk. En läsare har inga knappar, men kan kontrollera. bolag är bolagets adress.
 */
export function Bolagsspel({ spel, knappar, bolag }: { spel: Spelkortet; knappar: Spelknappar | null; bolag: string }) {
  const { id, namn, adress, lage, href, kortleken, bordBytt, fakta } = spel;
  const harRad = knappar !== null || kortleken !== null;
  const rubrik = `spel-${id}`;
  const innehall = (
    <>
      <div className={klassnamn('h-32 overflow-hidden sm:h-36 [&>svg]:size-full', href === null && 'opacity-50')}>
        <Spelbild ton={adress} />
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 id={rubrik} className="min-w-0 text-xl wrap-anywhere">{namn}</h2>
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
  const klass = klassnamn(KORT, harRad && 'rounded-b-none', href === null ? 'border-linje' : LANK);
  return (
    <article className="flex h-full min-w-0 flex-col">
      {href === null ? <div className={klass}>{innehall}</div> : <a href={href} className={klass}>{innehall}</a>}
      {harRad ? (
        <div className="flex flex-wrap gap-2 rounded-b-xl border border-t-0 border-linje bg-yta p-4 sm:px-5">
          {knappar?.valjDealer ? <p className="basis-full text-base">{start.nyDealer.rad}</p> : null}
          {bordBytt ? (
            <p className="basis-full pb-1 text-base">
              {start.bordBytt.rad}
              {knappar ? (
                <>
                  {' '}
                  <a href={`${knappar.andra}#bord`} aria-describedby={rubrik} className="rounded-md py-3 font-medium whitespace-nowrap underline underline-offset-4 hover:text-accent">
                    {start.bordBytt.lank}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {knappar ? (
            <Lankknapp href={knappar.andra} aria-describedby={rubrik}>{knappar.valjDealer ? start.nyDealer.knapp : start.andra}</Lankknapp>
          ) : null}
          {knappar?.lage ? (
            <Lagesknapp vag={`/api/spelbolag/${bolag}/spel/${adress}/lage`} namn={namn} beskrivs={rubrik} lage={knappar.lage} />
          ) : null}
          {kortleken ? <Lankknapp href={kortleken} aria-describedby={rubrik}>{kortleksord.rubrik}</Lankknapp> : null}
        </div>
      ) : null}
    </article>
  );
}
