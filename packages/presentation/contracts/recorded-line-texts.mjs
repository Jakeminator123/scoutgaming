// The dealer's recorded lines and their exact text per language: the one source for the cloud job that bakes them
// (job kind repliker: services/studio-worker/kinds/repliker.mjs and Admin's intake, apps/admin/lib/dealers/repliker-intake.mjs).
// Swedish is word for word Dealer Factory's SWEDISH_LINES (services/studio-worker/dealer-factory/dealer_factory/speech.py),
// which the local speech runner still reads; services/studio-worker/test/repliker.test.mjs fails when the two differ.
// English is speech-lines.mjs, which Dealer Factory reads directly (speech_series.line_texts). Pure data, no I/O.
import { NATIVE_ROOM_SPEECH_SLOTS } from './native-room-game-budget.mjs';
import { SPEECH_LINES } from './speech-lines.mjs';
import { BUDGET_LINE_ID, BUDGET_LINE_TEXTS } from './budget-line.mjs';

const SWEDISH = Object.freeze({
  greeting: 'Välkommen till Privé Blackjack. Slå dig ner, jag är din dealer i kväll.',
  placebets: 'Lägg era insatser, tack.',
  goodluck: 'Insatserna är stängda. Lycka till vid mitt bord!',
  insurance: 'Försäkringen är öppen. Vill du försäkra din hand?',
  peek: 'Låt mig ta en titt på min hand.',
  blackjack: 'Blackjack! Vackert spelat. Grattis!',
  bust: 'Över tjugoett. Tyvärr, den handen är över.',
  dealerbust: 'Dealern är över tjugoett! Grattis, bordet vinner.',
  win: 'Bra spelat! Njut av din vinst.',
  lose: 'Dealern vinner den här gången. Bättre lycka nästa runda.',
  push: 'Det är lika. Din insats betalas tillbaka.',
  dealerblackjack: 'Dealern har blackjack. Den här rundan går till huset.',
  sidebet: 'Ditt sidospel ger vinst! Snyggt gjort.',
  chatter1: 'Korten har varit snälla i kväll.',
  chatter2: 'Ta god tid på dig. Det är ingen brådska vid mitt bord.',
  farewell: 'Tack för att du spelade med mig. Välkommen tillbaka snart.',
  double: 'Du dubblar. Ett kort, nu gör vi det bästa av det.',
});

/** Every line's text per language (all speech slots: Dealer Factory's catalogue, and the shared table's line for a spent
 * speech budget, budget-line.mjs, which Dealer Factory does not make). */
export const RECORDED_LINE_TEXTS = Object.freeze({ sv: Object.freeze({ ...SWEDISH, [BUDGET_LINE_ID]: BUDGET_LINE_TEXTS.sv }),
  en: Object.freeze({ ...SPEECH_LINES, [BUDGET_LINE_ID]: BUDGET_LINE_TEXTS.en }) });
export const RECORDED_LINE_LANGUAGES = Object.freeze(Object.keys(RECORDED_LINE_TEXTS));
/** The ten lines a shared table needs (NATIVE_ROOM_SPEECH_SLOTS): what one repliker job bakes. */
export const RECORDED_LINE_IDS = NATIVE_ROOM_SPEECH_SLOTS;

/** [{id, text}] for the ten lines in one language, or null for a language without texts. */
export function recordedLines(language) {
  const texts = Object.hasOwn(RECORDED_LINE_TEXTS, language) ? RECORDED_LINE_TEXTS[language] : null;
  return texts ? RECORDED_LINE_IDS.map(id => Object.freeze({ id, text: texts[id] })) : null;
}
