import { type Roll, vyerFor } from '@scout/grund-konton/regler';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Arbetsrad, Radlista } from '../../delar/arbetsrad.tsx';
import { Arbetsuppslag, SIST } from '../../delar/arbetssida.tsx';
import { Hopplank } from '../../delar/hopplank.tsx';
import { lasKalla } from '../../delar/las.ts';
import { menyFor } from '../../delar/meny.ts';
import { lasVal } from '../../delar/rapport.ts';
import { Olast, Radtal, Talnot } from '../../delar/rapportvy.tsx';
import { Skal } from '../../delar/skal.tsx';
import { hamtaBokkontroll, spelservernSvarar } from '../../delar/spelservern.ts';
import { Storttal, Talrad } from '../../delar/talen.tsx';
import { Valvaxel } from '../../delar/valutavaxel.tsx';
import { skyddadSida } from '../../sida.ts';
import { studionsAdress } from '../../studion.ts';
import { meny } from '../../texter/chef/meny.ts';
import { oversikt } from '../../texter/chef/oversikt.ts';
import { rapportord } from '../../texter/rapport.ts';
import { type Driftuppgift, driftraden } from './driften.ts';
import { bolagslank, lasOversikten, type Oversikt, talen } from './oversikten.ts';
import { lasVantar, type Vantarad, vantebesked } from './vantar.ts';

export const metadata: Metadata = { title: oversikt.rubrik };

const { tal } = rapportord;
const VANTAR = 'vantar';

// Bara den som också är utvecklare kommer in i studion. Den är en egen app, så länken laddar en hel sida.
const tillStudion = (roll: Roll) =>
  vyerFor(roll).includes('utvecklare') && studionsAdress() !== null ? { href: '/studio', namn: meny.tillStudion, hel: true } : null;

// En sak per skärm: resultatet, det som väntar och bolagen. Kameran flyger mellan dem när man rullar.
export default skyddadSida('/chef', async ({ aktor, sok }) => {
  const huvuden = await headers();
  // Var för sig: går pengarna inte att läsa står Väntar kvar, och tvärtom.
  const [svarar, bokforingen, pengarna, vantande] = await Promise.all([
    spelservernSvarar(),
    hamtaBokkontroll(huvuden),
    lasKalla('Översiktens pengar', (tx) => lasOversikten(tx, aktor, { val: lasVal(sok), nu: new Date() })),
    lasKalla('Det som väntar', (tx) => lasVantar(tx, aktor)),
  ]);
  const besked = vantebesked(vantande);
  const bolagen = pengarna !== null && pengarna.bolagen.length > 0 ? pengarna : null;
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef')} hoger={tillStudion(aktor.roll)}>
      <main className="flex flex-1 flex-col">
        <Arbetsuppslag
          vy="hem"
          rubrik={oversikt.rubrik}
          rubrikklass="text-xl text-skrift/80"
          className={besked !== null && bolagen === null ? SIST : undefined}
        >
          {pengarna === null ? <Olast /> : <Pengarna oversikten={pengarna} />}
          {besked === null ? (
            <Hopplank till={VANTAR} className="mt-1.5 self-start">{oversikt.vantar.visa(vantande?.length ?? 0)}</Hopplank>
          ) : null}
          <Driften uppgifter={driftraden({ svarar, bokforingen, nu: Date.now() })} vantar={besked} />
        </Arbetsuppslag>
        {vantande !== null && besked === null ? <Vantelista rader={vantande} sist={bolagen === null} /> : null}
        {bolagen === null ? null : <Bolagen oversikten={bolagen} />}
      </main>
    </Skal>
  );
});

/** Ordet säger läget, och pricken gör att det hittas. */
const DRIFTFARG = {
  bra: { prick: 'bg-godkant', ord: 'text-skrift' },
  oklart: { prick: 'bg-varning', ord: 'font-medium text-varning' },
  fel: { prick: 'bg-fel', ord: 'font-medium text-fel' },
} as const;

