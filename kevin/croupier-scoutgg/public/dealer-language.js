// Emil 10 Nov: the game speaks Swedish and English (Paow both, Astrid English); the other languages are in the tag
// arkiv/blackjack-alla-dealers-2026-11-10.
export const DEALER_LANGUAGES = Object.freeze({sv:'🇸🇪 Svenska',en:'🇬🇧 English'});
export const dealerLanguage = value => Object.hasOwn(DEALER_LANGUAGES,value) ? value : 'en';

export function speechBank(manifest,language='en') {
  return dealerLanguage(language)==='en' ? manifest.repliker : manifest.repliker_sprak?.[language] ?? manifest.repliker;
}

// Serhiy (Axelio fdec6f40): "Dealer busts! Everyone still in the hand gets paid" sounds unnatural. Its clips stay in
// every bank; the game just never picks them.
export const RETIRED_LINES = Object.freeze(new Set(['dealerbust_1']));

// The line the game plays for an event: the reviewed sidebet_2, else the event's first variant that is not retired.
export function activeLine(repliker,event) {
  return (event==='sidebet'?repliker.find(c=>c.id==='sidebet_2'):null)??repliker.find(c=>c.event===event&&!RETIRED_LINES.has(c.id));
}

// Keep the reviewed canonical variant, including sidebet_2, in every language.
export function speechForEvent(manifest,event,language='en') {
  const canonical=activeLine(manifest.repliker,event);
  return canonical && (speechBank(manifest,language).find(c=>c.id===canonical.id) ?? canonical);
}

export function availableLanguages(manifest) {
  // Swedish is always offered (Paow has her own takes in it); a dealer without it falls back to English
  return Object.keys(DEALER_LANGUAGES).filter(language=>language==='en'||language==='sv'||manifest.repliker.length>0&&manifest.repliker.every(c=>manifest.repliker_sprak?.[language]?.some(t=>t.id===c.id&&t.url&&t.dur>0)));
}
