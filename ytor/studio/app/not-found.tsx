import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { studioadress } from '../steg.ts';
import { studio } from '../texter/studio.ts';

const { rubrik, ingress, tillStudion } = studio.saknad;

export const metadata: Metadata = { title: rubrik.join(' ') };

export default function Saknad() {
  return (
    <Beskedsida rubrik={rubrik} ingress={ingress}>
      <Lankknapp href={studioadress('/')} slag="primar" storlek="stor" rund>
        {tillStudion}
      </Lankknapp>
    </Beskedsida>
  );
}
