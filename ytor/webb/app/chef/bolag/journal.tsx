import { Fel, Lankknapp, Listrad, Tomt } from '@scout/visning-utseende';
import type { ReactElement } from 'react';
import { journal as ord } from '../../../texter/chef/journal.ts';
import { tidpunkt } from '../konton/handelser.ts';
import { aldrelank, journalbesked, JOURNALENS_PLATS, type Journalsida } from './journalen.ts';

/** Listan utan rubrik: den står på sidan. las är null när den inte gick att läsa. vag är sidans egen adress. */
export function Journal({ las, vag }: { las: Journalsida | null; vag: string }): ReactElement {
  const besked = journalbesked(las);
  const nasta = las?.nasta ?? null;
  return (
    <div id={JOURNALENS_PLATS} className="grid scroll-mt-6 justify-items-start gap-6">
      {besked === null ? (
        <ul aria-label={ord.rubrik} className="grid w-full gap-2">
          {las?.rader.map(({ nr, vid, vem, vad, om, bolag }) => (
            <Listrad
              key={nr}
              rubrik={vad}
              rad={
                <>
                  <p className="empty:hidden">{[...new Set([om, bolag])].filter((namn) => namn !== null).join(' · ')}</p>
                  <p className="mt-1 tabular-nums">
                    {tidpunkt(vid)} · {vem ?? ord.olast.rubrik}
                  </p>
                </>
              }
            />
          ))}
        </ul>
      ) : (
        <div className="w-full">{besked.fel ? <Fel rubrik={besked.rubrik}>{besked.rad}</Fel> : <Tomt rubrik={besked.rubrik} />}</div>
      )}
      {nasta === null ? null : <Lankknapp href={aldrelank(vag, nasta)}>{ord.aldre}</Lankknapp>}
    </div>
  );
}
