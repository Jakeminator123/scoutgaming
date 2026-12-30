import { vyerFor } from '@scout/grund-konton/regler';
import { Sida, Valkort } from '@scout/visning-utseende';
import { Chefsikon, Utvecklarikon } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { Skal } from '../../../delar/skal.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studionsAdress } from '../../../studion.ts';
import { roll } from '../../../texter/chef/roll.ts';
import { start } from '../tillbaka.ts';

export const metadata: Metadata = { title: roll.titel };

const HAR = '/logga-in/roll';
const KORT = {
  chef: { ...roll.chef, href: '/chef', ikon: <Chefsikon aria-hidden /> },
  utvecklare: { ...roll.utvecklare, href: '/studio', ikon: <Utvecklarikon aria-hidden /> },
} as const;

// Bilden ligger överst och tonar ut ovanför rubriken, så att valen är det man ser. På telefon börjar den under namnet,
// och en telefon på tvären visar bara valen.
export default skyddadSida('/logga-in/roll', ({ aktor }) => {
  const vyer = vyerFor(aktor.roll);
  // Den som bara har en del, och den är byggd, har inget att välja.
  const studion = studionsAdress() !== null;
  const till = start({ yta: 'scout', vyer }, { studion });
  if (till !== HAR) redirect(till);
  const kort = vyer.map((vy) => ({ ...KORT[vy], kommer: vy === 'utvecklare' && !studion }));
  const flera = kort.length > 1;
  return (
    <Skal hem="/" vem={aktor.namn} yta="scout">
      <Sida className="relative isolate justify-center overflow-x-clip pt-40 sm:justify-start sm:pt-80 liggande:pt-8">
        <div aria-hidden className="absolute inset-x-0 top-0 -z-10 mx-auto max-w-2xl opacity-60 mask-b-from-30% mask-b-to-85% max-sm:top-8 max-sm:mask-t-from-80% sm:mask-x-from-75% liggande:hidden">
          <Scenbild bakgrund="salong" bord="gront" dealer="Dealer A" className="h-auto w-full" />
        </div>
        <div className={`mx-auto w-full text-center ${flera ? 'max-w-4xl' : 'max-w-lg'}`}>
          <h1 className="text-sidrubrik">{roll.rubrik}</h1>
          <p className="mt-4 text-lg text-skrift">{kort.every(({ kommer }) => kommer) ? roll.vantar : roll.ingress}</p>
          <div className={`mt-8 grid gap-4 sm:mt-12 ${flera ? 'md:grid-cols-2' : ''}`}>
            {kort.map(({ namn, rad, href, kommer, ikon }) => (
              <Valkort key={href} className="min-h-36" href={href} kommer={kommer} rubrik={namn} rad={rad} ikon={ikon} />
            ))}
          </div>
        </div>
      </Sida>
    </Skal>
  );
});
