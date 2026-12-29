import type { ComponentPropsWithRef, SyntheticEvent } from 'react';

type Tryck = ComponentPropsWithRef<'button'>['onClick'];

/**
 * Medan en knapp laddar stoppas trycket här, också det som annars skickar formuläret.
 * Attributet disabled duger inte: då tappar knappen fokus, och den som använder tangentbord hamnar utanför formuläret.
 */
export function medanLaddar(laddar: boolean, onClick: Tryck) {
  if (!laddar) return { onClick };
  return {
    'aria-busy': true,
    'aria-disabled': true,
    onClick: (handelse: Pick<SyntheticEvent, 'preventDefault' | 'stopPropagation'>) => {
      handelse.preventDefault();
      handelse.stopPropagation();
    },
  } as const;
}

const FOLJER_MED = /^(?:aria-|data-|(?:id|title|lang|dir)$)/;

/**
 * Det av länkens egenskaper som också gäller när sidan inte finns än. Adressen och trycket följer inte med.
 * Ett eget aria-label får ordet Kommer på slutet, eftersom det ersätter det som står i knappen.
 */
export function utanLank(lank: ComponentPropsWithRef<'a'>, kommer: string): Record<string, unknown> {
  const kvar: Record<string, unknown> = Object.fromEntries(Object.entries(lank).filter(([namn]) => FOLJER_MED.test(namn)));
  if (lank['aria-label']) kvar['aria-label'] = `${lank['aria-label']}, ${kommer}`;
  return kvar;
}
