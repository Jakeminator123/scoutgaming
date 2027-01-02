import { minaBolag } from '@scout/grund-bolag';
import { Sida, Valkort } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { forbidden, redirect } from 'next/navigation';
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
        <Sida className="relative isolate justify-center">
          <div aria-hidden className="ljuskagla absolute inset-0 -z-10" />
          <div className="mx-auto w-full max-w-4xl text-center">
            <h1 className="text-sidrubrik">{valj.rubrik}</h1>
            <p className="mt-4 text-lg text-svag">{valj.ingress}</p>
            <ul className="mt-8 grid gap-4 sm:mt-12 md:grid-cols-2">
              {val.bolagen.map(({ id, slug, namn, roll }) => (
                <li key={id}>
                  <Valkort
                    className="h-full min-h-36"
                    href={bolagetsAdress(slug)}
                    rubrik={namn}
                    rad={valj.roll[roll]}
                    ikon={<span aria-hidden className="font-rubrik text-xl font-medium uppercase">{[...namn][0]}</span>}
                  />
                </li>
              ))}
            </ul>
          </div>
        </Sida>
      </Skal>
    );
  },
  (tx, aktor) => minaBolag(tx, aktor),
);
