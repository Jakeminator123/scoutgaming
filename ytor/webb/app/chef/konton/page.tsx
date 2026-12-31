import type { Lista } from '@scout/grund-planbok/rapport';
import { Falt, Fel, Knapp, Lankknapp, Listrad, Marke, Sektion, Sida, type Ton, Tomt } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import { lasKalla } from '../../../delar/las.ts';
import { menyFor } from '../../../delar/meny.ts';
import { Skal } from '../../../delar/skal.tsx';
import { skyddadSida } from '../../../sida.ts';
import { lista, spelaren as ord } from '../../../texter/chef/konton.ts';
import { Fakta } from '../bolag/fakta.tsx';
import { Kontoflikar } from './flikar.tsx';
import { inloggningsrad, lasSokord, lasSpelarna, LANGSTA_SOKORD, type Spelaren } from './spelare.ts';

export const metadata: Metadata = { title: lista.rubrik };

export default skyddadSida('/chef/konton', async ({ aktor, sok }) => {
  const sokord = lasSokord(sok);
  const spelarna = await lasKalla('Spelarlistan', (tx) => lasSpelarna(tx, aktor, sokord));
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/konton')}>
      <Sida rubrik={lista.rubrik} ingress={lista.ingress}>
        <div className="grid justify-items-start gap-6">
          <Kontoflikar vald="spelare" />
          <Sokfalt sokord={sokord} />
        </div>
        <Sektion rubrik={ord.flera} rad={spelarna && spelarna.rader.length > 0 ? <span className="wrap-anywhere">{raden(spelarna, sokord)}</span> : null}>
          <Spelarlista spelarna={spelarna} sokord={sokord} />
        </Sektion>
      </Sida>
    </Skal>
  );
});

/** Ett vanligt formulär: ordet hamnar i adressen, och servern söker. */
function Sokfalt({ sokord }: { sokord: string }) {
  return (
    <search className="w-full max-w-2xl">
      <form method="get" action="/chef/konton" className="flex flex-wrap items-end gap-3">
        <Falt etikett={lista.sok.etikett} name="sok" type="search" defaultValue={sokord} maxLength={LANGSTA_SOKORD} autoComplete="off" className="grow basis-60" />
        <Knapp type="submit" slag="primar">
          {lista.sok.knapp}
        </Knapp>
        {sokord === '' ? null : <Lankknapp href="/chef/konton">{lista.sok.alla}</Lankknapp>}
      </form>
    </search>
  );
}

/** En kapad lista säger alltid att den är det. */
function raden({ rader, fler }: Lista<Spelaren>, sokord: string): string {
  const visade = antal(rader.length);
  if (sokord === '') return fler ? lista.kapad(visade) : lista.nyaste;
  return fler ? lista.kapadSokning(visade) : lista.traffar(sokord);
}

const TON: Readonly<Record<Spelaren['status'], Ton>> = { active: 'godkant', blocked: 'varning', closed: 'neutral' };

function Spelarlista({ spelarna, sokord }: { spelarna: Lista<Spelaren> | null; sokord: string }) {
  if (spelarna === null) return <Fel rubrik={lista.olast.rubrik}>{lista.olast.rad}</Fel>;
  if (spelarna.rader.length === 0) {
    const { rubrik, rad } = sokord === '' ? lista.tomt : lista.ingenTraff;
    return <Tomt rubrik={rubrik}>{rad}</Tomt>;
  }
  return (
    <ul aria-label={ord.flera} className="grid gap-3">
      {spelarna.rader.map(({ id, namn, inloggning, bolag, saldo, valuta, status }) => (
        <Listrad
          key={id}
          href={`/chef/konton/${id}`}
          rubrik={<span className="text-lg">{namn ?? ord.olastNamn}</span>}
          rad={
            <>
              <p className="wrap-anywhere empty:hidden">{inloggningsrad({ namn, inloggning })}</p>
              <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-6 gap-y-3">
                <Fakta namn={ord.bolag}>{bolag ?? ord.borttagetBolag}</Fakta>
                <Fakta namn={ord.saldo}>{belopp(saldo, valuta)}</Fakta>
                <Fakta namn={ord.lage.namn}>
                  <Marke ton={TON[status]}>{ord.lage[status]}</Marke>
                </Fakta>
              </dl>
            </>
          }
        />
      ))}
    </ul>
  );
}
