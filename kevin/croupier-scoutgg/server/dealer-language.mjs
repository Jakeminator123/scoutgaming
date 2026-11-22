import { RESPONSES } from './dealer-policy.mjs';

export const DEALER_LANGUAGES = Object.freeze({
  sv: { code: 'sv', name: 'Swedish', label: 'SV' },
  en: { code: 'en', name: 'English', label: 'EN' },
});

const TEXT = Object.freeze({
  en: RESPONSES,
  sv: {
    greeting: 'Hej och välkommen. Jag kan förklara reglerna och kontrollerna i den här demon.',
    social: 'Tack för att du pratar med mig. Jag kan förklara spelets regler eller kontrollerna här.',
    rules: 'Blackjack betalar tre till två. Dealern stannar på alla sjuttor. Fullständiga regler och utbetalningar för sidoinsatser finns under Demoinformation.',
    outcome: 'Spelservern bestämmer korten och utbetalningarna. Jag kan inte förutsäga eller ändra resultatet.',
    support: 'Du kan ta en paus i 24 timmar med knappen Ta en paus. Länkar till stöd finns under Demoinformation.',
    privacy: 'Dela inga personliga eller finansiella uppgifter. Bordschatten syns för andra besökare.',
    fallback: 'Jag kan förklara demons regler och kontroller. Jag kan inte ge råd om insatser eller uppmuntra dig att spela.',
  },
});

export function normalizeDealerLanguage(value) {
  return Object.hasOwn(DEALER_LANGUAGES, value) ? value : 'en';
}

export function responseId(text) {
  return Object.keys(RESPONSES).find((id) => RESPONSES[id] === text) ?? null;
}

export function localizeResponse(text, language = 'en') {
  const id = responseId(text);
  return id ? TEXT[normalizeDealerLanguage(language)][id] : TEXT[normalizeDealerLanguage(language)].fallback;
}

export function localizedClip(manifest, clip, language = 'en') {
  const code = normalizeDealerLanguage(language);
  if (!clip || code === 'en') return clip;
  return manifest.repliker_sprak?.[code]?.find((line) => line.id === clip.id) ?? clip;
}
