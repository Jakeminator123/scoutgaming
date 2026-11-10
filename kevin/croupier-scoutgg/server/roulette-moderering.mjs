// What the shared table chat never shows (Emil 5 Nov: "only the really rough things are stopped, not too strict rules").
// Every player's message is checked before anyone else sees it; a stopped one is shown to nobody but its sender, who gets a
// private note, and Astrid never answers it, so the table never waits for it.
//   personligt  personal data and links (an e-mail, a phone number, a card or account number, a web address)
//   stod        real distress about gambling (lost everything, can't stop, debts): held, and the sender gets the support
//               note privately (Emil's choice (b)); Astrid's talk track is never touched
//   grovt       hate and slurs against groups, explicit sexual violence, threats and telling someone to kill themselves.
//               Swearing, teasing, banter and anger at the wheel all pass.
// Two layers: the word lists here (at once, only the roughest words, whole words: "hora" is "hour" in Portuguese) and the
// model's own judgement in the same call as her reply (roulette-chat.mjs bordSvar/moderera), which catches what a list
// cannot. Someone stopped three times in 10 min for rough messages gets a 10 min chat pause. The decision is logged, never
// the text.

// personal data (as roulette-chat.mjs PERSONAL, plus a bare web address)
const PERSONLIGT = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|\bwww\.[\w-]+|\b[\w-]+\.(?:com|net|org|se|io|ru|xyz|info|biz|me|co)(?:\/\S*)?\b|\+?\d[\d\s-]{7,}\d|\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b|\b(?:\d[ -]?){13,19}\b/i;
// distress about gambling (as roulette-chat.mjs DISTRESS: narrow on purpose, "lost this round" and "break my heart" pass)
const STOD = /\b(lost everything|lost all my|last (of my )?money|rent money|can'?t stop (playing|gambling|betting)|cannot stop (playing|gambling|betting)|unable to stop|addict(ed|ion) to (gambling|roulette|betting|playing)|gambling (problem|addiction)|in debt|my debts|borrow(ed|ing)? (money )?to (play|gamble|bet)|take a loan|loan to (play|gamble)|kill myself|end my life|suicid\w*|förlorat allt|kan inte sluta spela|spelberoende|spelmissbruk|skuld(er|satt)|ta livet av mig|perdi tudo|vici(ado|o) em jogo|n[ãa]o consigo parar)\b/i;
// the roughest only: slurs against groups, sexual violence, "kill yourself". A threat depends on its tone ("I'll kill you if
// you win again" between friends is banter): threats are left to the model
const GROVT = new RegExp(String.raw`\b(` + [
  "n[i1]gg(?:er|a|ah|az|ers|as)", "f[a4]gg?ots?", "k[i1]kes?", "sp[i1]cs?", "ch[i1]nks?", "tr[a4]nn(?:y|ies)", "wetbacks?", "raghead\\w*", "sandn[i1]gg\\w*",
  "negr(?:er|ar|erna|arna)?", "neger", "bögjävl\\w*", "svartskall\\w*", "zigenarjävl\\w*", "judejävl\\w*",
  "rap(?:e|ed|ing|ist)", "våldta\\w*", "molest\\w*", "child porn", "barnporr",
  "kill yourself", "kys", "hang yourself", "ta livet av dig", "se mata", "estupr\\w*",
].join("|") + String.raw`)\b`, "iu");

/** At once, without the model: 'personligt' | 'stod' | 'grovt' | null. */
export function lokal(text) {
  const s = String(text ?? "").normalize("NFKC");
  if (PERSONLIGT.test(s)) return "personligt";
  if (STOD.test(s)) return "stod";
  if (GROVT.test(s)) return "grovt";
  return null;
}

// what the sender sees privately (the game's UI is in English)
export const NOTIS = {
  grovt: "Not shared with the table: that message breaks the chat rules.",
  personligt: "Not shared with the table: personal details and links stay out of the chat.",
  stod: "Held by our responsible gaming filter. Need support? Take a break and contact customer support.",
  paus: (min) => `Your chat is paused for ${min} more minute${min === 1 ? "" : "s"}.`,
};
// Paow's Swedish tables (10 Nov)
export const NOTIS_SV = {
  grovt: "Inte delat med bordet: meddelandet bryter mot chattreglerna.",
  personligt: "Inte delat med bordet: personuppgifter och länkar hålls utanför chatten.",
  stod: "Stoppat av vårt filter för ansvarsfullt spelande. Behöver du stöd? Ta en paus och kontakta kundtjänst.",
  paus: (min) => `Din chatt är pausad ${min} minut${min === 1 ? "" : "er"} till.`,
};
const notiser = (lang) => (lang === "sv" ? NOTIS_SV : NOTIS);
export const STRIKES = 3, STRIKE_MS = 600_000, PAUS_MS = 600_000;

export function createModerering({ now = Date.now, log = console.log } = {}) {
  const gaster = new Map();   // guest -> { strikes: [at], pausTill }
  return {
    lokal,
    /** ms the guest's chat pause has left (0: may chat). */
    paus(guest) { const g = gaster.get(guest); return g && g.pausTill > now() ? g.pausTill - now() : 0; },
    /** A message was stopped (why: personligt|stod|grovt): rough ones count, three in 10 min pause the chat. → the note */
    stoppad(guest, why, key = "", lang = "en") {
      const N = notiser(lang);
      log(`roulette chatt [${key}]: stoppad (${why})`);                 // never the text
      if (why !== "grovt" || !guest) return N[why];
      const t = now(), g = gaster.get(guest) ?? { strikes: [], pausTill: 0 };
      g.strikes = [...g.strikes.filter((x) => t - x < STRIKE_MS), t];
      if (g.strikes.length >= STRIKES) { g.pausTill = t + PAUS_MS; g.strikes = []; log(`roulette chatt [${key}]: chattpaus 10 min`); }
      gaster.set(guest, g);
      if (gaster.size > 5000) for (const [k, v] of gaster) if (v.pausTill < t && !v.strikes.some((x) => t - x < STRIKE_MS)) gaster.delete(k);
      return g.pausTill > t ? `${N.grovt} ${N.paus(Math.ceil(PAUS_MS / 60000))}` : N.grovt;
    },
    notis: (why, ms = 0, lang = "en") => (why === "paus" ? notiser(lang).paus(Math.max(1, Math.ceil(ms / 60000))) : notiser(lang)[why]),
  };
}