/** Raden om driften, och om det som väntar när det inte har en egen skärm. På en smal skärm bryts den mellan uppgifterna. */
function Driften({ uppgifter, vantar }: { uppgifter: readonly Driftuppgift[]; vantar: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-base text-svag">
      {uppgifter.map(({ lage, ord, kontrollerat }) => (
        <p key={ord} className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${DRIFTFARG[lage].prick}`} />
          <span className={DRIFTFARG[lage].ord}>{ord}</span>
          {kontrollerat === null ? null : <span>{kontrollerat}</span>}
        </p>
      ))}
      {vantar ? <p>{vantar}</p> : null}
    </div>
  );
}

/** Resultatet stort, och de andra talen under. */
function Pengarna({ oversikten }: { oversikten: Oversikt }) {
  const { dagar, valuta, valutor, aktiva, aktivaFore, summa } = oversikten;
  const { stort, resten } = talen(oversikten);
  return (
    <>
      <Storttal {...stort} mening={rapportord.mening[dagar]} rad={summa.rundor === 0 ? rapportord.tomt : null} />
      <Valvaxel vag="/chef" dagar={dagar} valuta={valuta} valutor={valutor} />
      <Talrad talen={[...resten, { ord: oversikt.aktiva, nu: aktiva, fore: aktivaFore, valuta: null }]} />
    </>
  );
}

function Vantelista({ rader, sist }: { rader: readonly Vantarad[]; sist: boolean }) {
  const { rubrik, rad } = oversikt.vantar;
  return (
    <Arbetsuppslag niva={2} id={VANTAR} vy="portratt" rubrik={rubrik} ingress={rad} className={sist ? SIST : undefined}>
      <Radlista namn={rubrik}>
        {rader.map((ett) => (
          <Arbetsrad key={ett.nyckel} href={`/chef/bolag/${ett.slug}`} namn={ett.namn} fakta={ett.rad} />
        ))}
      </Radlista>
    </Arbetsuppslag>
  );
}

/** Bolagen med rundor i perioden, och hur talen är räknade. */
function Bolagen({ oversikten }: { oversikten: Oversikt }) {
  const { bolagen, valuta, scout, fore, dagar } = oversikten;
  const { rubrik, rad, borttaget } = oversikt.bolagen;
  const storst = bolagen[0]?.insats ?? 0;
  return (
    <Arbetsuppslag niva={2} id="bolagen" vy="sida" rubrik={rubrik} ingress={rad} className={SIST}>
      <Radlista namn={rubrik}>
        {bolagen.map((ett) => (
          <Arbetsrad
            key={ett.bolagId}
            href={ett.slug === null ? undefined : bolagslank(ett.slug, oversikten)}
            namn={ett.namn ?? borttaget}
            andel={storst > 0 ? ett.insats / storst : 0}
            fakta={[
              ett.slug === null && ett.namn !== null ? borttaget : null,
              `${tal.insats} ${belopp(ett.insats, valuta)}`,
              `${tal.utbetalning} ${belopp(ett.ater, valuta)}`,
              `${tal.rundor} ${antal(ett.rundor)}`,
              `${oversikt.aktiva} ${antal(ett.aktiva)}`,
            ]}
            lage={<Radtal ord={tal.resultat}>{belopp(ett.netto, valuta)}</Radtal>}
          />
        ))}
      </Radlista>
      <p className="text-md text-pretty text-skrift/80 tabular-nums">
        {`${rapportord.scout}: ${tal.insats} ${belopp(scout.insats, valuta)} · ${tal.utbetalning} ${belopp(scout.ater, valuta)} · ${tal.rundor} ${antal(scout.rundor)}`}
      </p>
      <Talnot jamfort={fore ? rapportord.jamfort[dagar] : null} />
    </Arbetsuppslag>
  );
}
