import { Sidhuvud } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { oppenSida } from '../../../sida.ts';
import { nyttSpel } from '../../../texter/visning/nytt-spel.ts';
import { bolagUrAdress, scenerUrAdress } from '../scen.ts';
import { Formular } from './formular.tsx';

export const metadata: Metadata = { title: nyttSpel.titel };

const MENY = [
  { namn: nyttSpel.meny.spel, href: '/visning/nytt-spel', aktuell: true },
  { namn: nyttSpel.meny.rapport, href: '/visning/nytt-spel/rapport', kommer: true },
  { namn: nyttSpel.meny.team, href: '/visning/nytt-spel/team', kommer: true },
];

/** Scenen och bolaget följer med i adressen från studions steg 5. Utan dem visas exemplen hos Bolag A. */
export default oppenSida('/visning/nytt-spel', ({ sok }) => (
  <>
    <Sidhuvud hem="/visning" meny={MENY} />
    <Formular key={sok.toString()} scener={scenerUrAdress(sok)} bolag={bolagUrAdress(sok).namn} />
  </>
));
