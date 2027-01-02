import { knappklass } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Beskedsida } from '../../../delar/beskedsida.tsx';
import { bolagslagret } from '../../../bolagslager.ts';
import { pool, saknade } from '../../../miljo.ts';
import { inloggade, oppenSida } from '../../../sida.ts';
import { lobbyadress } from '../../../sidor.ts';
import { registrera } from '../../../texter/spelare/registrera.ts';
import { type Sprak, valjSprak } from '../../../texter/sprak.ts';
import { LANK } from '../lank.ts';
import { Ram } from '../ram.tsx';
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
  const [last, ytor] = await Promise.all([lasTillSidan(pool, begarda, bolagslagret.hitta), inloggade(huvuden)]);
  if (last === 'fel') return <Besked slag="stangt" sprak={sprak} />;
  const { bolag } = last;

  const hem = bolag && !bolag.hus ? lobbyadress(bolag.slug) : '/lobby';
  const till = landning(SPELAREN, sok.get('till') ?? hem, UTAN_STUDION);
  // Bara spelarens konto räknas. Den som är inne på en annan yta får formuläret och är kvar inloggad där.
  const lage = avgorLage({ klar: true, till, inne: ytor.filter(({ yta }) => yta === 'player'), ...UTAN_STUDION });
  if (lage.slag === 'vidare') redirect(lage.till);
  if (!bolag) return <Besked slag="nej" sprak={sprak} />;

  const ord = registrera[sprak];
  const inloggningen = `/logga-in?${new URLSearchParams({ till })}`;
  return (
    <Ram sprak={sprak} rubrik={ord.rubrik} ingress={bolag.hus ? ord.hosAlla : ord.hosBolaget(bolag.namn)}>
      <Formular sprak={sprak} bolag={begarda[0] ?? null} till={till} inloggningen={inloggningen} />
      <p className="-mt-2 flex flex-wrap items-center gap-x-2 text-base text-svag">
        {ord.harKonto}
        <Link href={inloggningen} prefetch={false} transitionTypes={['bakat']} className={LANK}>
          {ord.loggaIn}
        </Link>
      </p>
    </Ram>
  );
});

function Besked({ slag, sprak }: { slag: 'stangt' | 'nej'; sprak: Sprak }) {
  const ord = registrera[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={ord[slag].rubrik} ingress={ord[slag].ingress}>
      <Link href="/" transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
        {ord.hem}
      </Link>
    </Beskedsida>
  );
}
