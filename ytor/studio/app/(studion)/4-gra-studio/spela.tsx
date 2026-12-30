import { Lankknapp } from '@scout/visning-utseende';
import { graStudio as ord } from '../../../texter/gra-studio.ts';

/** Platsen för att spela en hel hand. Knappen är avstängd tills korten och dealern rör sig (PR 6b). */
export const Spela = () => (
  <Lankknapp kommer storlek="stor">
    {ord.spela}
  </Lankknapp>
);
