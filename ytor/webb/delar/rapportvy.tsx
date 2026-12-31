import type { Scoutdel } from '@scout/grund-planbok/rapport';
import { Kort, Listrad, Tomt } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { ReactNode } from 'react';
import { rapportord } from '../texter/rapport.ts';
import { Dagsstaplar } from './dagsstaplar.tsx';
import { Forandring } from './forandring.tsx';
import type { Rapport } from './rapport.ts';
import { Valvaxel } from './valutavaxel.tsx';

const { tal, perDag, perSpel } = rapportord;
const RUTNAT = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-x-6 gap-y-5';

/**
 * Ett bolags rapport, lika på bolagets sida och hos chefen. Raden om demokrediter skriver sidan själv, under sin rubrik.
 * rapport är null när den inte gick att läsa: då visas inget tal alls. vag är sidans adress, till länkarna för dagar och valuta.
 */
export function Rapportvy({ rapport, vag }: { rapport: Rapport | null; vag: string }) {
  if (rapport === null) {
    return (
      <Kort>
        <p className="font-medium">{rapportord.olast.rubrik}</p>
        <p className="mt-1 text-base text-svag">{rapportord.olast.rad}</p>
      </Kort>
    );
  }
  const { dagar, valuta, valutor, summa, fore, scout, spelen } = rapport;
  return (
    <div className="grid min-w-0 gap-10">
      <Valvaxel vag={vag} dagar={dagar} valuta={valuta} valutor={valutor} />
      <div className="grid gap-5">
        <dl className={RUTNAT}>
          <Tal namn={tal.insats} nu={summa.insats} fore={fore?.insats ?? null} valuta={valuta} />
          <Tal namn={tal.utbetalning} nu={summa.ater} fore={fore?.ater ?? null} valuta={valuta} />
          <Tal namn={tal.resultat} nu={summa.netto} fore={fore?.netto ?? null} valuta={valuta} />
          <Tal namn={tal.rundor} nu={summa.rundor} fore={fore?.rundor ?? null} valuta={null} />
        </dl>
        <p className="max-w-3xl text-sm text-pretty text-svag">
          {rapportord.avgjord} {rapportord.dygnet} {fore ? rapportord.jamfort[dagar] : null}
        </p>
      </div>
      {summa.rundor === 0 ? (
        <Tomt rubrik={rapportord.tomt} />
      ) : (
        <>
          {scout ? <Scouts del={scout} valuta={valuta} /> : null}
          <Del rubrik={perDag.rubrik}>
            <Dagsstaplar rapport={rapport} />
          </Del>
          <Del rubrik={perSpel.rubrik} rad={spelen.length > 1 ? perSpel.rad : null}>
            <ul aria-label={perSpel.rubrik} className="grid grid-cols-1 gap-2">
              {spelen.map((spel) => (
                <Listrad
                  key={spel.spelId}
                  rubrik={spel.namn}
                  rad={
                    <p className="flex flex-wrap gap-x-4 tabular-nums">
                      <span>{`${tal.insats} ${belopp(spel.insats, valuta)}`}</span>
                      <span>{`${tal.utbetalning} ${belopp(spel.ater, valuta)}`}</span>
                      <span>{`${tal.rundor} ${antal(spel.rundor)}`}</span>
                    </p>
                  }
                  atgarder={<p className="text-md tabular-nums">{`${tal.resultat} ${belopp(spel.netto, valuta)}`}</p>}
                />
              ))}
            </ul>
          </Del>
        </>
      )}
    </div>
  );
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Ett tal med sin förändring. Det krymper med rutan, så att ett långt belopp ryms på en smal telefon med stor text. valuta null är ett antal. */
function Tal({ namn, nu, fore, valuta }: { namn: string; nu: number; fore: number | null; valuta: string | null }) {
  return (
    <div className="@container min-w-0 border-t border-faltkant pt-3">
      <dt className="text-base text-svag">{namn}</dt>
      <dd className="mt-1 font-rubrik text-[length:min(var(--text-xl),11cqi)] font-medium wrap-anywhere tabular-nums sm:text-[length:min(var(--text-2xl),11cqi)]">{valuta === null ? antal(nu) : belopp(nu, valuta)}</dd>
      {fore === null ? null : (
        <dd className="mt-1.5">
          <Forandring nu={nu} fore={fore} valuta={valuta} />
        </dd>
      )}
    </div>
  );
}

function Scouts({ del, valuta }: { del: Scoutdel; valuta: string }) {
  return (
    <Del rubrik={rapportord.scout}>
      <dl className={RUTNAT}>
        <Tal namn={tal.insats} nu={del.insats} fore={null} valuta={valuta} />
        <Tal namn={tal.utbetalning} nu={del.ater} fore={null} valuta={valuta} />
        <Tal namn={tal.rundor} nu={del.rundor} fore={null} valuta={null} />
      </dl>
    </Del>
  );
}

/** En del av rapporten. Rubriken ligger under Rapport, som är sidans hos bolaget och en sektion hos chefen. */
function Del({ rubrik, rad = null, children }: { rubrik: string; rad?: string | null; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{rubrik}</h3>
      {rad ? <p className="mt-1 text-sm text-svag">{rad}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
