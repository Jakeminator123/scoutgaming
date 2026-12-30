import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ComponentType } from 'react';
import { oppenSida } from '../../../../sida.ts';
import { studio } from '../../../../texter/visning/studio.ts';
import { Docka } from '../docka.tsx';
import { GraStudio } from '../gra-studio.tsx';
import { Input } from '../input.tsx';
import { Karta } from '../karta.tsx';
import { LaggUt } from '../lagg-ut.tsx';
import { Stegmeny } from '../meny.tsx';
import { STEG, type Stegid } from '../steg.ts';

const INNEHALL: Record<Stegid, ComponentType> = {
  '1-input': Input,
  '2-docka': Docka,
  '3-rorelser': Karta,
  '4-gra-studio': GraStudio,
  '5-lagg-ut': LaggUt,
};

type Adress = { params: Promise<{ steg: string }> };

const hitta = (id: string | undefined) => STEG.find((ett) => ett.id === id);

export async function generateMetadata({ params }: Adress): Promise<Metadata> {
  const steg = hitta((await params).steg);
  return steg ? { title: studio.steg[steg.id].namn } : {};
}

export default oppenSida('/visning/studio/[steg]', ({ delar }) => {
  const steg = hitta(delar.steg);
  if (!steg) notFound();
  const Innehall = INNEHALL[steg.id];
  return (
    <>
      <Stegmeny aktuellt={steg.nr} />
      <Sida rubrik={studio.steg[steg.id].namn} ingress={studio.steg[steg.id].ingress} className="gap-8 py-6 sm:py-10">
        <Innehall />
      </Sida>
    </>
  );
});
