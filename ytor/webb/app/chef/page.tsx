import { type Roll, vyerFor } from '@scout/grund-konton/regler';
import { Kort, Lankknapp, Listrad, Marke, Nyckeltal, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import { Klarikon, PilHoger, Varningsikon } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Forandring } from '../../delar/forandring.tsx';
import { lasKalla } from '../../delar/las.ts';
import { menyFor } from '../../delar/meny.ts';
import { lasVal } from '../../delar/rapport.ts';
import { Skal } from '../../delar/skal.tsx';
import { hamtaBokkontroll, spelservernSvarar } from '../../delar/spelservern.ts';
import { Valvaxel } from '../../delar/valutavaxel.tsx';
import { skyddadSida } from '../../sida.ts';
import { studionsAdress } from '../../studion.ts';
import { meny } from '../../texter/chef/meny.ts';
import { oversikt } from '../../texter/chef/oversikt.ts';
import { rapportord } from '../../texter/rapport.ts';
import { Fakta } from './bolag/fakta.tsx';
import { type Driftuppgift, driftraden } from './driften.ts';
import { bolagslank, lasOversikten, type Oversikt, talen } from './oversikten.ts';
import { lasVantar, type Vantarad, vantebesked } from './vantar.ts';

export const metadata: Metadata = { title: oversikt.rubrik };

// Bara den som också är utvecklare kommer in i studion.
const tillStudion = (roll: Roll) =>
  vyerFor(roll).includes('utvecklare') && studionsAdress() !== null ? <Lankknapp href="/studio">{meny.tillStudion}</Lankknapp> : null;

export default skyddadSida('/chef', async ({ aktor, sok }) => {
  const huvuden = await headers();
  // Var för sig: går pengarna inte att läsa står Väntar kvar, och tvärtom.
  const [svarar, bokforingen, pengarna, vantande] = await Promise.all([
    spelservernSvarar(),
    hamtaBokkontroll(huvuden),
    lasKalla('Översiktens pengar', (tx) => lasOversikten(tx, aktor, { val: lasVal(sok), nu: new Date() })),
    lasKalla('Det som väntar', (tx) => lasVantar(tx, aktor)),
  ]);
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef')} hoger={tillStudion(aktor.roll)}>
      <Sida rubrik={oversikt.rubrik} ingress={rapportord.demo}>
        <Driften uppgifter={driftraden({ svarar, bokforingen, nu: Date.now() })} />
        {pengarna === null ? <Olast /> : <Pengarna oversikten={pengarna} />}
        <Vantelista rader={vantande} />
      </Sida>
    </Skal>
  );
});

const FAKTARUTNAT = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-6 gap-y-3';

const DRIFTFARG = { bra: 'text-godkant', oklart: 'text-varning', fel: 'text-fel' } as const;

/** En rad på en bred skärm. På en smal bryts den mellan uppgifterna. */
function Driften({ uppgifter }: { uppgifter: readonly Driftuppgift[] }) {
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-2 text-base">
      {uppgifter.map(({ lage, ord, kontrollerat }) => {
        const Ikon = lage === 'bra' ? Klarikon : Varningsikon;
        return (
          <p key={ord} className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Ikon aria-hidden className={`size-5 shrink-0 ${DRIFTFARG[lage]}`} />
            <span className="font-medium">{ord}</span>
            {kontrollerat === null ? null : <span className="text-svag">{kontrollerat}</span>}
          </p>
        );
      })}
    </div>
  );
}

/** Pengarna gick inte att läsa. Då visas inget tal alls, varken 0 eller ett streck. */
const Olast = () => (
  <Kort>
    <p className="text-lg font-medium">{rapportord.olast.rubrik}</p>
    <p className="mt-0.5 text-base text-svag">{rapportord.olast.rad}</p>
  </Kort>
);

