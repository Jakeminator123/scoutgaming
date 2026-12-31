import { Fel, Kort, Lankknapp, Listrad, Sektion, Tomt } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { Metadata } from 'next';
import { lasVem } from '../../delar/spelare.ts';
import { Spelarsida } from '../../delar/spelarsida.tsx';
import { skyddadSida } from '../../sida.ts';
import { bordet } from '../../texter/spelare/bordet.ts';
import { historik } from '../../texter/spelare/historik.ts';
import { hemmet } from '../profil/spelaruppgifter.ts';
import { type Historiken, lasHistoriken, type Summa, visaHistoriken } from './historiken.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: historik[(await lasVem()).sprak].rubrik };
}

// Spelarens egna summor och rundor. Läsningen tar inget id: allt följer kontot som är inne.
export default skyddadSida<'/historik', Historiken>(
  '/historik',
  ({ data }) => {
    const { sprak } = data.spelare;
    const ord = historik[sprak];
    const { summor, rader, fler } = visaHistoriken(data, sprak);
    return (
      <Spelarsida har="/historik" rubrik={ord.rubrik} uppgifter={data}>
        {summor ? (
          <Sektion rubrik={ord.summor.rubrik}>
            <Kort>
              {/* På en dator alla sex: antalen överst, beloppen under. På en telefon två, så att rundorna syns i första skärmen. */}
              <dl className={TALEN}>
                {summor.map((summa) => (
                  <Tal key={summa.namn} {...summa} className={summa.forst ? undefined : 'max-md:hidden'} />
                ))}
              </dl>
              <details className="group mt-1 -mb-3 md:hidden">
                <summary className="-mx-3 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md border border-transparent px-3 text-md font-medium hover:bg-upphojd [&::-webkit-details-marker]:hidden">
                  {ord.summor.mer}
                  <PilNer aria-hidden className="size-4 text-svag transition-transform duration-150 group-open:rotate-180" />
                </summary>
                <dl className={klassnamn(TALEN, 'pt-2 pb-4')}>
                  {summor.map((summa) => (summa.forst ? null : <Tal key={summa.namn} {...summa} />))}
                </dl>
              </details>
            </Kort>
          </Sektion>
        ) : (
          <Fel rubrik={ord.olast.rubrik}>{ord.olast.rad}</Fel>
        )}
        {rader.length > 0 ? (
          <Sektion rubrik={ord.rundor} rad={fler ? ord.senaste(antal(rader.length, sprak)) : undefined}>
            <ul aria-label={ord.rundor} className="grid gap-2">
              {rader.map((rad) => (
                <Listrad
                  key={rad.nyckel}
                  rubrik={rad.spel}
                  rad={
                    <>
                      <p>{rad.nar}</p>
                      <p className="mt-1 flex flex-wrap gap-x-4 tabular-nums">
                        <span>
                          {ord.insats} {rad.insats}
                        </span>
                        <span>
                          {ord.ater} {rad.ater}
                        </span>
                      </p>
                    </>
                  }
                  atgarder={
                    // Ordet bär utfallet. Färgen förstärker bara vinsten.
                    <p className={rad.utfall === 'vinst' ? 'text-md text-godkant tabular-nums' : 'text-md tabular-nums'}>
                      {rad.utfall ? `${ord.utfall[rad.utfall]} ` : ''}
                      {rad.netto}
                    </p>
                  }
                />
              ))}
            </ul>
          </Sektion>
        ) : null}
        {/* Bara när summorna gick att läsa: annars vet vi inte att det är tomt. */}
        {rader.length === 0 && summor ? (
          <Tomt
            rubrik={ord.tomt.rubrik}
            atgard={
              <Lankknapp href={hemmet(data.bolag).lobby} slag="primar">
                {bordet[sprak].lobby}
              </Lankknapp>
            }
          >
            {ord.tomt.rad}
          </Tomt>
        ) : null}
      </Spelarsida>
    );
  },
  lasHistoriken,
);

// Inre -----------------------------------------------------------------------------------------------------------

/** Två i bredd på en telefon när de ryms, annars under varandra. Då bryts inget belopp mitt i. */
const TALEN = 'flex flex-wrap gap-x-4 gap-y-5 md:grid md:grid-cols-3 md:gap-x-6';

function Tal({ namn, varde, className }: Pick<Summa, 'namn' | 'varde'> & { className?: string | undefined }) {
  return (
    <div className={klassnamn('min-w-28 md:min-w-0', className)}>
      <dt className="text-sm text-svag">{namn}</dt>
      <dd className="mt-1 font-tal text-lg wrap-anywhere tabular-nums">{varde}</dd>
    </div>
  );
}
