import { Lankknapp, Sida, Sidhuvud } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Beskedsida } from '../../../delar/beskedsida.tsx';
import { Bordsbild } from '../../../delar/bordsbild.tsx';
import { pool, saknade } from '../../../miljo.ts';
import { inloggade, oppenSida } from '../../../sida.ts';
import { lobbyadress } from '../../../sidor.ts';
import { entre } from '../../../texter/spelare/entre.ts';
import { registrera } from '../../../texter/spelare/registrera.ts';
import { type Sprak, valjSprak } from '../../../texter/sprak.ts';
import { avgorLage, type Inloggad, landning } from '../tillbaka.ts';
import { lasTillSidan } from './bolaget.ts';
import { Formular } from './formular.tsx';

const SPELAREN: Inloggad = { yta: 'player', vyer: [] };
const UTAN_STUDION = { studion: false };

export async function generateMetadata(): Promise<Metadata> {
  return { title: registrera[valjSprak(await headers())].skapa };
}

/** En ny spelares konto. Bolaget tas ur adressen, och sidan säger alltid var kontot gäller. Den som redan är inne som spelare går vidare. */
export default oppenSida('/logga-in/registrera', async ({ sprak, sok, alla }) => {
  if (saknade().length > 0) return <Besked slag="stangt" sprak={sprak} />;
  // Alla värden, aldrig sok: där är ett dubbelt bolag struket, och då hade kontot hamnat hos Scout.
  const begarda = alla.getAll('bolag');
  const huvuden = await headers();
  const [last, ytor] = await Promise.all([lasTillSidan(pool, begarda), inloggade(huvuden)]);
  if (last === 'fel') return <Besked slag="stangt" sprak={sprak} />;
  const { bolag } = last;

  const hem = bolag && !bolag.hus ? lobbyadress(bolag.slug) : '/lobby';
  const till = landning(SPELAREN, sok.get('till') ?? hem, UTAN_STUDION);
  // Bara spelarens konto räknas. Den som är inne på en annan yta får formuläret och är kvar inloggad där.
  const lage = avgorLage({ klar: true, till, inne: ytor.filter(({ yta }) => yta === 'player'), ...UTAN_STUDION });
  if (lage.slag === 'vidare') redirect(lage.till);
  if (!bolag) return <Besked slag="nej" sprak={sprak} />;

  const ord = registrera[sprak];
  return (
    <>
      <Sidhuvud hem="/" bred sprak={sprak} />
      <Sida bred className="relative isolate overflow-clip lg:pt-[max(3rem,12svh)] liggande:py-5">
        <div aria-hidden className="prickar absolute inset-0 -z-10" />
        <div aria-hidden className="absolute bottom-0 left-0 -z-10 hidden w-[58%] translate-y-[38%] mask-t-from-30% opacity-45 lg:block liggande:hidden">
          <Bordsbild tryck={entre[sprak].tryck} className="h-auto w-full" />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-16 liggande:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            <h1 className="text-storrubrik liggande:text-sidrubrik">
              {ord.rubrik[0]} <span className="text-accent lg:block">{ord.rubrik[1]}</span>
            </h1>
            <p className="mt-4 max-w-md text-lg text-pretty wrap-break-word text-svag lg:mt-8">
              {bolag.hus ? ord.hosAlla : ord.hosBolaget(bolag.namn)}
            </p>
          </div>
          <div className="w-full max-w-md lg:max-w-none">
            <Formular sprak={sprak} bolag={begarda[0] ?? null} till={till} />
          </div>
        </div>
      </Sida>
    </>
  );
});

function Besked({ slag, sprak }: { slag: 'stangt' | 'nej'; sprak: Sprak }) {
  const ord = registrera[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={ord[slag].rubrik} ingress={ord[slag].ingress} langtOrd>
      <Lankknapp href="/" slag="primar" storlek="stor" rund>
        {ord.hem}
      </Lankknapp>
    </Beskedsida>
  );
}
