import type { Journalrad, Lista } from '@scout/grund-planbok/rapport';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Arbetsrad, Avvikelse, Listbesked, Radlista } from '../../../../delar/arbetsrad.tsx';
import { Arbetsuppslag, SIST, Tillbaka } from '../../../../delar/arbetssida.tsx';
import { lasKalla } from '../../../../delar/las.ts';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { Fakta, Faktalista } from '../../../../delar/talen.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { handelser as handelseord, spelaren as ord } from '../../../../texter/chef/konton.ts';
import { handelsenamn, tidpunkt } from '../handelser.ts';
import { lasHandelserna, lasSpelaren, type Spelaren } from '../spelare.ts';
import { Lagesknappar } from './lagesknapp.tsx';

export const metadata: Metadata = { title: ord.titel };

export default skyddadSida<'/chef/konton/[spelare]', Spelaren | null>(
  '/chef/konton/[spelare]',
  async ({ aktor, data: spelaren }) => {
    if (spelaren === null) notFound();
    const { id, namn, inloggning, bolag, saldo, valuta, status, skapad } = spelaren;
    const handelserna = await lasKalla('Spelarens händelser', (tx) => lasHandelserna(tx, aktor, id));
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/konton')}>
        <main className="flex flex-1 flex-col">
          <Arbetsuppslag vy="ansikte" ovan={<Tillbaka href="/chef/konton" namn={ord.tillbaka} />} rubrik={namn ?? ord.olastNamn}>
            <Faktalista>
              <Fakta ord={ord.saldo}>{belopp(saldo, valuta)}</Fakta>
              <Fakta ord={ord.lage.namn}>{status === 'active' ? ord.lage.active : <Avvikelse>{ord.lage[status]}</Avvikelse>}</Fakta>
              <Fakta ord={ord.bolag}>{bolag ?? ord.borttagetBolag}</Fakta>
              <Fakta ord={ord.inloggning}>{namn === null ? ord.olastNamn : (inloggning ?? ord.medEpost)}</Fakta>
              <Fakta ord={ord.skapat}>{tidpunkt(skapad)}</Fakta>
            </Faktalista>
            <Lagesknappar spelare={id} status={status} />
          </Arbetsuppslag>
          <Arbetsuppslag
            niva={2}
            vy="trekort"
            rubrik={handelseord.rubrik}
            ingress={handelserna && handelserna.rader.length > 0 ? raden(handelserna) : undefined}
            className={SIST}
          >
            <Handelselista handelserna={handelserna} />
          </Arbetsuppslag>
        </main>
      </Skal>
    );
  },
  (tx, aktor, { delar }) => lasSpelaren(tx, aktor, delar.spelare ?? ''),
);

const raden = ({ rader, fler }: Lista<Journalrad>) => (fler ? handelseord.kapad(antal(rader.length)) : handelseord.rad);

function Handelselista({ handelserna }: { handelserna: Lista<Journalrad> | null }) {
  if (handelserna === null) return <Listbesked rubrik={handelseord.olast.rubrik}>{handelseord.olast.rad}</Listbesked>;
  if (handelserna.rader.length === 0) return <Listbesked rubrik={handelseord.tomt} />;
  return (
    <Radlista namn={handelseord.rubrik}>
      {handelserna.rader.map(({ slag, belopp: andring, saldoEfter, valuta, vid }, nr) => (
        <Arbetsrad
          // En rad har inget eget id, och listan ritas bara en gång.
          key={`${handelserna.rader.length - nr}`}
          liten
          namn={handelsenamn(slag)}
          lage={<span className="font-rubrik text-xl font-medium text-skrift tabular-nums">{belopp(andring, valuta)}</span>}
          fakta={[tidpunkt(vid), `${handelseord.saldoEfter} ${belopp(saldoEfter, valuta)}`]}
        />
      ))}
    </Radlista>
  );
}