function Pengarna({ oversikten }: { oversikten: Oversikt }) {
  const { dagar, valuta, valutor, fore, scout, aktiva, aktivaFore, bolagen } = oversikten;
  const { tal } = rapportord;
  return (
    <>
      <div className="grid gap-8">
        <Valvaxel vag="/chef" dagar={dagar} valuta={valuta} valutor={valutor} />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-5 gap-y-6">
          {talen(oversikten).map((ett) => (
            // Talet bryts aldrig. I stället krymper det med rutan, så att ett stort belopp ryms också med dubbel text.
            <div key={ett.ord} className="@container grid content-start gap-2">
              <Nyckeltal
                tal={ett.valuta === null ? antal(ett.nu) : belopp(ett.nu, ett.valuta)}
                ord={ett.ord}
                className="[&>p:first-child]:text-[length:min(var(--text-nyckeltal),12cqi)]"
              />
              <Forandring nu={ett.nu} fore={ett.fore} valuta={ett.valuta} />
            </div>
          ))}
        </div>
        <dl>
          <Fakta namn={oversikt.aktiva}>
            {antal(aktiva)}
            <Forandring nu={aktiva} fore={aktivaFore} valuta={null} />
          </Fakta>
        </dl>
        {bolagen.length === 0 ? null : (
          <section>
            <h2 className="mb-3 text-lg">{rapportord.scout}</h2>
            <dl className={FAKTARUTNAT}>
              <Fakta namn={tal.insats}>{belopp(scout.insats, valuta)}</Fakta>
              <Fakta namn={tal.utbetalning}>{belopp(scout.ater, valuta)}</Fakta>
              <Fakta namn={tal.rundor}>{antal(scout.rundor)}</Fakta>
            </dl>
          </section>
        )}
        <p className="max-w-3xl text-sm text-pretty text-svag">
          {rapportord.avgjord} {rapportord.dygnet} {fore ? rapportord.jamfort[dagar] : null}
        </p>
      </div>
      <Sektion rubrik={oversikt.bolagen.rubrik} rad={bolagen.length > 1 ? oversikt.bolagen.rad : null}>
        {bolagen.length === 0 ? (
          <Tomt rubrik={rapportord.tomt} />
        ) : (
          <ul aria-label={oversikt.bolagen.rubrik} className="grid grid-cols-1 gap-3">
            {bolagen.map((ett) => (
              <Listrad
                key={ett.bolagId}
                href={ett.slug === null ? undefined : bolagslank(ett.slug, oversikten)}
                rubrik={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg">
                    {ett.namn}
                    {ett.slug === null ? <Marke>{oversikt.bolagen.borttaget}</Marke> : null}
                  </span>
                }
                rad={
                  <dl className={`mt-2 ${FAKTARUTNAT}`}>
                    <Fakta namn={tal.insats}>{belopp(ett.insats, valuta)}</Fakta>
                    <Fakta namn={tal.utbetalning}>{belopp(ett.ater, valuta)}</Fakta>
                    <Fakta namn={tal.resultat}>{belopp(ett.netto, valuta)}</Fakta>
                    <Fakta namn={tal.rundor}>{antal(ett.rundor)}</Fakta>
                    <Fakta namn={oversikt.aktiva}>{antal(ett.aktiva)}</Fakta>
                  </dl>
                }
              />
            ))}
          </ul>
        )}
      </Sektion>
    </>
  );
}

function Vantelista({ rader }: { rader: readonly Vantarad[] | null }) {
  const { rubrik, rad } = oversikt.vantar;
  const besked = vantebesked(rader);
  return (
    <Sektion rubrik={rubrik} rad={besked === null ? rad : null}>
      {besked !== null ? (
        <Kort>{besked}</Kort>
      ) : (
        <ul aria-label={rubrik} className="grid gap-3 lg:grid-cols-2">
          {rader?.map((ett) => (
            <Listrad
              key={ett.nyckel}
              href={`/chef/bolag/${ett.slug}`}
              rubrik={ett.namn}
              rad={ett.rad}
              atgarder={<PilHoger aria-hidden className="size-5 text-accent" />}
            />
          ))}
        </ul>
      )}
    </Sektion>
  );
}
