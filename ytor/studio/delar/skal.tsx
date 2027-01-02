import type { AktorFor } from '@scout/grund-konton';
import { Sidbyte } from '@scout/visning-uppslag';
import type { ReactNode } from 'react';
import { type Menylage, menyFor } from './meny.ts';
import { Studiohuvud } from './studiohuvud.tsx';

type Val = {
  aktor: AktorFor<'scout'>;
  /** Stegets nummer, eller 'scener' och 'dealrar' på bibliotekets sidor. Utan det är det studions första sida: inget är markerat i menyn. */
  aktuellt?: Menylage;
  children: ReactNode;
};

/** Ramen för varje sida i studion. Innehållet glider när sidan byts, medan huvudet och rummet bakom står kvar. Stegen ställer sidan själv, se stegen.tsx. */
export function Skal({ aktor, aktuellt, children }: Val) {
  return (
    <>
      <Studiohuvud aktor={aktor} rader={menyFor(aktuellt).rader} />
      <Sidbyte>
        <div className="flex flex-1 flex-col">{children}</div>
      </Sidbyte>
    </>
  );
}
