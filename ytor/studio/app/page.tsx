import type { Tx } from '@scout/grund-databas';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { lasScenposter } from '@scout/innehall-scener/lagring';
import { Bildkort, Kort, Lankknapp, Sektion, Sida, type Ton } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { Skal } from '../delar/skal.tsx';
import { Utkastbild } from '../delar/utkastbild.tsx';
import { lasFiler } from '../filer.ts';
import { senasteArbetet, type Senastkort } from '../senaste.ts';
import { skyddadSida } from '../sida.ts';
import { avdelningar, studioadress } from '../steg.ts';
import { scener as scenord } from '../texter/scener.ts';
import { studio } from '../texter/studio.ts';
import { tagningsplan } from '../texter/tagningsplan.ts';
import { byggUtbud, type Utbud } from '../utbud.ts';
import type { Scenkort } from './(studion)/bibliotek/scener/scenkort.ts';

type Uppgifter = { utbud: Utbud; senaste: readonly Senastkort[]; nu: Date };

const las = async (tx: Tx): Promise<Uppgifter> => {
  const { rum, film: lagret } = lasFiler();
  const utbud = byggUtbud(rum, await lasFilmdealrar(tx));
  return { utbud, senaste: senasteArbetet(await lasScenposter(tx), utbud, lagret), nu: new Date() };
};

export default skyddadSida<Uppgifter>('/', ({ aktor, data: { utbud, senaste, nu } }) => (
  <Skal aktor={aktor}>
    <Sida rubrik={studio.rubrik}>
      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        {avdelningar.map(({ id, steg }) => (
          <Kort
            key={id}
            className="relative flex flex-col gap-3 p-[min(1.5rem,6vw)] transition-colors duration-150 hover:border-faltkant hover:bg-upphojd sm:p-8"
          >
            <h2 className="text-2xl">
              {/* Hela kortet går att trycka på, som i Listrad. */}
              <a href={studioadress(`/${steg[0]!.id}`)} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 after:absolute after:inset-0 after:rounded-lg">
                {studio.avdelningar[id].namn}
                <PilHoger aria-hidden className="size-6 shrink-0 text-accent" />
              </a>
            </h2>
            <p className="text-lg text-pretty">{studio.avdelningar[id].rad}</p>
            <p className="text-base text-svag">{studio.stegen(steg)}</p>
            {id === 'studion' ? (
              // Över kortets länk, så att knappen går att trycka på.
              <Lankknapp href={studioadress('/3-rorelser/tagningsplan')} className="z-10 mt-2 self-start wrap-anywhere">
                {tagningsplan.rubrik}
              </Lankknapp>
            ) : null}
          </Kort>
        ))}
      </div>
      <Sektion rubrik={studio.senaste.rubrik} rad={senaste.length === 0 ? studio.senaste.tomt : studio.senaste.rad}>
        {senaste.length === 0 ? null : (
          <>
            <Senaste korten={senaste} utbud={utbud} nu={nu} />
            <Lankknapp href={studioadress('/bibliotek/scener')} className="mt-5 wrap-anywhere">
              {studio.senaste.alla}
            </Lankknapp>
          </>
        )}
      </Sektion>
    </Sida>
  </Skal>
), las);

const TON: Readonly<Record<Scenkort['lage'], Ton>> = { utkast: 'neutral', utlagd: 'godkant', andrad: 'accent', ofullstandig: 'varning' };

/** Samma kort som i Dina scener, med dagen den sparades och Fortsätt i stället för Öppna. */
function Senaste({ korten, utbud, nu }: { korten: readonly Senastkort[]; utbud: Utbud; nu: Date }) {
  return (
    <ul aria-label={studio.senaste.rubrik} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {korten.map(({ id, namn, lage, brister, utkast, bild, lank, sparad }) => (
        // Texten överst och knappen nederst, så att korten i samma rad linjerar.
        <li key={id} className="min-w-0 [&>article>div]:content-between">
          <Bildkort
            bild={<Utkastbild utkast={utkast} utbud={utbud} bild={bild} />}
            rubrik={namn}
            rad={[studio.senaste.sparad(sparad, nu), ...brister.map((brist) => scenord.brister[brist])].join(' ')}
            lage={{ ord: scenord.lagen[lage], ton: TON[lage] }}
            atgard={
              <Lankknapp href={lank}>
                <span>
                  {studio.senaste.fortsatt}
                  <span className="sr-only"> {namn}</span>
                </span>
              </Lankknapp>
            }
          />
        </li>
      ))}
    </ul>
  );
}
