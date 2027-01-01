import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler } from '../../../filer.ts';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { byggUtbud } from '../../../utbud.ts';
import { GraStudio } from './gra-studio.tsx';

const text = studio.steg['4-gra-studio'];

export const metadata: Metadata = { title: text.namn };

export default skyddadSida('/4-gra-studio', ({ aktor, data: filmdealrar }) => {
  const { bord, rum } = lasFiler();
  return (
    <Skal aktor={aktor} aktuellt={4}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
        <GraStudio utbud={byggUtbud(rum, filmdealrar)} bordsfil={bord} />
        <p className="text-base text-svag">{text.byggs}</p>
        <Stegnav id="4-gra-studio" />
      </Sida>
    </Skal>
  );
}, lasFilmdealrar);
