import { Lankknapp, Sida, Sidhuvud } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { saknad } from '../texter/spelare/saknad.ts';

export const metadata: Metadata = { title: saknad.rubrik };

export default function Saknad() {
  return (
    <>
      <Sidhuvud hem="/" bred />
      <Sida bred rubrik={saknad.rubrik} ingress={saknad.ingress}>
        <div>
          <Lankknapp href="/" slag="primar" storlek="stor" rund>
            {saknad.hem}
          </Lankknapp>
        </div>
      </Sida>
    </>
  );
}
