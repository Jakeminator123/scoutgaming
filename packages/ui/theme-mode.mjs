// Ett lägesval för Admin, Studios Next-sidor (/partner, inloggningen), lobbyn och webben: klassen
// dark, light eller skapa på <html>, sparad i localStorage 'sg-theme' (samma domän, samma val). Mörkt
// är standard; skapa är ett tillvalstema (videostudions mörkgröna yta med mässing) och sätts bara när
// det valet är sparat. Operativsystemets läge används inte. Värdena för varje läge står i tokens.css
// bredvid.
// Klasserna på <html> per läge. Skapa är ett mörkt tema och bär också dark, så att mörka lägets
// dark:-varianter (Tailwind) gäller där också.
const modeClasses = Object.freeze({ dark: ['dark'], light: ['light'], skapa: ['dark', 'skapa'] });
export const themeModeStorageKey = 'sg-theme';
export const themeModes = Object.freeze(Object.keys(modeClasses));
export const defaultThemeMode = 'dark';

// Körs före första målningen: som vanligt <script> i <head> i Studios och webbens Next-layout
// (app/layout.tsx; inte next/script, vars inline-innehåll körs först när Next startar) och som
// theme-mode.js i Admin och lobbyn (client/build.mjs), vars CSP inte tillåter inline-skript.
// Engångsflytt av Partnerportalens tidigare val (localStorage 'sg-partner-theme'): saknas
// sg-theme och var det gamla valet light, sparas light under sg-theme; den gamla nyckeln tas bort.
// Läget bestäms före skrivningarna, så en nekad skrivning ändrar det inte. Ett otillgängligt
// localStorage ger standardläget.
export const themeModeBootstrap = `(function(){var k=${JSON.stringify(modeClasses)},m='dark';try{var s=localStorage,v=s.getItem('sg-theme'),o=s.getItem('sg-partner-theme');if(v===null&&o==='light')v='light';if(k.hasOwnProperty(v))m=v;if(o!==null){if(m==='light')s.setItem('sg-theme',m);s.removeItem('sg-partner-theme');}}catch(e){}var c=document.documentElement.classList;c.remove.apply(c,${JSON.stringify(themeModes)});c.add.apply(c,k[m]);})();`;

export function normalizeThemeMode(value) {
  return themeModes.includes(value) ? value : defaultThemeMode;
}

export function readThemeMode(doc = globalThis.document) {
  const classes = doc?.documentElement?.classList;
  return classes?.contains('skapa') ? 'skapa' : classes?.contains('light') ? 'light' : defaultThemeMode;
}

// Byter läge på sidan direkt och sparar valet. Ett nekat localStorage hindrar inte bytet.
export function applyThemeMode(value, { document: doc = globalThis.document, storage } = {}) {
  const mode = normalizeThemeMode(value);
  const classes = doc?.documentElement?.classList;
  if (classes) { classes.remove(...themeModes); classes.add(...modeClasses[mode]); }
  try { (storage ?? globalThis.localStorage)?.setItem(themeModeStorageKey, mode); }
  catch { /* Valet gäller ändå på den öppna sidan. */ }
  return mode;
}
