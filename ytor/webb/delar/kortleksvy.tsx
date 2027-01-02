// Kontrollera kortleken, lika hos chefen och hos bolaget. Ritar bara: sidan har prövat bolaget, läst svaret och valt skalet.
import type { Skoredovisning } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { Lankknapp } from '@scout/visning-utseende';
import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import type { ReactNode } from 'react';
import { kortleken as ord } from '../texter/kortleken.ts';
import { Arbetsrad, Listbesked, Radlista } from './arbetsrad.tsx';
import { Arbetsuppslag, SIST, Tillbaka } from './arbetssida.tsx';
import { type Kortleksrad, kortleksrader, type Spelbordet, svarsord, underlagsvag } from './kortleken.ts';
import type { Kortlekssvar, Kortleksyta } from './spelservern.ts';

type Val = Spelbordet & {
  yta: Kortleksyta;
  /** null när spelet inte har något bord än. saknas har sidan redan svarat 404 på. */
  svar: Exclude<Kortlekssvar, { slag: 'saknas' }> | null;
  /** Sidans egen adress, utan vald kortlek. */
  vag: string;
  tillbaka: string;
};

/** Har man valt en kortlek är svaret det stora på första skärmen, och listan kommer under. */
export function Kortleksvy({ spel, bordId, yta, svar, vag, tillbaka }: Val) {
  const last = bordId === null || svar === null || svar.slag === 'olast' ? null : svar.svar;
  const vald = last?.vald ?? null;
  const listan = last === null ? null : <Listan rader={kortleksrader(last)} vag={vag} vald={vald?.skoId ?? null} />;
  return (
    <main className="flex flex-1 flex-col">
      <Arbetsuppslag
        vy="sida"
        ovan={<Tillbaka href={tillbaka} namn={ord.tillbaka} />}
        rubrik={ord.rubrik}
        rubrikklass={vald ? 'text-xl text-skrift/80' : 'text-sidrubrik'}
        ingress={vald ? undefined : <><span className="block font-medium text-skrift">{spel.namn}</span>{ord.ingress}</>}
        className={vald ? undefined : SIST}
      >
        {bordId === null || svar === null ? <IngenHar /> : svar.slag === 'olast' ? <Listbesked rubrik={ord.olast} /> : vald ? <Svaret vald={vald} yta={yta} bordId={bordId} /> : listan}
      </Arbetsuppslag>
      {vald ? (
        <Arbetsuppslag niva={2} id="kortlekar" vy="plats" rubrik={ord.listan.rubrik} ingress={`${spel.namn}. ${ord.ingress}`} className={SIST}>
          {listan}
        </Arbetsuppslag>
      ) : null}
    </main>
  );
}

const IngenHar = () => <Listbesked rubrik={ord.tomt}>{ord.tomtRad}</Listbesked>;

const IKON: Readonly<Record<Skoredovisning['status'], ReactNode>> = {
  verified: <Klarikon aria-hidden className="mt-1 size-7 shrink-0 text-godkant" />,
  open: null,
  incomplete: <Varningsikon aria-hidden className="mt-1 size-7 shrink-0 text-varning" />,
  failed: <Varningsikon aria-hidden className="mt-1 size-7 shrink-0 text-fel" />,
};

/** Underlaget går bara att hämta när kortleken stämmer: ett bevis som inte höll visas aldrig som ett bevis. */
function Svaret({ vald, yta, bordId }: { vald: Skoredovisning; yta: Kortleksyta; bordId: string }) {
  const stammer = vald.status === 'verified';
  const [raden] = kortleksrader({ skor: [vald], vald: null });
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <h2 className="sr-only">{ord.svaret}</h2>
      <p className="flex items-start gap-3 font-rubrik text-2xl leading-tight font-medium text-balance sm:text-nyckeltal">
        {IKON[vald.status]}
        {svarsord(yta, vald.status)}
      </p>
      {stammer && vald.sparning.status !== 'verified' ? <p className="text-md">{ord.utanRundor}</p> : null}
      {raden ? (
        <div className="text-md text-skrift/80">
          <p>{ord.oppnad} {raden.oppnad}</p>
          <Resten rad={raden} />
        </div>
      ) : null}
      {stammer ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Lankknapp href={underlagsvag(yta, bordId, vald.skoId)} download={`kortlek-${vald.skoId}.json`}>{ord.underlag}</Lankknapp>
          <p className="text-sm text-svag">{ord.bevis}</p>
        </div>
      ) : null}
    </section>
  );
}

/** Kontrollkoden är 64 tecken utan mellanrum, så den får brytas var som helst. */
const Resten = ({ rad }: { rad: Kortleksrad }) => (
  <>
    <p>{rad.stangd === null ? ord.svar.open : `${ord.stangd} ${rad.stangd}`}</p>
    <p className="mt-1 text-2xs text-svag">{ord.kod} <span className="font-tal break-all">{rad.kod}</span></p>
  </>
);

/** Kontrollera är en vanlig länk. En kortlek åt gången läses, aldrig alla. */
function Listan({ rader, vag, vald }: { rader: readonly Kortleksrad[]; vag: string; vald: string | null }) {
  if (rader.length === 0) return <IngenHar />;
  return (
    <section className="grid gap-3">
      <h2 className="sr-only">{ord.listan.rubrik}</h2>
      <p className="text-md text-svag">{ord.listan.rad}</p>
      <Radlista namn={ord.listan.rubrik}>
        {rader.map((rad) => (
          <Arbetsrad
            key={rad.id}
            liten
            id={`kortlek-${rad.id}`}
            namn={`${ord.oppnad} ${rad.oppnad}`}
            fakta={<Resten rad={rad} />}
            lage={rad.kontrollera ? null : ord.nu}
            knapp={rad.kontrollera ? (
              <Lankknapp
                slag="tyst"
                href={`${vag}?${new URLSearchParams({ sko: rad.id })}`}
                aria-describedby={`kortlek-${rad.id}`}
                aria-current={rad.id === vald ? 'true' : undefined}
                className="px-3"
              >
                {ord.knapp}
              </Lankknapp>
            ) : null}
          />
        ))}
      </Radlista>
    </section>
  );
}
