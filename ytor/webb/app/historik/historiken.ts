// Spelarens summor och rundor: läsningen, och raderna som sidan ritar. Här räknas inget: varje belopp är plånbokens.
import type { Tx } from '@scout/grund-databas';
import { egetBevis, type SpelarAktor } from '@scout/grund-konton';
import { type Spelarhistorik, spelarhistorik, type Spelarrunda, spelarrundor } from '@scout/grund-planbok/rapport';
import { lasSpelnamn } from '@scout/grund-publicering';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import { historik } from '../../texter/spelare/historik.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { lasSpelaruppgifter, type Spelaruppgifter } from '../profil/spelaruppgifter.ts';

/** summor är null när de inte gick att läsa. rundor är de senaste, nyast först. namn är spelens, och ett borttaget kan saknas. */
export type Historiken = Spelaruppgifter & {
  summor: Spelarhistorik | null;
  rundor: readonly Spelarrunda[];
  namn: ReadonlyMap<string, string>;
};
/** utfall är null när beloppet inte gick att läsa. */
export type Rundrad = {
  nyckel: string;
  spel: string;
  nar: string;
  insats: string;
  ater: string;
  netto: string;
  utfall: 'vinst' | 'forlust' | 'lika' | null;
};
/** forst: talet syns på en gång också på en telefon. Resten ligger där bakom Visa mer, så att rundorna syns utan att man bläddrar. */
export type Summa = { namn: string; varde: string; forst: boolean };
/** fler: det finns äldre rundor som inte visas. Summorna gäller alla. Saldot står i huvudet och inte här. */
export type Historikbild = { summor: readonly Summa[] | null; rader: readonly Rundrad[]; fler: boolean };

/** Allt i sidans egen läsning, så att saldot, summorna och rundorna är ur samma ögonblick. */
export async function lasHistoriken(tx: Tx, aktor: SpelarAktor): Promise<Historiken> {
  const bevis = egetBevis(tx, aktor);
  const uppgifter = await lasSpelaruppgifter(tx, aktor);
  const summor = await spelarhistorik(tx, bevis);
  const rundor = await spelarrundor(tx, bevis);
  const namn = await lasSpelnamn(tx, bevis, [...new Set(rundor.map(({ spelId }) => spelId))]);
  return { ...uppgifter, summor, rundor, namn };
}

/** Raderna som text. Varje rad har sin egen valuta, och det som inte går att läsa blir ett streck. */
export function visaHistoriken({ summor, rundor, namn }: Pick<Historiken, 'summor' | 'rundor' | 'namn'>, sprak: Sprak): Historikbild {
  const ord = historik[sprak];
  return {
    summor: summor && [
      { namn: ord.summor.rundor, varde: antal(summor.rundor, sprak), forst: true },
      { namn: ord.summor.vunna, varde: antal(summor.vunna, sprak), forst: false },
      { namn: ord.summor.forlorade, varde: antal(summor.forlorade, sprak), forst: false },
      { namn: ord.summor.insats, varde: belopp(summor.insats, summor.valuta, sprak), forst: false },
      { namn: ord.summor.ater, varde: belopp(summor.ater, summor.valuta, sprak), forst: false },
      { namn: ord.summor.netto, varde: belopp(summor.netto, summor.valuta, sprak), forst: true },
    ],
    rader: rundor.map((runda) => ({
      nyckel: runda.rundaId,
      spel: namn.get(runda.spelId) ?? ord.borttaget,
      nar: tiden(runda.vid, sprak),
      insats: belopp(runda.insats, runda.valuta, sprak),
      ater: belopp(runda.ater, runda.valuta, sprak),
      netto: belopp(runda.netto, runda.valuta, sprak),
      utfall: utfallet(runda.netto),
    })),
    fler: summor !== null && summor.rundor > rundor.length,
  };
}

// Inre -----------------------------------------------------------------------------------------------------------

const TID = { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Stockholm' } as const;
const KLOCKA = { sv: new Intl.DateTimeFormat('sv-SE', TID), en: new Intl.DateTimeFormat('en-GB', TID) } as const;

/** Svensk tid, också när servern går i en annan. */
function tiden(vid: Date, sprak: Sprak): string {
  return Number.isNaN(vid.getTime()) ? '—' : KLOCKA[sprak].format(vid);
}

/** Bara tecknet på plånbokens netto. */
function utfallet(netto: number): Rundrad['utfall'] {
  if (!Number.isSafeInteger(netto)) return null;
  if (netto === 0) return 'lika';
  return netto > 0 ? 'vinst' : 'forlust';
}
