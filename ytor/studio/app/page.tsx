import type { Tx } from '@scout/grund-databas';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { lasScenposter } from '@scout/innehall-scener/lagring';
import { Uppslag } from '@scout/visning-uppslag';
import { knappklass, MENYORD } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { Dragrad } from '../delar/dragrad.tsx';
import { Lankrad, RADPIL } from '../delar/rad.tsx';
import { Scenbilden, Scentext } from '../delar/scenen.tsx';
import { Skal } from '../delar/skal.tsx';
import { Studiolank } from '../delar/studiolank.tsx';
import { lasFiler } from '../filer.ts';
import { senasteArbetet, type Senastkort } from '../senaste.ts';
import { skyddadSida } from '../sida.ts';
import { avdelningar } from '../steg.ts';
import { scener as scenord } from '../texter/scener.ts';
import { studio } from '../texter/studio.ts';
import { tagningsplan } from '../texter/tagningsplan.ts';
import { byggUtbud, type Utbud } from '../utbud.ts';

type Uppgifter = { utbud: Utbud; senaste: readonly Senastkort[]; nu: Date };

const las = async (tx: Tx): Promise<Uppgifter> => {
  const { rum, film: lagret } = lasFiler();
  const utbud = byggUtbud(rum, await lasFilmdealrar(tx));
  return { utbud, senaste: senasteArbetet(await lasScenposter(tx), utbud, lagret), nu: new Date() };
};

export default skyddadSida<Uppgifter>('/', ({ aktor, data: { utbud, senaste, nu } }) => (
  <Skal aktor={aktor}>
    <main>
      {/* Dealern är halvt hologram: här blir den till. */}
      <Uppslag vy="portratt" tryck="blackjack" bord="grafit" dealer="grafit" holo={0.5} rubrik={studio.rubrik}>
        <ul className="mt-3 border-t border-linje">
          {avdelningar.map(({ id, steg }) => (
            <Lankrad key={id} till={`/${steg[0]!.id}`} namn={studio.avdelningar[id].namn}>
              <p className="mt-1.5 text-md text-pretty text-skrift/85">{studio.avdelningar[id].rad}</p>
              <p className="mt-1 text-base text-svag">{studio.stegen(steg)}</p>
            </Lankrad>
          ))}
        </ul>
        <Studiolank till="/3-rorelser/tagningsplan" className={`${MENYORD} -ml-3.5 self-start`}>
          {tagningsplan.rubrik}
        </Studiolank>
      </Uppslag>
      <Senaste korten={senaste} utbud={utbud} nu={nu} />
    </main>
  </Skal>
), las);

/** Scenerna som sparades senast, stora och i en rad som man drar i sidled. Hela bilden leder till scenen i steg 4. Delen går som en ridå över rummet. */
function Senaste({ korten, utbud, nu }: { korten: readonly Senastkort[]; utbud: Utbud; nu: Date }) {
  return (
    <section className="relative bg-linear-to-b from-transparent to-bakgrund to-[5rem] pt-24 pb-24 staende:pt-4 staende:pb-16">
      <header className="glid-in flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-kant">
        <div className="min-w-0">
          <h2 className="text-sidrubrik">{studio.senaste.rubrik}</h2>
          {korten.length === 0 ? <p className="mt-4 max-w-[44ch] text-lg text-pretty text-skrift/85">{studio.senaste.tomt}</p> : null}
        </div>
        {korten.length === 0 ? null : (
          <Studiolank till="/bibliotek/scener" className={knappklass({ slag: 'tyst', className: 'max-sm:-ml-5' })}>
            {studio.senaste.alla}
            <PilHoger aria-hidden />
          </Studiolank>
        )}
      </header>
      {korten.length === 0 ? null : (
        <div className="glid-in mt-9 staende:mt-6">
          <Dragrad namn={studio.senaste.rubrik}>
            {korten.map((kort) => (
              <li key={kort.id} className="group relative w-[min(84vw,46rem)] shrink-0 snap-start">
                <Scenbilden utkast={kort.utkast} utbud={utbud} bild={kort.bild} />
                <div className="mt-5 flex items-start gap-5">
                  <Scentext namn={kort.namn} rader={[studio.senaste.sparad(kort.sparad, nu), scenord.lagen[kort.lage]]} brister={kort.brister}>
                    <a href={kort.lank} className="after:absolute after:inset-0 after:rounded-lg">
                      <span className="sr-only">{studio.senaste.fortsatt} </span>
                      {kort.namn}
                    </a>
                  </Scentext>
                  <PilHoger aria-hidden className={`${RADPIL} mt-1`} />
                </div>
              </li>
            ))}
          </Dragrad>
        </div>
      )}
    </section>
  );
}
