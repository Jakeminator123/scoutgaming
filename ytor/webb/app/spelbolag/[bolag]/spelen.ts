// Läsningarna till Era spel, och det som står på varje kort. Sidan ritar bara.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import { bolagsrollHarRatt } from '@scout/grund-bolag/behorighet';
import { bolagsrapport } from '@scout/grund-planbok/rapport';
import { lasBolagetsSpel } from '@scout/grund-publicering';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import type { Bolagslage } from '../../../delar/med-bolag.ts';
import { type Bolagetsspel, type Lagesord, spellage } from '../../../delar/spellage.ts';
import { veckan } from '../../../delar/veckan.ts';
import { lobby } from '../../../texter/spelare/lobby.ts';
import { start } from '../../../texter/spelbolag/start.ts';
import { egenvag, lobbyvag } from '../../lobby/lobbyval.ts';
import { kortlekensSida, speletsSida } from '../bolagsval.ts';

/** farSkapa avgör bara vad som syns: Nytt spel och knapparna på korten. Sidorna och rutterna bakom dem prövar rätten själva. */
export type Spelsidan = { bolag: Bolag; harFlera: boolean; farSkapa: boolean; spelen: readonly Bolagetsspel[] };

/** Det som sidan kräver. Går det inte att läsa visas ingen sida alls. */
export async function lasSpelsidan({ tx, aktor, bolag }: Bolagslage): Promise<Spelsidan> {
  const spelen = await lasBolagetsSpel(tx, aktor, bolag.id);
  const mina = await minaBolag(tx, aktor);
  const roll = mina.find(({ id }) => id === bolag.id)?.roll;
  return { bolag, harFlera: mina.length > 1, farSkapa: bolagsrollHarRatt(roll, 'spel.skapa'), spelen };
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
  /** Färgen på bilden räknas ur den, så att den är samma som i lobbyn. */
  adress: string;
  lage: Lagesord;
  /** Spelets kort i lobbyn. null när spelet inte är öppet: då finns det inte där. */
  href: string | null;
  /** Kontrollera kortleken, också för en läsare. null för ett spel som aldrig har lagts ut. */
  kortleken: string | null;
  /** Spelet visar dealerns bord, för bolagets eget har en annan form. Bara ja eller nej. Nej när det först behövs en ny dealer. */
  bordBytt: boolean;
  fakta: readonly { namn: string; varde: string }[];
};

/** Spelet som just lades ut, ur adressen till sidan. Bara ett av bolagets egna, och bara om det är öppet: annars inget besked. */
export function utlagt(spelen: readonly Bolagetsspel[], bolag: Pick<Bolag, 'slug' | 'hus'>, adress: string | null): { namn: string; href: string } | null {
  const spel = spelen.find((ett) => ett.adress === adress);
  const href = spel && lobbykortet(spel, bolag);
  return href ? { namn: spel.namn, href } : null;
}

/** Spelet som just sparades, ur adressen till sidan. Bara ett av bolagets egna som är utlagt: annars inget besked. */
export function sparat(spelen: readonly Bolagetsspel[], adress: string | null): { namn: string; pausat: boolean } | null {
  const spel = spelen.find((ett) => ett.adress === adress && ett.publicerat !== null);
  return spel ? { namn: spel.namn, pausat: spellage(spel) !== 'oppet' } : null;
}

/**
 * andra är vägen till Ändra spel. valjDealer: dealern är borttagen, och samma väg heter då Välj dealer. lage är det som knappen
 * byter till, och null när bolaget inte får byta.
 */
export type Spelknappar = { andra: string; valjDealer: boolean; lage: { till: 'live' | 'paused'; revision: number } | null };

/** Bara Scout häver Scouts paus. Ett spel vars dealer är borttagen öppnas inte förrän det har fått en ny. */
const BYTER_TILL: Readonly<Record<Lagesord, 'live' | 'paused' | null>> = {
  oppet: 'paused', pausat: 'live', inte_oppnat: 'live', pausat_av_scout: null, pausat_radering: null,
};

/** bolag är bolagets adress. null: inga knappar, för en läsare och för ett spel som aldrig har lagts ut. */
export function knapparna(spel: Bolagetsspel, bolag: string, farSkapa: boolean): Spelknappar | null {
  if (!farSkapa || spel.publicerat === null) return null;
  const lage = spellage(spel);
  const till = BYTER_TILL[lage];
  return { andra: speletsSida(bolag, spel.adress), valjDealer: lage === 'pausat_radering', lage: till && { till, revision: spel.revision } };
}

/** Spelets kort i lobbyn. Ett spel hos Scout ligger i den gemensamma lobbyn, och ett som inte är öppet ligger inte i någon. */
const lobbykortet = (spel: Bolagetsspel, { slug, hus }: Pick<Bolag, 'slug' | 'hus'>): string | null =>
  spellage(spel) !== 'oppet' ? null : hus ? lobbyvag({ bolag: slug, bord: spel.adress }) : egenvag(slug, spel.adress);

const DATUM = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'Europe/Stockholm' });

/** rundor är null när de inte gick att läsa. Det får aldrig se ut som noll. */
export function kortet(spel: Bolagetsspel, bolag: Pick<Bolag, 'slug' | 'hus'>, rundor: ReadonlyMap<string, number> | null): Spelkortet {
  const { kort } = start;
  const { franTill, spraknamn } = lobby.sv.kort;
  const { id, namn, adress, valuta, publicerat } = spel;
  const lage = spellage(spel);
  return {
    id,
    namn,
    adress,
    lage,
    href: lobbykortet(spel, bolag),
    kortleken: publicerat && kortlekensSida(bolag.slug, adress),
    bordBytt: lage !== 'pausat_radering' && publicerat !== null && publicerat.ownTableDesignId !== null,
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
