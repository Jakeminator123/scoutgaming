import type { Ekonomirad } from '@scout/grund-planbok/rapport';
import { Kort, Sektion } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import { bolaget, olast } from '../../../../texter/chef/bolag.ts';
import { medNoll } from '../bolagslista.ts';
import { Fakta } from '../fakta.tsx';

/** Veckans tal, ett kort per valuta. null: de gick inte att läsa, och då visas inga tal alls. */
export function Resultat({ rader, valuta }: { rader: readonly Ekonomirad[] | null; valuta: string }) {
  const { rubrik, rad, tal } = bolaget.resultat;
  return (
    <Sektion rubrik={rubrik} rad={rad}>
      {rader === null ? (
        <Kort>{olast}</Kort>
      ) : (
        <div className="grid gap-3">
          {medNoll(rader, valuta).map((en) => (
            <Kort key={en.valuta}>
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-6 gap-y-4">
                <Fakta namn={tal.insats}>{belopp(en.insats, en.valuta)}</Fakta>
                <Fakta namn={tal.ater}>{belopp(en.ater, en.valuta)}</Fakta>
                <Fakta namn={tal.netto}>{belopp(en.netto, en.valuta)}</Fakta>
                <Fakta namn={tal.rundor}>{antal(en.rundor)}</Fakta>
              </dl>
            </Kort>
          ))}
        </div>
      )}
    </Sektion>
  );
}
