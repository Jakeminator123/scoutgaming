import type { Tx } from '@scout/grund-databas';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { lasFilmdealrarnasKlipp } from '@scout/innehall-filmklipp/lagring';
import { PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler } from '../../../filer.ts';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { byggUtbud } from '../../../utbud.ts';
import { kartunderlag } from '../3-rorelser/underlag.ts';
import { GraStudio } from './gra-studio.tsx';
import { handrader } from './handrader.ts';
import { kortrutor } from './kortval.ts';
import { detSomSaknas } from './saknas.ts';

const text = studio.steg['4-gra-studio'];

export const metadata: Metadata = { title: text.namn };

const dealrarna = async (tx: Tx) => ({ filmdealrar: await lasFilmdealrar(tx), klipp: await lasFilmdealrarnasKlipp(tx) });

export default skyddadSida('/4-gra-studio', ({ aktor, data: { filmdealrar, klipp } }) => {
  const { bord, rum, docka, film } = lasFiler();
  // Bara rutorna som visas, och namnen på det som saknas. Resten av listan stannar på servern.
  const { rutor } = kartunderlag();
  return (
    <Skal aktor={aktor} aktuellt={4}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
        <GraStudio
          utbud={byggUtbud(rum, filmdealrar)}
          bordsfil={bord}
          dockfiler={docka}
          filmer={film === null ? null : { filer: film, klipp }}
          rutor={kortrutor(rutor)}
          saknas={detSomSaknas(rutor)}
          rader={handrader(rutor)}
          hander={PROVHANDER}
        />
        <p className="text-base text-svag">{text.byggs}</p>
        <Stegnav id="4-gra-studio" />
      </Sida>
    </Skal>
  );
}, dealrarna);
