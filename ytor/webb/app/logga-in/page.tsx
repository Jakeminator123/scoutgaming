import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { saknade } from '../../miljo.ts';
import { inloggade, oppenSida } from '../../sida.ts';
import { studionsAdress } from '../../studion.ts';
import { loggaIn } from '../../texter/spelare/logga-in.ts';
import { valjSprak } from '../../texter/sprak.ts';
import { Formular } from './formular.tsx';
import { glomtvag, LANK } from './lank.ts';
import { Ram } from './ram.tsx';
import { registreringsvag } from './registrera/vag.ts';
import { Stangt } from './stangt.tsx';
import { avgorLage } from './tillbaka.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: loggaIn[valjSprak(await headers())].loggaIn };
}

/**
 * Ett formulär för spelare, bolag och Scout. Den som redan är inloggad går vidare, och utan inställningar visas bara ett besked.
 * Med byt=ja räknas ingen som inne: den som just valde lösenord till ett konto ska inte hamna hos ett annat.
 */
export default oppenSida('/logga-in', async ({ sprak, sok }) => {
  const ord = loggaIn[sprak];
  const till = sok.get('till');
  const klar = saknade().length === 0;
  const studion = studionsAdress() !== null;
  const inne = klar && sok.get('byt') !== 'ja' ? await inloggade(await headers()) : [];
  const lage = avgorLage({ klar, till, inne, studion });
  if (lage.slag === 'vidare') redirect(lage.till);
  if (lage.slag === 'stangt') return <Stangt sprak={sprak} />;
  const registreringen = registreringsvag(till);
  return (
    <Ram sprak={sprak} rubrik={ord.rubrik} ingress={ord.ingress}>
      <Formular sprak={sprak} till={till} studion={studion} />
      <p className="mt-4 text-base">
        <a href={glomtvag(till)} className={LANK}>
          {ord.glomt}
        </a>
      </p>
      {registreringen ? (
        <p className="flex flex-wrap items-center gap-x-2 text-base text-svag">
          {ord.nySpelare.fraga}
          <a href={registreringen} className={LANK}>
            {ord.nySpelare.skapa}
          </a>
        </p>
      ) : null}
    </Ram>
  );
});
