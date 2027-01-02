import type { Scoutdel } from '@scout/grund-planbok/rapport';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { ReactNode } from 'react';
import { rapportord } from '../texter/rapport.ts';
import { Arbetsrad, Listbesked, Radlista } from './arbetsrad.tsx';
import { Dagsstaplar } from './dagsstaplar.tsx';
import type { Rapport } from './rapport.ts';
import { Storttal, Talrad } from './talen.tsx';
import { Valvaxel } from './valutavaxel.tsx';

const { tal, perDag, perSpel } = rapportord;

/** Det som står i stället för talen när de inte gick att läsa. Då visas inget tal alls, varken 0 eller ett streck. */
export const Olast = () => <Listbesked rubrik={rapportord.olast.rubrik}>{rapportord.olast.rad}</Listbesked>;

/** Hur talen är räknade. Meningen om perioden före står bara när det finns en att jämföra med. */
export const Talnot = ({ jamfort }: { jamfort: string | null }) => (
  <p className="max-w-[60ch] text-sm text-pretty text-svag">
    {rapportord.avgjord} {rapportord.dygnet} {jamfort}
  </p>
);

/**
 * Ett bolags rapport, lika på bolagets sida och hos chefen: resultatet stort, dagarna som staplar, och sedan resten av talen.
 * rapport är null när den inte gick att läsa. vag är sidans adress, till länkarna för dagar och valuta.
 */
export function Rapportvy({ rapport, vag }: { rapport: Rapport | null; vag: string }) {
  if (rapport === null) return <Olast />;
  const { dagar, valuta, valutor, summa, fore, scout } = rapport;
  const tomt = summa.rundor === 0;
  return (
    <>
      <Storttal nu={summa.netto} fore={fore?.netto ?? null} valuta={valuta} mening={rapportord.mening[dagar]} rad={tomt ? rapportord.tomt : null} />
      <Valvaxel vag={vag} dagar={dagar} valuta={valuta} valutor={valutor} />
      {tomt ? null : (
        <Del rubrik={perDag.rubrik}>
          <Dagsstaplar rapport={rapport} />
        </Del>
      )}
      <Talrad
        talen={[
          { ord: tal.insats, nu: summa.insats, fore: fore?.insats ?? null, valuta },
          { ord: tal.utbetalning, nu: summa.ater, fore: fore?.ater ?? null, valuta },
          { ord: tal.rundor, nu: summa.rundor, fore: fore?.rundor ?? null, valuta: null },
        ]}
      />
      {scout && !tomt ? <Scouts del={scout} valuta={valuta} /> : null}
      <Talnot jamfort={fore ? rapportord.jamfort[dagar] : null} />
    </>
  );
}

/** Spelen i rapporten, störst insats först. Strecket under raden är insatsen mot den största. null utan rundor. */
export function Spelrapport({ rapport }: { rapport: Rapport }) {
  const { spelen, valuta } = rapport;
  const storst = spelen[0]?.insats ?? 0;
  return (
    <Radlista namn={perSpel.rubrik}>
      {spelen.map((spel) => (
        <Arbetsrad
          key={spel.spelId}
          namn={spel.namn}
          andel={storst > 0 ? spel.insats / storst : 0}
          fakta={[`${tal.insats} ${belopp(spel.insats, valuta)}`, `${tal.utbetalning} ${belopp(spel.ater, valuta)}`, `${tal.rundor} ${antal(spel.rundor)}`]}
          lage={<Radtal ord={tal.resultat}>{belopp(spel.netto, valuta)}</Radtal>}
        />
      ))}
    </Radlista>
  );
}

/** Ett belopp till höger på en rad. */
export const Radtal = ({ ord, children }: { ord: string; children: ReactNode }) => (
  <span className="flex flex-wrap items-baseline gap-x-2">
    {ord} <span className="font-rubrik text-xl font-medium text-skrift tabular-nums">{children}</span>
  </span>
);

// Inre -----------------------------------------------------------------------------------------------------------

/** Scouts egna spelares del av bolagets tal. Bara chefen ser den. */
function Scouts({ del, valuta }: { del: Scoutdel; valuta: string }) {
  return (
    <p className="text-md text-pretty text-skrift/80 tabular-nums">
      {`${rapportord.scout} ${tal.insats} ${belopp(del.insats, valuta)} · ${tal.utbetalning} ${belopp(del.ater, valuta)} · ${tal.rundor} ${antal(del.rundor)}`}
    </p>
  );
}

function Del({ rubrik, children }: { rubrik: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="text-md text-svag">{rubrik}</h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}
