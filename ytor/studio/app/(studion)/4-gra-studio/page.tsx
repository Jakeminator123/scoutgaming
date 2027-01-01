import type { Tx } from '@scout/grund-databas';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { lasFilmdealrarnasKlipp } from '@scout/innehall-filmklipp/lagring';
import { PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler } from '../../../filer.ts';
import type { Dealerkarta } from '../../../klippvalsrutter.ts';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { byggUtbud } from '../../../utbud.ts';
import { kartanFor, kartunderlag, lasDealerkarta, lasKartdealrar, type Serverkarta } from '../3-rorelser/underlag.ts';
import { GraStudio } from './gra-studio.tsx';
import { handrader } from './handrader.ts';
import { kortrutor } from './kortval.ts';
import { detSomSaknas } from './saknas.ts';

const text = studio.steg['4-gra-studio'];

export const metadata: Metadata = { title: text.namn };

/** Valen läses för varje dealer, för dealern väljs i webbläsaren och sidan hämtas inte om då. */
async function dealrarna(tx: Tx) {
  const kartor: Dealerkarta[] = [];
  let dockans: Serverkarta | null = null;
  for (const dealer of await lasKartdealrar(tx)) {
    const karta = await lasDealerkarta(tx, dealer);
    if (dealer.slag === 'docka') dockans = karta;
    // Resten av svaret är underlag som stannar på servern.
    kartor.push({ dealer, rader: karta.rader });
  }
  return { filmdealrar: await lasFilmdealrar(tx), klipp: await lasFilmdealrarnasKlipp(tx), kartor, dockans };
}

export default skyddadSida('/4-gra-studio', ({ aktor, data: { filmdealrar, klipp, kartor, dockans } }) => {
  const { bord, rum, docka, film } = lasFiler();
  // Bara rutorna som visas, och namnen på det som saknas. Resten av listan stannar på servern. Rutorna är kartans i steg 3, med
  // dockans sparade val, så att samma kort har samma läge i båda stegen. Handen väljer ur listan och går utan det bortvalda.
  const { rutor } = kartanFor(dockans);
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
          rader={handrader(kartunderlag().rutor)}
          kartor={kartor}
          hander={PROVHANDER}
        />
        <p className="text-base text-svag">{text.byggs}</p>
        <Stegnav id="4-gra-studio" />
      </Sida>
    </Skal>
  );
}, dealrarna);
