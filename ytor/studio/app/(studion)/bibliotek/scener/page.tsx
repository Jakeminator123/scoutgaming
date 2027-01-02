import type { Tx } from '@scout/grund-databas';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import type { Scenpost } from '@scout/innehall-scener/format';
import { lasScenposter } from '@scout/innehall-scener/lagring';
import { Bildkort, Lankknapp, Sektion, Tomt, type Ton } from '@scout/visning-utseende';
import { Film } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { Arbetssida } from '../../../../delar/arbetssida.tsx';
import { BILDNAT } from '../../../../delar/bildnat.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { Utkastbild } from '../../../../delar/utkastbild.tsx';
import { lasFiler } from '../../../../filer.ts';
import { skyddadSida } from '../../../../sida.ts';
import { scener as ord } from '../../../../texter/scener.ts';
import { byggUtbud, type Utbud } from '../../../../utbud.ts';
import { Beskedet, LaggUndan } from './lagg-undan.tsx';
import { nyScenlank, type Scenkort, scenkort } from './scenkort.ts';

export const metadata: Metadata = { title: ord.rubrik };

/** lagret är början på adressen till scenernas bilder, se scenkort.ts. */
type Uppgifter = { poster: readonly Scenpost[]; utbud: Utbud; lagret: string | null };

const las = async (tx: Tx): Promise<Uppgifter> => {
  const { rum, film: lagret } = lasFiler();
  return { poster: await lasScenposter(tx), utbud: byggUtbud(rum, await lasFilmdealrar(tx)), lagret };
};

export default skyddadSida<Uppgifter>('/bibliotek/scener', ({ aktor, data: { poster, utbud, lagret } }) => {
  const framme = poster.filter(({ undanlagd }) => !undanlagd);
  const undan = poster.filter(({ undanlagd }) => undanlagd);
  return (
    <Skal aktor={aktor} aktuellt="scener">
      <Arbetssida rubrik={ord.rubrik} ingress={ord.ingress} atgarder={<Lankknapp href={nyScenlank(utbud)} slag="primar" storlek="stor">{ord.ny}</Lankknapp>}>
        <Beskedet undanlagda={undan.length}>
          {framme.length === 0 ? (
            <Tomt rubrik={ord.tomt} ikon={<Film aria-hidden />}>{ord.tomtRad}</Tomt>
          ) : (
            <section>
              <h2 className="sr-only">{ord.framme}</h2>
              <Korten namn={ord.framme} poster={framme} utbud={utbud} lagret={lagret} />
            </section>
          )}
          {undan.length === 0 ? null : (
            <Sektion rubrik={ord.undanlagda} rad={ord.undanlagdaRad}>
              <Korten namn={ord.undanlagda} poster={undan} utbud={utbud} lagret={lagret} />
            </Sektion>
          )}
        </Beskedet>
      </Arbetssida>
    </Skal>
  );
}, las);

const TON: Readonly<Record<Scenkort['lage'], Ton>> = { utkast: 'neutral', utlagd: 'godkant', andrad: 'accent', ofullstandig: 'varning' };

function Korten({ namn: listan, poster, utbud, lagret }: { namn: string } & Uppgifter) {
  return (
    <ul aria-label={listan} className={BILDNAT}>
      {poster.map((post) => {
        const { id, namn, lage, brister, utkast, bild, lank, utlagd } = scenkort(post, utbud, lagret);
        return (
          // Texten överst och knapparna nederst, så att korten i samma rad linjerar.
          <li key={id} className="min-w-0 [&>article>div]:content-between">
            <Bildkort
              // Bilden är samma länk som Öppna, för den som pekar. Tabben och skärmläsaren har knappen.
              bild={<a href={lank} tabIndex={-1} aria-hidden className="block"><Utkastbild utkast={utkast} utbud={utbud} bild={bild} /></a>}
              rubrik={namn}
              rad={brister.length === 0 ? undefined : brister.map((brist) => ord.brister[brist]).join(' ')}
              lage={{ ord: ord.lagen[lage], ton: TON[lage] }}
              atgard={
                <div className="flex w-full flex-wrap gap-2">
                  <Lankknapp href={lank}>
                    <span>
                      {ord.oppna}
                      <span className="sr-only"> {namn}</span>
                    </span>
                  </Lankknapp>
                  <LaggUndan id={id} namn={namn} undanlagd={post.undanlagd} utlagd={utlagd} />
                </div>
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
