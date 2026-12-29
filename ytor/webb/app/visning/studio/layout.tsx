import { Lankknapp, Sidhuvud } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { studio } from '../../../texter/visning/studio.ts';

export const metadata: Metadata = { title: studio.titel };

export default function Studiolayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Sidhuvud hem="/visning" hoger={<Lankknapp href="/visning/chef">{studio.tillChefen}</Lankknapp>} />
      {children}
    </>
  );
}
