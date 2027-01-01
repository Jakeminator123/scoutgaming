import type { Tx } from '@scout/grund-databas';
import { lasDealrarUtanPerson } from '@scout/innehall-dockor/lagring';
import type { Personkort } from '@scout/innehall-personer/format';
import { lasPersoner, lasRaderingsjobb } from '@scout/innehall-personer/lagring';
import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { jobbuppgift } from '../../../delar/jobblage.ts';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import type { Dealerutanperson } from './knyt.tsx';
import { NyDealer } from './ny-dealer.tsx';
import { Personer, type Raderingar } from './personer.tsx';

const text = studio.steg['1-input'];

export const metadata: Metadata = { title: text.namn };

type Uppgifter = { personer: readonly Personkort[]; raderingar: Raderingar; dealrar: readonly Dealerutanperson[] };

/** Förloppet hör till personen, så det finns kvar när sidan laddas om. */
async function las(tx: Tx): Promise<Uppgifter> {
  const personer = await lasPersoner(tx, new Date());
  const raderingar: Record<string, Raderingar[string]> = {};
  for (const { id, lage } of personer) {
    const jobb = lage === 'raderas' ? await lasRaderingsjobb(tx, id) : null;
    if (jobb) raderingar[id] = jobbuppgift(jobb);
  }
  // Listan behövs bara på kortet för en person som är klar.
  const dealrar = personer.some(({ lage }) => lage === 'klar') ? await lasDealrarUtanPerson(tx) : [];
  return { personer, raderingar, dealrar };
}

export default skyddadSida<Uppgifter>(
  '/1-input',
  ({ aktor, data }) => (
    <Skal aktor={aktor} aktuellt={1}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="py-6 sm:py-10">
        <Personer {...data} />
        <NyDealer personer={data.personer} />
        <Stegnav id="1-input" />
      </Sida>
    </Skal>
  ),
  las,
);
