import { minaBolag } from '@scout/grund-bolag';
import type { Metadata } from 'next';
import { forbidden, redirect } from 'next/navigation';
import { Arbetsrad, Radlista } from '../../delar/arbetsrad.tsx';
import { Arbetssida } from '../../delar/arbetssida.tsx';
import { dukningen } from '../../delar/dukning.ts';
import { Skal } from '../../delar/skal.tsx';
import { skyddadSida } from '../../sida.ts';
import { valj } from '../../texter/spelbolag/start.ts';
import { bolagetsAdress, valjBolag } from './bolagsval.ts';

export const metadata: Metadata = { title: valj.titel };

type Mina = Awaited<ReturnType<typeof minaBolag>>;

export default skyddadSida<'/spelbolag', Mina>(
  '/spelbolag',
  ({ data }) => {
    const val = valjBolag(data);
    if (val.slag === 'nekad') forbidden();
    if (val.slag === 'vidare') redirect(val.till);
    return (
      <Skal hem="/spelbolag" yta="operator">
        <Arbetssida
          vy="sida"
          rader={Object.fromEntries(val.bolagen.map(({ slug }) => [slug, { ...dukningen(slug), bild: null }]))}
          rubrik={valj.rubrik}
          ingress={valj.ingress}
        >
          <Radlista namn={valj.titel}>
            {val.bolagen.map(({ id, slug, namn, roll }) => (
              <Arbetsrad key={id} rum={slug} href={bolagetsAdress(slug)} namn={namn} fakta={valj.roll[roll]} />
            ))}
          </Radlista>
        </Arbetssida>
      </Skal>
    );
  },
  (tx, aktor) => minaBolag(tx, aktor),
);
