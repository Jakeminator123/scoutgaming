import { vyerFor } from '@scout/grund-konton/regler';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Skal } from '../../../delar/skal.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studionsAdress } from '../../../studion.ts';
import { roll } from '../../../texter/chef/roll.ts';
import { start } from '../tillbaka.ts';
import { Rollval } from './rollval.tsx';

export const metadata: Metadata = { title: roll.titel };

const HAR = '/logga-in/roll';
const VAGAR = { chef: '/chef', utvecklare: '/studio' } as const;

export default skyddadSida('/logga-in/roll', ({ aktor }) => {
  const vyer = vyerFor(aktor.roll);
  // Den som bara har en del, och den är byggd, har inget att välja.
  const studion = studionsAdress() !== null;
  const till = start({ yta: 'scout', vyer }, { studion });
  if (till !== HAR) redirect(till);
  // Studion är en egen app, och kan saknas.
  const delar = vyer.map((del) => {
    const istudion = del === 'utvecklare';
    return { del, ...roll[del], href: VAGAR[del], hel: istudion, kommer: istudion && !studion ? roll.kommer : undefined };
  });
  return (
    <Skal hem="/" vem={aktor.namn} yta="scout">
      <Rollval rubrik={roll.rubrik} ingress={delar.every(({ kommer }) => kommer) ? roll.vantar : roll.ingress} delar={delar} />
    </Skal>
  );
});
