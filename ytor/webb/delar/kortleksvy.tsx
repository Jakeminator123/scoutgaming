// Kontrollera kortleken, lika hos chefen och hos bolaget. Ritar bara: sidan har prövat bolaget, läst svaret och valt skalet.
import type { Skoredovisning } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { Kort, Lankknapp, Listrad, Marke, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import type { ReactNode } from 'react';
import { kortleken as ord } from '../texter/kortleken.ts';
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

export function Kortleksvy({ spel, bordId, yta, svar, vag, tillbaka }: Val) {
  return (
    <Sida
      rubrik={ord.rubrik}
      ingress={<><span className="block text-skrift">{spel.namn}</span>{ord.ingress}</>}
      atgarder={<Lankknapp href={tillbaka}>{ord.tillbaka}</Lankknapp>}
    >
      {bordId === null || svar === null ? <IngenHar /> : svar.slag === 'olast' ? <Kort>{ord.olast}</Kort> : (
        <>
          {svar.svar.vald ? <Svaret vald={svar.svar.vald} yta={yta} bordId={bordId} /> : null}
          <Listan rader={kortleksrader(svar.svar)} vag={vag} vald={svar.svar.vald?.skoId ?? null} />
        </>
      )}
    </Sida>
  );
}

const IngenHar = () => <Tomt rubrik={ord.tomt}>{ord.tomtRad}</Tomt>;

const IKON: Readonly<Record<Skoredovisning['status'], ReactNode>> = {
  verified: <Klarikon aria-hidden className="mt-0.5 size-5 shrink-0 text-godkant" />,
  open: null,
  incomplete: <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0 text-varning" />,
  failed: <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0 text-fel" />,
};

/** Underlaget går bara att hämta när kortleken stämmer: ett bevis som inte höll visas aldrig som ett bevis. */
function Svaret({ vald, yta, bordId }: { vald: Skoredovisning; yta: Kortleksyta; bordId: string }) {
  const stammer = vald.status === 'verified';
  return (
    <Sektion rubrik={ord.svaret}>
      <Kort className="grid gap-4">
        <p className="flex items-start gap-2.5 text-lg">{IKON[vald.status]}{svarsord(yta, vald.status)}</p>
        {stammer && vald.sparning.status !== 'verified' ? <p className="text-base">{ord.utanRundor}</p> : null}
        <Uppgifter raderna={kortleksrader({ skor: [vald], vald: null })} />
        {stammer ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Lankknapp href={underlagsvag(yta, bordId, vald.skoId)} download={`kortlek-${vald.skoId}.json`}>{ord.underlag}</Lankknapp>
            <p className="text-sm text-svag">{ord.bevis}</p>
          </div>
        ) : null}
      </Kort>
    </Sektion>
  );
}

const Uppgifter = ({ raderna }: { raderna: readonly Kortleksrad[] }) => raderna.map((rad) => (
  <div key={rad.id} className="text-sm text-svag">
    <p className="text-md text-skrift">{ord.oppnad} {rad.oppnad}</p>
    <Resten rad={rad} />
  </div>
));

/** Kontrollkoden är 64 tecken utan mellanrum, så den får brytas var som helst. */
const Resten = ({ rad }: { rad: Kortleksrad }) => (
  <>
    <p>{rad.stangd === null ? ord.svar.open : `${ord.stangd} ${rad.stangd}`}</p>
    <p className="mt-1">{ord.kod} <span className="break-all font-tal text-xs">{rad.kod}</span></p>
  </>
);

/** Kontrollera är en vanlig länk. En kortlek åt gången läses, aldrig alla. */
function Listan({ rader, vag, vald }: { rader: readonly Kortleksrad[]; vag: string; vald: string | null }) {
  if (rader.length === 0) return <IngenHar />;
  return (
    <Sektion rubrik={ord.listan.rubrik} rad={ord.listan.rad}>
      <ul aria-label={ord.listan.rubrik} className="grid gap-3">
        {rader.map((rad) => (
          <Listrad
            key={rad.id}
            rubrik={<span id={`kortlek-${rad.id}`}>{ord.oppnad} {rad.oppnad}</span>}
            rad={<Resten rad={rad} />}
            atgarder={rad.kontrollera ? (
              <Lankknapp
                href={`${vag}?${new URLSearchParams({ sko: rad.id })}`}
                aria-describedby={`kortlek-${rad.id}`}
                aria-current={rad.id === vald ? 'true' : undefined}
              >
                {ord.knapp}
              </Lankknapp>
            ) : <Marke>{ord.nu}</Marke>}
          />
        ))}
      </ul>
    </Sektion>
  );
}
