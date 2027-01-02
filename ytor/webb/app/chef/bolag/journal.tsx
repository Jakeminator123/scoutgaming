import { knappklass } from '@scout/visning-utseende';
import Link from 'next/link';
import type { ReactElement } from 'react';
import { Arbetsrad, Listbesked, Radlista } from '../../../delar/arbetsrad.tsx';
import { journal as ord } from '../../../texter/chef/journal.ts';
import { tidpunkt } from '../konton/handelser.ts';
import { aldrelank, journalbesked, type Journalsida } from './journalen.ts';

/** Listan utan rubrik: den står på sidan. las är null när den inte gick att läsa. vag är sidans egen adress. */
export function Journal({ las, vag }: { las: Journalsida | null; vag: string }): ReactElement {
  const besked = journalbesked(las);
  const nasta = las?.nasta ?? null;
  if (besked !== null) return <Listbesked rubrik={besked.rubrik}>{besked.rad}</Listbesked>;
  return (
    <>
      <Radlista namn={ord.rubrik}>
        {las?.rader.map(({ nr, vid, vem, vad, om, bolag }) => (
          <Arbetsrad
            key={nr}
            liten
            namn={vad}
            fakta={[...new Set([om, bolag]), tidpunkt(vid), vem ?? ord.olast.rubrik]}
          />
        ))}
      </Radlista>
      {nasta === null ? null : (
        <Link href={aldrelank(vag, nasta)} prefetch={false} transitionTypes={['framat']} className={knappklass({ storlek: 'stor', className: 'self-start' })}>
          {ord.aldre}
        </Link>
      )}
    </>
  );
}
