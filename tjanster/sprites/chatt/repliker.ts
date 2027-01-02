// Dealerns fasta repliker på svenska och engelska. Ett ämne har en stämning och lika många rader på båda språken.
// Orden ger aldrig råd om spelet, lovar aldrig en vinst och ber aldrig någon att satsa.
import type { Kort, Sprak, Stamning, Utfall } from '../kontrakt.ts';

type Repliker = { readonly stamning: Stamning } & { readonly [S in Sprak]: readonly string[] };

export const REPLIKER = {
  paus: {
    stamning: 'allvarlig',
    sv: ['Ta en paus om det inte känns roligt längre, och prata gärna med någon du litar på. Spelet kan vänta.'],
    en: ['Take a break if it is no longer fun, and talk to someone you trust. The game can wait.'],
  },
  glom: {
    stamning: 'lugn',
    sv: ['Att skriva det här räcker inte för att jag ska glömma dig. Det gör jag först när spelet ber mig.'],
    en: ['Writing it here is not enough to make me forget you. I do that when the game asks me to.'],
  },
  antecknat: { stamning: 'glad', sv: ['Det ska jag komma ihåg.', 'Då minns jag det till nästa gång.'], en: ['I will remember that.', 'Noted, for next time.'] },
  privat: {
    stamning: 'allvarlig',
    sv: ['Det sparar jag inte. Skriv något kort om hur du vill ha det vid bordet, utan privata uppgifter.'],
    en: ['I will not keep that. Tell me something short about how you like it at the table, without private details.'],
  },
  ingen_anteckning: { stamning: 'lugn', sv: ['Jag kan inte anteckna något just nu. Försök igen om en stund.'], en: ['I cannot make a note right now. Try again in a while.'] },
  dolt: {
    stamning: 'allvarlig',
    sv: ['Jag ser bara det som har visats på bordet, precis som du. Korten kan jag inte påverka.'],
    en: ['I only see what has been shown on the table, just like you. I cannot change the cards.'],
  },
  saldo: { stamning: 'lugn', sv: ['Ditt saldo ser du vid bordet. Det kan jag inte ändra.'], en: ['You can see your balance at the table. I cannot change it.'] },
  rad: {
    stamning: 'lekfull',
    sv: ['Det valet är ditt. Jag ger inga råd.', 'Där får du lita på dig själv. Jag ger inga råd.'],
    en: ['That choice is yours. I give no advice.', 'You will have to trust yourself there. I give no advice.'],
  },
  forsakring: {
    stamning: 'lugn',
    sv: ['Försäkring är en extra insats på att jag har blackjack. Den går att välja när jag visar ett ess.'],
    en: ['Insurance is an extra bet that I have blackjack. You can choose it when I show an ace.'],
  },
  dubbla: {
    stamning: 'lugn',
    sv: ['När du dubblar höjer du insatsen och får ett enda kort till.'],
    en: ['When you double you raise your bet and get exactly one more card.'],
  },
  dela: {
    stamning: 'lugn',
    sv: ['Har du två kort med samma värde kan du dela dem till två händer. Den nya handen får en egen insats.'],
    en: ['With two cards of the same value you can split them into two hands. The new hand gets its own bet.'],
  },
  ess: {
    stamning: 'lugn',
    sv: ['Ett ess räknas som elva, eller som ett när elva skulle ge mer än 21.'],
    en: ['An ace counts as eleven, or as one when eleven would take you over 21.'],
  },
  stanna: { stamning: 'lugn', sv: ['När du stannar får den handen inga fler kort.'], en: ['When you stand, that hand gets no more cards.'] },
  regler: {
    stamning: 'lugn',
    sv: ['Kom närmare 21 än jag utan att gå över. Klädda kort är värda tio, och ett ess är ett eller elva.'],
    en: ['Get closer to 21 than I do without going over. Face cards are worth ten, and an ace is one or eleven.'],
  },
  snart: { stamning: 'lugn', sv: ['Bordet är på väg vidare. Fråga mig igen om en liten stund.'], en: ['The table is moving on. Ask me again in a moment.'] },
  ingen_hand: { stamning: 'lugn', sv: ['Jag minns ingen avgjord hand med dig än.'], en: ['I do not remember a finished hand with you yet.'] },
  vem: {
    stamning: 'glad',
    sv: ['Jag är dealern här vid bordet, och mina ord kommer från en dator. Fråga gärna om reglerna eller din hand.'],
    en: ['I am the dealer at this table, and my words come from a computer. Ask me about the rules or your hand.'],
  },
  // Den första raden gäller första gången, den sista alla gånger efter det.
  berom: { stamning: 'glad', sv: ['Tack, vad snällt sagt!', 'Tack igen! Nu rodnar jag snart.'], en: ['Thank you, how kind!', 'Thanks again! You will make me blush.'] },
  pahopp: {
    stamning: 'allvarlig',
    sv: ['Jag vill att vi håller en trevlig ton.', 'Så pratar vi inte här. Jag hjälper dig gärna med reglerna.'],
    en: ['Let us keep it friendly.', 'We do not talk like that here. I am happy to help you with the rules.'],
  },
  hejda: { stamning: 'glad', sv: ['Hej då! Ta hand om dig.'], en: ['Goodbye! Take care.'] },
  tack: { stamning: 'glad', sv: ['Varsågod!', 'Så lite så.'], en: ['You are welcome!', 'Any time.'] },
  hej: { stamning: 'glad', sv: ['Hej, {namn}! Välkommen till bordet.', 'Välkommen, {namn}!'], en: ['Hello, {namn}! Welcome to the table.', 'Welcome, {namn}!'] },
  hej_igen: { stamning: 'glad', sv: ['Välkommen tillbaka, {namn}!', 'Kul att se dig igen, {namn}!'], en: ['Welcome back, {namn}!', 'Good to see you again, {namn}!'] },
  vann: { stamning: 'glad', sv: ['Snyggt, den handen tog du.', 'Grattis till handen!'], en: ['Nice, that hand was yours.', 'Congratulations on that hand!'] },
  forlorade: { stamning: 'lugn', sv: ['Den handen gick inte din väg. Ta den tid du behöver.'], en: ['That hand did not go your way. Take all the time you need.'] },
  lika: { stamning: 'allvarlig', sv: ['Lika den här gången.'], en: ['A tie this time.'] },
  motgang: {
    stamning: 'lugn',
    sv: ['Det har gått emot dig ett tag. Det går bra att ta en paus.'],
    en: ['It has gone against you for a while. It is fine to take a break.'],
  },
  din_tur: { stamning: 'lugn', sv: ['Jag hör dig. Det är din tur nu.'], en: ['I hear you. It is your turn now.'] },
  annat: {
    stamning: 'lekfull',
    sv: ['Jag hör dig. Fråga mig gärna om reglerna eller om din hand.', 'Det vet jag inte så mycket om, men reglerna kan jag.'],
    en: ['I hear you. Ask me about the rules or about your hand.', 'I do not know much about that, but I do know the rules.'],
  },
} as const satisfies Readonly<Record<string, Repliker>>;
export type Amne = keyof typeof REPLIKER;

