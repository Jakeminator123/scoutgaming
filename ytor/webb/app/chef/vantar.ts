// Väntar på chefens översikt: det som chefen kan behöva göra något åt. Varje rad leder till bolagets sida.
import { type Bolag, kravBehorighet, lasBolagen, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { lasChefensSpel, lasTilldelade, type Spel } from '@scout/grund-publicering';
import { spellage } from '../../delar/spellage.ts';
import { spelord } from '../../texter/chef/bolag.ts';
import { oversikt } from '../../texter/chef/oversikt.ts';
import { rapportord } from '../../texter/rapport.ts';

/** I den ordning som raderna står. */
const SLAG = ['pausat', 'inte_oppnat', 'utan_scen', 'utan_spel'] as const;

/** namn är spelets, eller bolagets när raden gäller hela bolaget. slug är alltid bolagets. */
export type Vantarad = { nyckel: string; slag: (typeof SLAG)[number]; namn: string; rad: string; slug: string };

/** Allt i samma läsning. Går en del inte att läsa finns ingen lista alls: en halv hade sett ut som hela. */
export async function lasVantar(tx: Tx, aktor: ScoutAktor): Promise<readonly Vantarad[]> {
  // Transaktionen är ny, så kontot läses om innan något annat läses.
  await kravBehorighet(tx, aktor, null, 'oversikt.lasa');
  const bolagen = await lasBolagen(tx, aktor);
  const spelen = await lasChefensSpel(tx, aktor);
  const medScen = new Set<string>();
  for (const { id } of bolagen.filter(arAktivt)) {
    if ((await lasTilldelade(tx, aktor, id)).some(({ aterkallad }) => aterkallad === null)) medScen.add(id);
  }
  return vantarader({ bolagen, spelen, medScen });
}

type Vantande = Pick<Spel, 'id' | 'namn' | 'lage' | 'pausadAv'>;
type Underlag = {
  bolagen: readonly Bolag[];
  /** Spelen per bolag, utan de borttagna. */
  spelen: readonly { bolag: { id: string }; spel: readonly Vantande[] }[];
  /** Bolagen som får använda minst en scen nu. */
  medScen: ReadonlySet<string>;
};

/** Varje sak står en gång. Ett avstängt bolag väntar inte på något: där når ingen spelen, och de går inte att öppna. */
export function vantarader({ bolagen, spelen, medScen }: Underlag): readonly Vantarad[] {
  const perBolag = new Map(spelen.map(({ bolag, spel }) => [bolag.id, spel]));
  const rader = bolagen.filter(arAktivt).flatMap((bolag) => {
    const egna = perBolag.get(bolag.id) ?? [];
    return [...egna.flatMap((spel) => spelraden(bolag, spel)), ...bolagsraden(bolag, medScen.has(bolag.id), egna.length > 0)];
  });
  return SLAG.flatMap((slag) => rader.filter((rad) => rad.slag === slag));
}

/** Det som står i stället för listan. null: listan har rader. Att inget väntar sägs bara när allt är läst. */
export function vantebesked(rader: readonly Vantarad[] | null): string | null {
  if (rader === null) return rapportord.olast.rubrik;
  return rader.length === 0 ? oversikt.vantar.inget : null;
}

// Inre -----------------------------------------------------------------------------------------------------------

const arAktivt = ({ lage }: Bolag): boolean => lage === 'active';

function spelraden(bolag: Bolag, spel: Vantande): Vantarad[] {
  const lage = spellage(spel);
  if (lage === 'oppet') return [];
  const slag = lage === 'inte_oppnat' ? 'inte_oppnat' : 'pausat';
  return [{ nyckel: `spel:${spel.id}`, slag, namn: spel.namn, rad: oversikt.vantar.spel(bolag.namn, spelord[lage]), slug: bolag.slug }];
}

/** Utan scen går det inte att publicera något spel, så då är det scenen som väntar. */
function bolagsraden({ id, namn, slug }: Bolag, harScen: boolean, harSpel: boolean): Vantarad[] {
  if (harScen && harSpel) return [];
  const slag = harScen ? 'utan_spel' : 'utan_scen';
  return [{ nyckel: `bolag:${id}`, slag, namn, rad: oversikt.vantar[slag], slug }];
}
