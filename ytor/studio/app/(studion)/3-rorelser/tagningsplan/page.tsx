import { Kort, Lankknapp, Marke, Nyckeltal, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import { Film, Klarikon } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { studioadress } from '../../../../steg.ts';
import { type Dealerval, type Direktiv, type Filmplan, lasUnderlaget, type Planled, type Planrad, planenFor, type Plansvar, type Underlag } from '../../../../tagningsplanen.ts';
import { tagningsplan as ord } from '../../../../texter/tagningsplan.ts';

export const metadata: Metadata = { title: ord.rubrik };

/** Bara läsning: sidan har ingen knapp, inget fält och ingen rutt. Alla tal är färdiga i svaret, och här räknas inget. */
export default skyddadSida<Underlag>('/3-rorelser/tagningsplan', ({ aktor, data }) => {
  const svar = planenFor(data);
  return (
    <Skal aktor={aktor} aktuellt={3}>
      <Sida rubrik={ord.rubrik} ingress={ord.ingress} className="gap-8 py-6 sm:py-10">
        <Dealrarna {...svar} />
        {svar.plan === null ? (
          <Tomt rubrik={ord.saknas.rubrik} ikon={<Film aria-hidden />}>{ord.saknas.rad}</Tomt>
        ) : (
          <Planen plan={svar.plan} />
        )}
      </Sida>
    </Skal>
  );
}, (tx, _aktor, sok) => lasUnderlaget(tx, sok));

/** Det som inte filmas för sig visas bara när ägaren har skrivit något om det. */
const medDirektiv = (rader: readonly Planrad[]): Planrad[] => rader.filter(({ direktiv }) => direktiv !== null);

/** Dealern väljs med en länk, så att en skickad adress visar samma plan. */
function Dealrarna({ dealrar, vald }: Pick<Plansvar, 'dealrar' | 'vald'>) {
  const arVald = (dealer: Dealerval): boolean => vald !== 'saknas' && vald?.id === dealer?.id;
  return (
    <nav aria-label={ord.valj}>
      <ul className="flex flex-wrap gap-2">
        {dealrar.map((dealer) => (
          <li key={dealer?.id ?? ''} className="min-w-0 max-w-full">
            <Lankknapp
              href={studioadress(`/3-rorelser/tagningsplan${dealer === null ? '' : `?dealer=${dealer.id}`}`)}
              aria-current={arVald(dealer) ? 'page' : undefined}
              className="aria-[current=page]:border-accent aria-[current=page]:bg-accent/10 aria-[current=page]:text-accent"
            >
              <span className="min-w-0 wrap-break-word">{dealer?.namn ?? ord.nyDealer}</span>
            </Lankknapp>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Planen({ plan }: { plan: Filmplan }) {
  const ingar = medDirektiv(plan.ingar);
  return (
    <>
      {plan.lage !== 'filmas' ? (
        <Tomt rubrik={ord.ingetKvar[plan.lage].rubrik} ikon={<Klarikon aria-hidden />}>{ord.ingetKvar[plan.lage].rad}</Tomt>
      ) : (
        <>
          <Oversikten plan={plan} />
          {plan.onadda.length > 0 ? (
            <Sektion rubrik={ord.onadda.rubrik} rad={ord.onadda.rad}>
              <Raderna rader={plan.onadda} />
            </Sektion>
          ) : null}
          <Sektion rubrik={ord.planen.rubrik} rad={ord.planen.rad}>
            <ol className="gap-4 lg:columns-2">
              {plan.tagningar.map(({ nr, sekunder, pris, led }) => (
                <li key={nr} className="mb-4 min-w-0 break-inside-avoid">
                  <Kort>
                    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h3 className="text-lg">{ord.tagning(nr)}</h3>
                      <p className="text-base text-svag">
                        {ord.langd(sekunder)} · <span className="text-skrift">{ord.pris(pris)}</span>
                        {pris ? <span className="text-sm"> · {ord.krediter(pris.krediter)}</span> : null}
                      </p>
                    </div>
                    <Raderna rader={led} />
                  </Kort>
                </li>
              ))}
            </ol>
          </Sektion>
          {ingar.length > 0 ? (
            <Sektion rubrik={ord.ingar.rubrik} rad={ord.ingar.rad}>
              <Raderna rader={ingar} />
            </Sektion>
          ) : null}
        </>
      )}
      {plan.raknasFram.length > 0 ? <Framraknade rader={plan.raknasFram} /> : null}
    </>
  );
}

function Oversikten({ plan: { antal, sekunder, summa, prisLast } }: { plan: Filmplan }) {
  return (
    <div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-6">
        <Nyckeltal tal={String(antal)} ord={ord.tagningar(antal)} />
        <Nyckeltal tal={String(sekunder)} ord={ord.sekunder(sekunder)} />
        <Nyckeltal tal={ord.pris(summa)} ord={summa ? `${ord.priset}, ${ord.krediter(summa.krediter)}` : ord.priset} />
      </div>
      <p className="mt-6 text-md font-medium">{ord.uppgift}</p>
      <p className="mt-1 text-base text-svag">
        {prisLast === null ? null : `${ord.last(prisLast)} `}
        {ord.inteMed}
      </p>
    </div>
  );
}

/** Vad dealern gör, i ordning, och kortets direktiv. */
function Raderna({ rader }: { rader: readonly (Planrad & Partial<Pick<Planled, 'vag'>>)[] }) {
  return (
    <ol className="divide-y divide-linje">
      {rader.map((rad, plats) => (
        <li key={`${plats} ${rad.id}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
          <span className="w-6 shrink-0 font-tal text-base text-svag">{plats + 1}</span>
          <div className="min-w-0 flex-1 wrap-break-word">
            <p className="text-md font-medium">{ord.vad(rad)}</p>
            {rad.vag ? <p className="mt-0.5 text-sm text-svag">{ord.vagen}</p> : <Direktivet direktiv={rad.direktiv} />}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Direktivet({ direktiv }: { direktiv: Direktiv | null }) {
  if (direktiv === null) return <p className="mt-0.5 text-sm text-svag">{ord.ingetDirektiv}</p>;
  const { beskrivning, stamning, lugn } = direktiv;
  return (
    <>
      {beskrivning === null ? null : <p className="mt-0.5 text-base">{beskrivning}</p>}
      {stamning !== null || lugn ? (
        <p className="mt-2 flex flex-wrap gap-2">
          {stamning === null ? null : <Marke className="max-w-full whitespace-normal">{ord.stamning(stamning)}</Marke>}
          {lugn ? <Marke>{ord.lugn}</Marke> : null}
        </p>
      ) : null}
    </>
  );
}

function Framraknade({ rader }: { rader: readonly Planrad[] }) {
  const egna = medDirektiv(rader);
  return (
    <Sektion rubrik={ord.framraknade.rubrik} rad={ord.framraknade.rad}>
      <ul className="grid gap-x-8 gap-y-1.5 text-base sm:grid-cols-2 lg:grid-cols-3">
        {ord.framraknade.rader(rader).map((rad) => <li key={rad}>{rad}</li>)}
      </ul>
      {egna.length > 0 ? <div className="mt-5"><Raderna rader={egna} /></div> : null}
    </Sektion>
  );
}
