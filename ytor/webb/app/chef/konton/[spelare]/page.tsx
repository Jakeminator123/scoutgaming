import type { Journalrad, Lista } from '@scout/grund-planbok/rapport';
import { Fel, Kort, Lankknapp, Listrad, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { lasKalla } from '../../../../delar/las.ts';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { handelser as handelseord, spelaren as ord } from '../../../../texter/chef/konton.ts';
import { Fakta } from '../../bolag/fakta.tsx';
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
        <Sida rubrik={namn ?? ord.olastNamn} atgarder={<Lankknapp href="/chef/konton">{ord.tillbaka}</Lankknapp>}>
          <Kort className="grid gap-6">
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-6 gap-y-4">
              <Fakta namn={ord.saldo}>{belopp(saldo, valuta)}</Fakta>
              <Fakta namn={ord.lage.namn}>{ord.lage[status]}</Fakta>
              <Fakta namn={ord.bolag}>{bolag ?? ord.borttagetBolag}</Fakta>
              <Fakta namn={ord.inloggning}>
                <span className="wrap-anywhere">{namn === null ? ord.olastNamn : (inloggning ?? ord.medEpost)}</span>
              </Fakta>
              <Fakta namn={ord.skapat}>{tidpunkt(skapad)}</Fakta>
            </dl>
            <Lagesknappar spelare={id} status={status} />
          </Kort>
          <Sektion rubrik={handelseord.rubrik} rad={handelserna && handelserna.rader.length > 0 ? raden(handelserna) : null}>
            <Handelselista handelserna={handelserna} />
          </Sektion>
        </Sida>
      </Skal>
    );
  },
  (tx, aktor, { delar }) => lasSpelaren(tx, aktor, delar.spelare ?? ''),
);

const raden = ({ rader, fler }: Lista<Journalrad>) => (fler ? handelseord.kapad(antal(rader.length)) : handelseord.rad);

function Handelselista({ handelserna }: { handelserna: Lista<Journalrad> | null }) {
  if (handelserna === null) return <Fel rubrik={handelseord.olast.rubrik}>{handelseord.olast.rad}</Fel>;
  if (handelserna.rader.length === 0) return <Tomt rubrik={handelseord.tomt} />;
  return (
    <ul aria-label={handelseord.rubrik} className="grid gap-2">
      {handelserna.rader.map(({ slag, belopp: andring, saldoEfter, valuta, vid }, nr) => (
        <Listrad
          // En rad har inget eget id, och listan ritas bara en gång.
          key={`${handelserna.rader.length - nr}`}
          rubrik={handelsenamn(slag)}
          rad={
            <>
              <p>{tidpunkt(vid)}</p>
              <p className="mt-1 tabular-nums">
                {handelseord.saldoEfter} {belopp(saldoEfter, valuta)}
              </p>
            </>
          }
          atgarder={<p className="text-md tabular-nums">{belopp(andring, valuta)}</p>}
        />
      ))}
    </ul>
  );
}
