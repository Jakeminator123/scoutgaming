import { knappklass, Listrad } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import { PilNer, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { Metadata } from 'next';
import Link from 'next/link';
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
      <Spelarsida har="/historik" vy="sida" rubrik={ord.rubrik} uppgifter={data}>
        {summor ? (
          <section>
            <h2 className="text-md text-svag">{ord.summor.rubrik}</h2>
            {/* På en dator alla sex: antalen överst, beloppen under. På en telefon två, så att rundorna syns i första skärmen. */}
            <dl className={klassnamn(TALEN, 'mt-3')}>
              {summor.map((summa) => (
                <Tal key={summa.namn} {...summa} className={summa.forst ? undefined : 'max-md:hidden'} />
              ))}
            </dl>
            <details className="group mt-1 md:hidden">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-md font-medium text-skrift/80 hover:text-skrift [&::-webkit-details-marker]:hidden">
                {ord.summor.mer}
                <PilNer aria-hidden className="size-4 text-svag transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <dl className={klassnamn(TALEN, 'pt-1 pb-2')}>
                {summor.map((summa) => (summa.forst ? null : <Tal key={summa.namn} {...summa} />))}
              </dl>
            </details>
          </section>
        ) : (
          <div role="alert" className="flex items-start gap-3 text-md">
            <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0 text-fel" />
            <p>
              <span className="font-medium">{ord.olast.rubrik}.</span> {ord.olast.rad}
            </p>
          </div>
        )}
        {rader.length > 0 ? (
          <section>
            <h2 className="text-md text-svag">{ord.rundor}</h2>
            {fler ? <p className="mt-1 text-base text-svag">{ord.senaste(antal(rader.length, sprak))}</p> : null}
            <ul aria-label={ord.rundor} className="mt-3 border-y border-linje">
              {rader.map((rad) => (
                <Listrad
                  key={rad.nyckel}
                  rubrik={rad.spel}
                  rad={
                    <p className="flex flex-wrap gap-x-4 tabular-nums">
                      <span>{rad.nar}</span>
                      <span>
                        {ord.insats} {rad.insats}
                      </span>
                      <span>
                        {ord.ater} {rad.ater}
                      </span>
                    </p>
                  }
                  atgarder={
                    // Ordet bär utfallet. Färgen förstärker bara vinsten.
                    <p className={klassnamn('font-rubrik text-lg font-medium tabular-nums', rad.utfall === 'vinst' ? 'text-godkant' : 'text-skrift/80')}>
                      {rad.utfall ? `${ord.utfall[rad.utfall]} ` : ''}
                      {rad.netto}
                    </p>
                  }
                />
              ))}
            </ul>
          </section>
        ) : null}
        {/* Bara när summorna gick att läsa: annars vet vi inte att det är tomt. */}
        {rader.length === 0 && summor ? (
          <section className="border-t border-linje pt-6">
            <h2 className="text-2xl">{ord.tomt.rubrik}</h2>
            <p className="mt-2 text-lg text-skrift/90">{ord.tomt.rad}</p>
            <Link href={hemmet(data.bolag).lobby} prefetch={false} transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor', className: 'mt-6' })}>
              {bordet[sprak].lobby}
            </Link>
          </section>
        ) : null}
      </Spelarsida>
    );
  },
  lasHistoriken,
);

// Inre -----------------------------------------------------------------------------------------------------------

/** Två i bredd på en telefon när de ryms, annars under varandra. Då bryts inget belopp mitt i. */
const TALEN = 'flex flex-wrap gap-x-8 gap-y-5 md:grid md:grid-cols-3 md:gap-x-6 md:gap-y-7';

function Tal({ namn, varde, className }: Pick<Summa, 'namn' | 'varde'> & { className?: string | undefined }) {
  return (
    <div className={klassnamn('min-w-28 md:min-w-0', className)}>
      <dt className="text-base text-svag">{namn}</dt>
      <dd className="mt-1 font-rubrik text-xl leading-tight font-medium wrap-anywhere tabular-nums">{varde}</dd>
    </div>
  );
}
