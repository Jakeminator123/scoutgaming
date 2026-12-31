// Prövar en dealer som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
import { type Falt, provaPost, text } from '@scout/innehall-bord/kontroll';
import type { Dealer } from './format.ts';

const DEALER: Falt = {
  namn: ['namnet', text(120)],
  slag: ['slaget', (v) => (v === 'docka' || v === 'film' ? null : 'ska vara docka eller film')],
  person: ['personen', (v) => (v === null ? null : 'går inte att välja än')],
  agare: ['ägaren', (v) => (v === 'scout' ? null : 'ska vara Scout')],
};

export function provaDealer(dealer: Dealer): readonly string[] {
  return provaPost(dealer, 'Dealern', DEALER);
}
