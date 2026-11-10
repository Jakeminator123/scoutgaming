import {RESPONSES} from './dealer-policy.mjs';
import {dealerLanguage} from '../public/dealer-language.js';

// Fixed translations of the existing response IDs. The model still selects
// only the canonical English response; it never authors text passed to TTS.
export const LOCALIZED_RESPONSES=Object.freeze({
  en:RESPONSES,
  // Swedish was missing: a Swedish table's reviewed fallback threw instead of answering (15 Oct).
  sv:Object.freeze({
    greeting:'Hej och välkommen. Jag kan förklara reglerna och kontrollerna i demon.',
    social:'Tack för att du pratar med mig. Jag kan förklara demons regler eller kontrollerna här.',
    rules:'Blackjack betalar tre till två. Dealern stannar på alla sjuttor. Fullständiga regler och utbetalningar för sidoinsatser finns under Demo information.',
    outcome:'Spelservern bestämmer korten och utbetalningarna. Jag kan inte förutsäga eller ändra ett resultat.',
    support:'Du kan ta en paus i 24 timmar i demon med Take a break. Länkar till stöd finns under Demo information.',
    privacy:'Dela inga personliga eller finansiella uppgifter. Bordschatten delas med andra besökare.',
    fallback:'Jag kan förklara demons regler och kontroller. Jag kan inte ge råd om insatser eller uppmuntra dig att spela.',
  }),
});

export function localizeResponse(canonical,language='en') {
  const id=Object.keys(RESPONSES).find(key=>RESPONSES[key]===canonical);
  if(!id)throw new Error('Speech must use a reviewed response');
  return LOCALIZED_RESPONSES[dealerLanguage(language)][id];
}

const VALID_NAME=/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '.-]{0,17}$/u;
// Kevin 23 Oct: the greeting welcomes the player by the nickname they chose; an automatic guest name ("Guest 465",
// shared-table.js guestName) is never said, the greeting then has no name.
const AUTO_GUEST=/^guest\s*\d*$/i;
export function personalizedGreeting(name,language='en') {
  const clean=String(name??'').normalize('NFC').trim().replace(/\s+/g,' ');
  if(!VALID_NAME.test(clean))throw new Error('Greeting name is invalid');
  const said=AUTO_GUEST.test(clean)?null:clean;
  switch(dealerLanguage(language)) {
    case 'sv': return said?`Hej ${said}, välkommen, hur mår du idag?`:'Hej, välkommen, hur mår du idag?';   // Svenska Spel demo 15 Oct: a Swedish table greeted in English text
    default: return said?`Hi ${said}, welcome, how are you today?`:'Hi there, welcome, how are you today?';
  }
}
