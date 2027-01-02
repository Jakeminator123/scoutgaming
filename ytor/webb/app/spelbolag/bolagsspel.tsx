import { knappklass } from '@scout/visning-utseende';
import Link from 'next/link';
import { Arbetsrad, Avvikelse, RADORD } from '../../delar/arbetsrad.tsx';
import { kortleken as kortleksord } from '../../texter/kortleken.ts';
import { start } from '../../texter/spelbolag/start.ts';
import type { Spelknappar, Spelkortet } from './[bolag]/spelen.ts';
import { Lagesknapp } from './lagesknapp.tsx';

/** Gränsen och språket säger själva vad de är. */
const UTAN_ORD: ReadonlySet<string> = new Set([start.kort.grans, start.kort.sprak]);
/** En mening mellan raden och dess knappar. */
const MENING = 'basis-full pl-3 text-md text-pretty text-skrift/90';

/**
 * Ett av bolagets spel. Bara ett öppet spel är en länk, till sin plats i lobbyn. En läsare har inga knappar, men kan kontrollera
 * kortleken. bolag är bolagets adress.
 */
export function Bolagsspel({ spel, knappar, bolag }: { spel: Spelkortet; knappar: Spelknappar | null; bolag: string }) {
  const { id, namn, adress, lage, href, kortleken, bordBytt, fakta } = spel;
  const rubrik = `spel-${id}`;
  const dit = { prefetch: false, transitionTypes: ['framat'], 'aria-describedby': rubrik };
  return (
    <Arbetsrad
      id={rubrik}
      rum={adress}
      namn={namn}
      href={href ?? undefined}
      fakta={fakta.map((rad) => (UTAN_ORD.has(rad.namn) ? rad.varde : `${rad.namn}: ${rad.varde}`))}
      lage={lage === 'oppet' ? start.lage[lage] : <Avvikelse>{start.lage[lage]}</Avvikelse>}
      knappar={
        knappar === null && kortleken === null && !bordBytt ? undefined : (
          <>
            {knappar?.valjDealer ? <p className={MENING}>{start.nyDealer.rad}</p> : null}
            {bordBytt ? (
              <p className={MENING}>
                {start.bordBytt.rad}
                {knappar ? (
                  <>
                    {' '}
                    <Link {...dit} href={`${knappar.andra}#bord`} className="rounded-md py-3 font-medium whitespace-nowrap underline underline-offset-4">
                      {start.bordBytt.lank}
                    </Link>
                  </>
                ) : null}
              </p>
            ) : null}
            {knappar ? (
              <Link {...dit} href={knappar.andra} className={knappklass(knappar.valjDealer ? { className: 'ml-3' } : { slag: 'tyst', className: RADORD })}>
                {knappar.valjDealer ? start.nyDealer.knapp : start.andra}
              </Link>
            ) : null}
            {knappar?.lage ? (
              <Lagesknapp vag={`/api/spelbolag/${bolag}/spel/${adress}/lage`} namn={namn} beskrivs={rubrik} lage={knappar.lage} />
            ) : null}
            {kortleken ? <Link {...dit} href={kortleken} className={knappklass({ slag: 'tyst', className: RADORD })}>{kortleksord.rubrik}</Link> : null}
          </>
        )
      }
    />
  );
}
