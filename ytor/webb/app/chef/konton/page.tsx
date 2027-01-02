import type { Lista } from '@scout/grund-planbok/rapport';
import { Falt, Knapp, knappklass } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Arbetsrad, Avvikelse, Listbesked, Radlista } from '../../../delar/arbetsrad.tsx';
import { Arbetssida } from '../../../delar/arbetssida.tsx';
import { lasKalla } from '../../../delar/las.ts';
import { menyFor } from '../../../delar/meny.ts';
import { Skal } from '../../../delar/skal.tsx';
import { skyddadSida } from '../../../sida.ts';
import { lista, spelaren as ord } from '../../../texter/chef/konton.ts';
import { Kontoflikar } from './flikar.tsx';
import { inloggningsrad, lasSokord, lasSpelarna, LANGSTA_SOKORD, type Spelaren } from './spelare.ts';

export const metadata: Metadata = { title: lista.rubrik };

export default skyddadSida('/chef/konton', async ({ aktor, sok }) => {
  const sokord = lasSokord(sok);
  const spelarna = await lasKalla('Spelarlistan', (tx) => lasSpelarna(tx, aktor, sokord));
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/konton')}>
      <Arbetssida vy="portratt" rubrik={lista.rubrik} ingress={lista.ingress}>
        <Kontoflikar vald="spelare" />
        <Sokfalt sokord={sokord} />
        <Spelarlista spelarna={spelarna} sokord={sokord} />
      </Arbetssida>
    </Skal>
  );
});

/** Ett vanligt formulär: ordet hamnar i adressen, och servern söker. */
function Sokfalt({ sokord }: { sokord: string }) {
  return (
    <search>
      <form method="get" action="/chef/konton" className="flex flex-wrap items-end gap-2">
        <Falt etikett={lista.sok.etikett} name="sok" type="search" defaultValue={sokord} maxLength={LANGSTA_SOKORD} autoComplete="off" className="grow basis-52" />
        <Knapp type="submit">{lista.sok.knapp}</Knapp>
        {sokord === '' ? null : (
          <Link href="/chef/konton" prefetch={false} className={knappklass({ slag: 'tyst' })}>
            {lista.sok.alla}
          </Link>
        )}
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

function Spelarlista({ spelarna, sokord }: { spelarna: Lista<Spelaren> | null; sokord: string }) {
  if (spelarna === null) return <Listbesked rubrik={lista.olast.rubrik}>{lista.olast.rad}</Listbesked>;
  if (spelarna.rader.length === 0) {
    const { rubrik, rad } = sokord === '' ? lista.tomt : lista.ingenTraff;
    return <Listbesked rubrik={rubrik}>{rad}</Listbesked>;
  }
  return (
    <section className="grid gap-3">
      <h2 className="sr-only">{ord.flera}</h2>
      <p className="text-md text-svag wrap-anywhere">{raden(spelarna, sokord)}</p>
      <Radlista namn={ord.flera}>
        {spelarna.rader.map(({ id, namn, inloggning, bolag, saldo, valuta, status }) => (
          <Arbetsrad
            key={id}
            href={`/chef/konton/${id}`}
            namn={namn ?? ord.olastNamn}
            lage={status === 'active' ? ord.lage.active : <Avvikelse>{ord.lage[status]}</Avvikelse>}
            fakta={[bolag ?? ord.borttagetBolag, `${ord.saldo} ${belopp(saldo, valuta)}`, inloggningsrad({ namn, inloggning })]}
          />
        ))}
      </Radlista>
    </section>
  );
}
