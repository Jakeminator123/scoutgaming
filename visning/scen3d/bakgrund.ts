// Byter det som syns bakom bordet. Bara fonden och golvet ändras: bordet och ljuset är desamma.
import { Color } from 'three';
import type { SkapaBakgrund } from './typer.ts';

export const skapaBakgrund: SkapaBakgrund = (scen, studio) => ({
  byt(visning) {
    switch (visning.slag) {
      case 'farg':
        studio.visa(false);
        // En färg som fond går förbi tonkurvan och syns exakt som den är skriven. Lägg den aldrig på en yta i scenen.
        scen.background = new Color(visning.farg);
        return;
      case 'studio':
        studio.visa(true);
        return;
      case 'rum':
      case 'platt':
        throw new Error('Bakgrunder med bild går inte att visa än. Välj en färg eller studion.');
      default:
        throw new Error('Bakgrunden är av ett slag som inte går att visa.', { cause: visning satisfies never });
    }
  },
});
