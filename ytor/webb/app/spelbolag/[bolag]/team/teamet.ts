// Läsningen till bolagets team. Går den inte visas ingen sida alls, aldrig ett tomt team.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import { bolagsrollHarRatt } from '@scout/grund-bolag/behorighet';
import { lasTeamet } from '../../../../delar/inbjudan.ts';
import type { Bolagslage } from '../../../../delar/med-bolag.ts';
import { type Teamrad, teamrader } from '../../../../delar/team.ts';

export type Teamsidan = { bolag: Bolag; harFlera: boolean; rader: readonly Teamrad[]; farBjudaIn: boolean; sedd: number };

export async function lasTeamsidan({ tx, aktor, bolag }: Bolagslage): Promise<Teamsidan> {
  const mina = await minaBolag(tx, aktor);
  const roll = mina.find(({ id }) => id === bolag.id)?.roll;
  // En läsare får inte läsa journalen, och ser därför ingen adress.
  const { team, adresser, sedd } = await lasTeamet(tx, aktor, bolag.id, bolagsrollHarRatt(roll, 'journal.lasa'));
  return {
    bolag,
    harFlera: mina.length > 1,
    rader: teamrader(team, aktor.kontoId, adresser),
    // Bara om formuläret ska synas. Rutten prövar rätten själv.
    farBjudaIn: bolagsrollHarRatt(roll, 'team.bjud_in'),
    sedd,
  };
}
