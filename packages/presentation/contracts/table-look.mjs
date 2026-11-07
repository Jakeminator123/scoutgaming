// Spelkonsolens utseende (Jakob 7 november 2026): bolaget väljer bottenpanelens tema och markernas utseende för sina
// spelbord. Båda är rena visuella val i spelvyn: de ändrar aldrig regler, insatsgränser, valörer eller bordets film.
// Bolagets val ligger i brandingen (`console`, `chips`; packages/operators/contracts/branding.mjs) med samma arv som
// bordsfärgen: bolagets förval, sedan spelbordets egen override. Spelet (services/game/public/table-look-client.mjs)
// läser det upplösta valet; ett okänt eller saknat värde ger förvalet.

/** Bottenpanelens teman. `swatch` är [yta, accent] för Admins förhandsvisning; spelets färger står i table-console.css. */
export const CONSOLE_THEMES = Object.freeze([
  Object.freeze({ id: 'scout', label: 'Scout', about: 'Bläck och lime', swatch: Object.freeze(['#0d0f12', '#d6ff3a']) }),
  Object.freeze({ id: 'noir', label: 'Noir', about: 'Svart och guld', swatch: Object.freeze(['#0b0a09', '#d9b25f']) }),
  Object.freeze({ id: 'smaragd', label: 'Smaragd', about: 'Djupgrön filt och mässing', swatch: Object.freeze(['#06261c', '#e0b866']) }),
  Object.freeze({ id: 'bordeaux', label: 'Bordeaux', about: 'Vinröd sammet och champagne', swatch: Object.freeze(['#2a0a12', '#f0d3a0']) }),
  Object.freeze({ id: 'midnatt', label: 'Midnatt', about: 'Marinblått och silver', swatch: Object.freeze(['#0a1226', '#9fd4ff']) }),
]);

/** Markernas utseenden. Valörernas färger är desamma i alla; utseendet byter yta, kant och tryck. */
export const CHIP_SKINS = Object.freeze([
  Object.freeze({ id: 'klassisk', label: 'Klassisk', about: 'Kantfläckar och vit inläggning' }),
  Object.freeze({ id: 'kasino', label: 'Kasino', about: 'Lermarker med kantinlägg och prickad ring' }),
  Object.freeze({ id: 'lyx', label: 'Lyx', about: 'Mörk yta med guldkant och färgband' }),
  Object.freeze({ id: 'modern', label: 'Modern', about: 'Platt färg med bred vit ring' }),
  Object.freeze({ id: 'neon', label: 'Neon', about: 'Mörk yta med lysande kant' }),
]);

export const DEFAULT_CONSOLE_THEME = 'scout';
export const DEFAULT_CHIP_SKIN = 'klassisk';
export const CONSOLE_THEME_IDS = Object.freeze(CONSOLE_THEMES.map(row => row.id));
export const CHIP_SKIN_IDS = Object.freeze(CHIP_SKINS.map(row => row.id));
/** Brandingens nycklar för valen, i bolagets förval och i ett spelbords override. */
export const TABLE_LOOK_BRANDING_FIELDS = Object.freeze(['console', 'chips']);

export const isConsoleTheme = value => typeof value === 'string' && CONSOLE_THEME_IDS.includes(value);
export const isChipSkin = value => typeof value === 'string' && CHIP_SKIN_IDS.includes(value);
/** True for a branding value the field accepts (an id from its list). */
export function isTableLookValue(field, value) {
  if (field === 'console') return isConsoleTheme(value);
  if (field === 'chips') return isChipSkin(value);
  return false;
}

/** The look a table shows: the resolved branding's own choice, else the default. Never throws. */
export function resolveTableLook(branding) {
  return Object.freeze({
    console: isConsoleTheme(branding?.console) ? branding.console : DEFAULT_CONSOLE_THEME,
    chips: isChipSkin(branding?.chips) ? branding.chips : DEFAULT_CHIP_SKIN,
  });
}
