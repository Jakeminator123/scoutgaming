// Läsningarna till Era spel, och det som står på varje kort. Sidan ritar bara.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import { bolagsrapport } from '@scout/grund-planbok/rapport';
import { lasBolagetsSpel } from '@scout/grund-publicering';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Bolagslage } from '../../../delar/med-bolag.ts';
import { type Bolagetsspel, type Lagesord, spellage } from '../../../delar/spellage.ts';
import { veckan } from '../../../delar/veckan.ts';
import { lobby } from '../../../texter/spelare/lobby.ts';
import { start } from '../../../texter/spelbolag/start.ts';
import { egenvag, lobbyvag } from '../../lobby/lobbyval.ts';

export type Spelsidan = { bolag: Bolag; harFlera: boolean; spelen: readonly Bolagetsspel[] };

/** Det som sidan kräver. Går det inte att läsa visas ingen sida alls. */
export async function lasSpelsidan({ tx, aktor, bolag }: Bolagslage): Promise<Spelsidan> {
  const spelen = await lasBolagetsSpel(tx, aktor, bolag.id);
  return { bolag, harFlera: (await minaBolag(tx, aktor)).length > 1, spelen };
}

/** Rundorna de senaste sju dygnen, från spelets id. Ett spel utan rundor saknas i svaret. Kräver beviset för rapport.lasa. */
export const lasRundor = (nu: Date) => async ({ tx, bevis }: Bolagslage): Promise<ReadonlyMap<string, number>> => {
  const rundor = new Map<string, number>();
  for (const rad of await bolagsrapport(tx, bevis, { period: veckan(nu) })) {
    rundor.set(rad.spelId, (rundor.get(rad.spelId) ?? 0) + rad.rundor);
  }
  return rundor;
};

export type Spelkortet = {
  id: string;
  namn: string;
  /** Färgen på bilden räknas ur adressen, så att den är samma som i lobbyn. */
  ton: string;
  lage: Lagesord;
  /** Spelets kort i lobbyn. null när spelet inte är öppet: då finns det inte där. */
  href: string | null;
  fakta: readonly { namn: string; varde: string }[];
};

const DATUM = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'Europe/Stockholm' });

/** Ett spel hos Scout ligger i den gemensamma lobbyn. rundor är null när de inte gick att läsa. Det får aldrig se ut som noll. */
export function kortet(spel: Bolagetsspel, { slug, hus }: Pick<Bolag, 'slug' | 'hus'>, rundor: ReadonlyMap<string, number> | null): Spelkortet {
  const { kort } = start;
  const { franTill, spraknamn } = lobby.sv.kort;
  const lage = spellage(spel);
  const { id, namn, adress, valuta, publicerat } = spel;
  return {
    id,
    namn,
    ton: adress,
    lage,
    href: lage !== 'oppet' ? null : hus ? lobbyvag({ bolag: slug, bord: adress }) : egenvag(slug, adress),
    fakta: [
      ...(publicerat
        ? [
          { namn: kort.grans, varde: franTill(belopp(publicerat.granser.minMinor, valuta), belopp(publicerat.granser.maxMinor, valuta)) },
          { namn: kort.sprak, varde: spraknamn[publicerat.sprak] },
        ]
        : []),
      { namn: kort.rundor, varde: rundor === null ? kort.kundeInte : antal(rundor.get(id) ?? 0) },
      { namn: kort.publicerat, varde: publicerat ? DATUM.format(publicerat.vid) : kort.aldrig },
    ],
  };
}
