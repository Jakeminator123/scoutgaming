// Vad en dealer ska kunna göra i blackjack. Listan mäter dockan och filmen lika.

/** Skedet i rundan. Det läses alltid ur handlingen och sparas aldrig för sig. */
export type Stadium = 'vila' | 'insatser' | 'redo' | 'giv' | 'tillbaka' | 'delning' | 'spelarens-tur'
  | 'dealerns-tur' | 'forsakring' | 'avslut';

export type Handling = 'vila' | 'svep' | 'till-skon' | 'fran-skon' | 'vanta-vid-skon' | 'dra-kort' | 'ge-kort' | 'titta'
  | 'hand-hem' | 'ratta-kort' | 'dela' | 'peka' | 'vand-kort' | 'erbjud-forsakring' | 'forsakring' | 'marker' | 'samla-in';

export type Krav = 'aldrig' | 'far' | 'maste';

/**
 * Målet är platsen 1 till 7, handen 1 till 4, kortets nummer i handen och riktningen sett från dealern: `ut` till
 * spelaren, `in` till dealern. Utan plats gäller klippet dealern, eller hela bordet. En hand kräver alltid en plats.
 * `kravs`: utan klippet går en runda inte att spela.
 */
export type Handlingsrad = {
  readonly stadium: Stadium; readonly plats: Krav; readonly hand: Krav; readonly kort: Krav; readonly riktning: Krav;
  readonly kravs: boolean;
};

const UTAN_MAL = { plats: 'aldrig', hand: 'aldrig', kort: 'aldrig', riktning: 'aldrig' } as const;

export const HANDLINGAR: Readonly<Record<Handling, Handlingsrad>> = Object.freeze({
  vila: { ...UTAN_MAL, stadium: 'vila', kravs: true },
  svep: { ...UTAN_MAL, stadium: 'insatser', kravs: false },
  // Dealern vilar medan en spelare väljer, och går till skon för varje kort som spelaren tar.
  'till-skon': { ...UTAN_MAL, stadium: 'redo', kravs: true },
  // Krävs inte: grundrundorna går att spela utan filmerna, för handen kommer hem från skon i slutet av andra filmer.
  'fran-skon': { ...UTAN_MAL, stadium: 'redo', kravs: false },
  'vanta-vid-skon': { ...UTAN_MAL, stadium: 'redo', kravs: false },
  // Kortet ur skon till handbytet. Givarna till spelarna börjar där, så rundans första kort kräver draget. Ett överlapp drar nästa kort själv.
  'dra-kort': { ...UTAN_MAL, stadium: 'giv', kravs: true },
  'ge-kort': { ...UTAN_MAL, stadium: 'giv', plats: 'far', hand: 'far', kort: 'maste', kravs: true },
  titta: { ...UTAN_MAL, stadium: 'giv', kravs: false },
  // Målet är kortet som handen kommer ifrån. Stadiet TILLBAKA står kvar tills ägaren har svarat på fråga 7 i målbilden.
  'hand-hem': { ...UTAN_MAL, stadium: 'tillbaka', plats: 'far', hand: 'far', kort: 'maste', kravs: false },
  'ratta-kort': { ...UTAN_MAL, stadium: 'tillbaka', plats: 'far', hand: 'far', kort: 'maste', kravs: false },
  // Handen är den nya, alltså 2 till 4.
  dela: { ...UTAN_MAL, stadium: 'delning', plats: 'maste', hand: 'maste', kravs: false },
  peka: { ...UTAN_MAL, stadium: 'spelarens-tur', plats: 'maste', hand: 'far', kravs: false },
  'vand-kort': { ...UTAN_MAL, stadium: 'dealerns-tur', kravs: true },
  'erbjud-forsakring': { ...UTAN_MAL, stadium: 'forsakring', kravs: false },
  forsakring: { ...UTAN_MAL, stadium: 'forsakring', plats: 'maste', riktning: 'maste', kravs: false },
  marker: { ...UTAN_MAL, stadium: 'avslut', plats: 'maste', riktning: 'maste', kravs: false },
  'samla-in': { ...UTAN_MAL, stadium: 'avslut', plats: 'far', kravs: true },
} satisfies Record<Handling, Handlingsrad>);
