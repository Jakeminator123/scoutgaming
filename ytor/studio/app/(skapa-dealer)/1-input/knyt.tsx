'use client';

import type { Dealerslag } from '@scout/innehall-dockor/format';
import { Dialog, Knapp, Rullista } from '@scout/visning-utseende';
import { useState } from 'react';
import { Felmening } from '../../../delar/felmening.tsx';
import { personer } from '../../../texter/personer.ts';
import { type Knytfel, skapaKnytning } from './dealerforsok.ts';

const ord = personer.knyt;

export type Dealerutanperson = { readonly id: string; readonly namn: string; readonly slag: Dealerslag };

/** Knappen Knyt en dealer, och rutan med dealrarna som inte har någon person. För den som svarade Nej fel. */
export function Knyt({ person, dealrar, beskrivs, levande, onOppna, onKnuten }: {
  person: string;
  dealrar: readonly Dealerutanperson[];
  beskrivs: string;
  levande: boolean;
  onOppna(): void;
  onKnuten(): void;
}) {
  const [oppen, setOppen] = useState(false);
  const [vald, setVald] = useState<string | null>(null);
  const [laddar, setLaddar] = useState(false);
  const [fel, setFel] = useState<Knytfel | 'forst' | null>(null);
  const [knyt] = useState(() => skapaKnytning(person));

  const spara = async () => {
    if (vald === null) return setFel('forst');
    setFel(null);
    setLaddar(true);
    const utfall = await knyt(vald);
    if (utfall.lage === 'pagar') return;
    setLaddar(false);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    setOppen(false);
    onKnuten();
  };

  return (
    <>
      <Knapp
        disabled={!levande}
        aria-describedby={beskrivs}
        onClick={() => {
          setVald(null);
          setFel(null);
          setOppen(true);
          onOppna();
        }}
      >
        {ord.knapp}
      </Knapp>
      <Dialog
        oppen={oppen}
        onStang={() => setOppen(false)}
        arbetar={laddar}
        rubrik={ord.rubrik}
        rad={dealrar.length === 0 ? ord.tomt : ord.rad}
        knappar={
          dealrar.length === 0 ? null : (
            <Knapp slag="primar" laddar={laddar} onClick={() => void spara()}>
              {ord.knyt}
            </Knapp>
          )
        }
      >
        {dealrar.length === 0 ? null : (
          <Rullista
            etikett={ord.dealer}
            tomt={ord.valj}
            val={dealrar.map(({ id, namn, slag }) => ({ varde: id, namn, rad: ord.slag[slag] }))}
            valt={vald}
            onByt={(nytt) => {
              setVald(nytt);
              setFel(null);
            }}
            fel={fel === 'forst' ? ord.forst : undefined}
          />
        )}
        {fel === null || fel === 'forst' ? null : <Felmening>{ord.fel[fel]}</Felmening>}
      </Dialog>
    </>
  );
}
