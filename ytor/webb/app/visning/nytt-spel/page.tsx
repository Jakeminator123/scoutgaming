import { Sidhuvud } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { nyttSpel } from '../../../texter/visning/nytt-spel.ts';
import { bolagUrAdress, scenerUrAdress } from '../scen.ts';
import { Formular } from './formular.tsx';

export const metadata: Metadata = { title: nyttSpel.titel };

const MENY = [
  { namn: nyttSpel.meny.spel, href: '/visning/nytt-spel', aktuell: true },
  { namn: nyttSpel.meny.rapport, href: '/visning/nytt-spel/rapport', kommer: true },
  { namn: nyttSpel.meny.team, href: '/visning/nytt-spel/team', kommer: true },
];

type Adress = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Scenen och bolaget följer med i adressen från studions steg 5. Utan dem visas exemplen hos Bolag A. */
export default async function NyttSpel({ searchParams }: Adress) {
  const fraga = new URLSearchParams(Object.entries(await searchParams).flatMap(([namn, varde]) => (typeof varde === 'string' ? [[namn, varde]] : [])));
  return (
    <>
      <Sidhuvud hem="/visning" meny={MENY} />
      <Formular key={fraga.toString()} scener={scenerUrAdress(fraga)} bolag={bolagUrAdress(fraga).namn} />
    </>
  );
}