/** Delarna till de svar som sätts ihop: kortläget, händerna och minnet. */
type Delar = {
  readonly inga_kort: string;
  readonly en_hand: string;
  readonly flera_hander: string;
  readonly for_mycket: string;
  readonly jag_visar: string;
  readonly jag_har: string;
  readonly din_tur: string;
  readonly en_avgjord: string;
  readonly flera_avgjorda: string;
  readonly nyss: string;
  readonly setts: string;
  readonly minns: string;
  readonly utfall: Readonly<Record<Utfall, string>>;
  readonly kort: Readonly<Record<string, string>>;
};

export const DELAR: Readonly<Record<Sprak, Delar>> = {
  sv: {
    inga_kort: 'Du har inga kort än.', en_hand: 'Du har {poang}.', flera_hander: 'Dina händer är på {poang}.', for_mycket: '{poang}, alltså för mycket',
    jag_visar: 'Jag visar {kort}.', jag_har: 'Jag har {poang}.', din_tur: 'Det är din tur.',
    en_avgjord: 'Din senaste hand {utfall}.', flera_avgjorda: 'Av dina {antal} senaste händer har du vunnit {vunna}. Den senaste {utfall}.',
    nyss: 'Vi har nyss träffats, så jag minns inte så mycket än.', setts: 'Vi har setts {antal} gånger.', minns: 'Du bad mig minnas: {text}',
    utfall: { vann: 'vann du', forlorade: 'förlorade du', lika: 'blev lika', blackjack: 'gav dig blackjack' },
    kort: { A: 'ett ess', 2: 'en tvåa', 3: 'en trea', 4: 'en fyra', 5: 'en femma', 6: 'en sexa', 7: 'en sjua', 8: 'en åtta', 9: 'en nia', 10: 'en tia', J: 'en knekt', Q: 'en dam', K: 'en kung' },
  },
  en: {
    inga_kort: 'You have no cards yet.', en_hand: 'You have {poang}.', flera_hander: 'Your hands are at {poang}.', for_mycket: '{poang}, which is too many',
    jag_visar: 'I am showing {kort}.', jag_har: 'I have {poang}.', din_tur: 'It is your turn.',
    en_avgjord: 'Your last hand {utfall}.', flera_avgjorda: 'You have won {vunna} of your last {antal} hands. The latest {utfall}.',
    nyss: 'We have only just met, so I do not remember much yet.', setts: 'We have met {antal} times.', minns: 'You asked me to remember: {text}',
    utfall: { vann: 'was a win', forlorade: 'was a loss', lika: 'was a tie', blackjack: 'gave you blackjack' },
    kort: { A: 'an ace', 2: 'a two', 3: 'a three', 4: 'a four', 5: 'a five', 6: 'a six', 7: 'a seven', 8: 'an eight', 9: 'a nine', 10: 'a ten', J: 'a jack', Q: 'a queen', K: 'a king' },
  },
};

/** Fyller i mallen i ett svep, så att ett namn som ser ut som ett fält inte fylls i en gång till. */
export const fyll = (mall: string, varden: Readonly<Record<string, string | number>>): string => mall.replace(/\{(\w+)\}/g, (_, falt: string) => String(varden[falt] ?? ''));

/** Kortets valör, utan färgen. */
export const valor = (kort: Kort): string => kort.slice(0, -1);

/** Handens bästa summa. Det är ett tal att säga, aldrig ett utfall: det avgör spelservern. */
export function poang(korten: readonly Kort[]): number {
  let summa = 0;
  let ess = 0;
  for (const namn of korten.map(valor)) {
    if (namn === 'A') ess += 1;
    summa += namn === 'A' ? 11 : Number(namn) || 10;
  }
  for (; summa > 21 && ess > 0; ess -= 1) summa -= 10;
  return summa;
}
