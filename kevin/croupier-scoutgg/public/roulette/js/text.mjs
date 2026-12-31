// Spelets texter per språk (som blackjackens lang). Bordets lang väljer tabellen (?lang= eller bordet), standard "en".
// Lägg till ett språk genom att kopiera en-tabellen; nycklar som saknas faller tillbaka på engelska (sv är komplett, SV2-885).
// Terminologin följer live-roulettespelen: Straight, Split, Street, Corner, Six Line, Trio, First Four, Dozen, Column.
import { BET_BY_ID, pocketColor } from "./regler.mjs";

const en = {
  locale: "en-US",
  // topplistan och plånboken
  last: "LAST", balance: "Balance", totalBet: "Total bet", limits: (min, max, tot) => `${min} – ${max} · max ${tot}`,
  sound: "Sound on/off", settings: "Settings", stats: "Statistics (last 100)", rules: "Rules & payouts", fullscreen: "Fullscreen",
  close: "Close (Esc)", undo: "Undo (Ctrl+Z)", double: "Double", clear: "Clear", repeatBet: "Repeat last bet (Enter)", chip: (v) => `Chip ${v}`, chipNoFunds: (v) => `Chip ${v}: not enough balance`,
  // knappen och listen
  won: "WON", you: "You",
  play: "PLAY", repeat: "REPEAT", noMoreBets: "NO MORE BETS", noMoreShort: "NO MORE BETS", yourBets: "YOUR BETS",
  placeBets: "PLACE YOUR BETS", lastBets: "LAST BETS",
  topUp: (b) => `Top up ${b}`,
  // satsbordet
  even: "Even", odd: "Odd", low: "1–18", high: "19–36", dozens: ["1st 12", "2nd 12", "3rd 12"], column: "2:1",
  // besked
  noFunds: "Not enough balance", noFundsFor: (b) => `Not enough balance for ${b}`, noFundsRepeat: "Not enough balance to repeat",
  maxPerBet: (m) => `Max ${m} per bet`, maxTotal: (m) => `Max ${m} per round`, capped: (b) => `Capped at ${b} on this bet`, outOfFunds: "Balance is empty",
  // resultatet
  red: "Red", black: "Black", zero: "Zero", colorWord: (n) => (n === 0 ? "ZERO" : pocketColor(n) === "red" ? "RED" : "BLACK"),
  said: (n) => (n === 0 ? "Zero." : `${n}, ${pocketColor(n) === "red" ? "red" : "black"}.`),
  props: (n) => (n === 0 ? "Zero" : `${pocketColor(n) === "red" ? "Red" : "Black"} · ${n % 2 ? "Odd" : "Even"} · ${n <= 18 ? "1–18" : "19–36"}`),
  youWin: "You win", noWin: "No win this time", stake: "Bet", net: "net", more: (k) => `+ ${k} more`,
  // satsningarnas namn (vinstkortet, listen)
  bet: { straight: "Straight", split: "Split", street: "Street", corner: "Corner", line: "Six Line", trio: "Trio", firstFour: "First Four",
    dozen: "Dozen", column: "Column", red: "Red", black: "Black", even: "Even", odd: "Odd", low: "1–18", high: "19–36" },
  // panelerna
  rulesTitle: "Rules & payouts",
  rulesIntro: (min, max, tot) => `European roulette with a single zero. Bet ${min}–${max} per bet and up to ${tot} per round. Wins are paid with the stake returned. Return to player 97.3%.`,
  rulesHead: ["Bet", "Numbers", "Pays"],
  rulesRows: ["Straight", "Split", "Street", "Trio (0/1/2 or 0/2/3)", "Corner", "First Four (0/1/2/3)", "Six Line", "Dozen", "Column (2:1)", "Red/Black, Even/Odd, 1–18/19–36"],
  rulesNote: "Place a chip in the middle of a number (straight), on a line (split), on a cross (corner), on the bottom edge (street) or on the edge and a line (six line). The wheel spins every 39 seconds. The countdown shows when bets close; the dealer spins the wheel a few seconds before. Keys: Space repeats your last bets, Ctrl+Z undoes, Esc closes.",
  rulesNoteSolo: "Place a chip in the middle of a number (straight), on a line (split), on a cross (corner), on the bottom edge (street) or on the edge and a line (six line). Keys: Space plays or repeats, Ctrl+Z undoes, Esc closes.",
  statsTitle: "Statistics", statsIntro: (n) => `The last ${n} rounds at this table.`, hot: "Hot", cold: "Cold",
  colour: "Colour", oddEven: "Odd/Even", lowHigh: "Low/High",
  settingsTitle: "Settings", soundLbl: "Sound", volume: "Volume", quality: "Picture quality", qHigh: "High", qLow: "Low (no shadows, for slower computers)",
  saved: "Your choices are saved in this browser.",
  // laddningen
  loadKicker: "Live roulette", loadSteps: { rum: "Room", astrid: "Dealer", klipp: "Clips", hjul: "Wheel" },
  loading: { start: "Opening the studio", wheel: "Wheel", dealer: "Dealer", physics: "Physics", table: "Table", studio: "Studio", welcome: "Welcome" },
  dealerTag: "AI dealer",
  // anslutningen och insatserna (eCOGRA, 19 nov; samma ordalydelse som blackjackens connectionLost)
  connectionLost: "Connection lost. Reconnecting to your table.",
  restarting: "The table is restarting. Your bets are safe.",
  betsRetrying: "Your bets could not be sent. Trying again…",
  betsNotPlaced: "Your bets were not placed: betting had closed.",
  betsRefused: "Your bets could not be placed.",
  betsRefusedWhy: (why) => `Your bets could not be placed: ${why}`,
  betsChecking: "Checking your bets with the table…",
  operatorStop: "This table is paused by the operator.",
  interrupted: (nr, n, insats, utbetalt, netto) => `Round ${nr} was interrupted and settled after a restart: ${n}. Bet ${insats}, paid ${utbetalt}, net ${netto}.`,
  dismiss: "Close",
  // mobilen (js/ui-mobil.mjs, js/chatt-mobil.mjs)
  menu: "Menu", menuTitle: "Menu", nickname: "Nickname", nicknameHint: "Shown in the chat and the winners list.", rulesShort: "Rules", statsShort: "Statistics",
  backToTable: "TABLE", backToTableLbl: "Back to the table", openChat: (n) => (n ? `Open the table chat, ${n} new` : "Open the table chat"),
  nextRound: "NEXT ROUND", betsOpenIn: (s) => `BETS OPEN IN ${s} S`, goodLuck: "GOOD LUCK", secs: (s) => `${s} S`, tapPlay: "TAP PLAY",
  atTable: (n) => `${n} at table`, playersWon: (n, sum) => [String(n), n === 1 ? " player won " : " players won ", sum],
  players: (n, d, m) => `${n} ${n === 1 ? "player" : "players"} · ${d} on desktop · ${m} on mobile`,
  noWinShort: "NO WIN THIS TIME", cleared: "Bets cleared", holdUndo: "Undo. Hold to clear all bets",
  tableChat: "TABLE CHAT", saySomething: (d) => `Say something to ${d}…`, msgLabel: "Message to the table", send: "Send",
  // the desktop chat panel (js/chatt.mjs; SV2-885)
  tableChatLbl: "Table chat", chatWith: (d) => `Chat with ${d} and the table…`, nicknameTitle: "Change your nickname",
  nicknameAria: "Your nickname. Type a new one and press Enter", minimiseChat: "Minimise chat", openChatShort: "Open chat",
  guest: "Guest", and: "and", noMoreBetsChat: "No more bets",
  quickBet: ["Good luck all!", "Spin it, Astrid", "Nice one", "Haha"], quickSpin: ["Come on!", "Here we go", "Fingers crossed", "Haha"],
  youAre: (n) => `You are ${n}. Change your nickname in the menu.`, onlyYou: "Only you can see this message",
  notShared: "Not shared with the table.", slowDown: "Slow down a little: a few messages a minute.", notSent: "Not sent. Try again.",
  answering: (d, who) => `${d} is answering ${who}`, andMore: " and more", youLower: "you",
  // the loading screen (SV2-872: Swedish on a Swedish table); keys are the steps of spel.mjs and js/grind.mjs
  ladd: { ejTillganglig: "The table is not available. Trying again…", over: "Live roulette · AI dealer", rum: "Room", astrid: "Dealer", klipp: "Clips", hjul: "Wheel", oppnar: "Opening the studio",
    fysik: "Physics", bord: "Table", studio: "Studio", valkommen: "Welcome", laddar: "Loading", omstart: "Restart",
    inaktiv: "The game was closed due to inactivity", stangd: "Session closed" },
  rulesNoteMobile: "Tap a number for a straight bet. Tap the line between two numbers for a split, the cross between four for a corner, the left edge of a row for a street and the left edge between two rows for a six line. The wheel spins every round; the line under the picture shows when bets close.",
};
// SV2-872 (18 Nov): the loading screen; SV2-885 (19 Nov, Oleh): the whole game on a Swedish table (lang=sv).
// Every key of en is here (test/roulette-sv.test.mjs); a missing one would fall back to English.
const sv = {
  locale: "sv-SE",
  // topplistan och plånboken
  last: "SENASTE", balance: "Saldo", totalBet: "Total insats", limits: (min, max, tot) => `${min} – ${max} · max ${tot}`,
  sound: "Ljud på/av", settings: "Inställningar", stats: "Statistik (senaste 100)", rules: "Regler & utbetalningar", fullscreen: "Helskärm",
  close: "Stäng (Esc)", undo: "Ångra (Ctrl+Z)", double: "Dubbla", clear: "Rensa", repeatBet: "Upprepa senaste insats (Enter)", chip: (v) => `Marker ${v}`, chipNoFunds: (v) => `Marker ${v}: saldot räcker inte`,
  // knappen och listen
  won: "VANN", you: "Du",
  play: "SPELA", repeat: "UPPREPA", noMoreBets: "INGA FLER INSATSER", noMoreShort: "INGA FLER INSATSER", yourBets: "DINA INSATSER",
  placeBets: "GÖR ERA INSATSER", lastBets: "SENASTE INSATSER",
  topUp: (b) => `Fyll på ${b}`,
  // satsbordet
  even: "Jämnt", odd: "Udda", low: "1–18", high: "19–36", dozens: ["1:a 12", "2:a 12", "3:e 12"], column: "2:1",
  // besked
  noFunds: "Saldot räcker inte", noFundsFor: (b) => `Saldot räcker inte till ${b}`, noFundsRepeat: "Saldot räcker inte för att upprepa",
  maxPerBet: (m) => `Max ${m} per insats`, maxTotal: (m) => `Max ${m} per runda`, capped: (b) => `Begränsad till ${b} på den här insatsen`, outOfFunds: "Saldot är slut",
  // resultatet
  red: "Rött", black: "Svart", zero: "Noll", colorWord: (n) => (n === 0 ? "NOLL" : pocketColor(n) === "red" ? "RÖTT" : "SVART"),
  said: (n) => (n === 0 ? "Noll." : `${n}, ${pocketColor(n) === "red" ? "rött" : "svart"}.`),
  props: (n) => (n === 0 ? "Noll" : `${pocketColor(n) === "red" ? "Rött" : "Svart"} · ${n % 2 ? "Udda" : "Jämnt"} · ${n <= 18 ? "1–18" : "19–36"}`),
  youWin: "Du vann", noWin: "Ingen vinst den här gången", stake: "Insats", net: "netto", more: (k) => `+ ${k} till`,
  // satsningarnas namn (vinstkortet, listen)
  bet: { straight: "Nummer", split: "Split", street: "Gata", corner: "Hörn", line: "Sexlinje", trio: "Trio", firstFour: "Första fyra",
    dozen: "Dussin", column: "Kolumn", red: "Rött", black: "Svart", even: "Jämnt", odd: "Udda", low: "1–18", high: "19–36" },
  // panelerna
  rulesTitle: "Regler & utbetalningar",
  rulesIntro: (min, max, tot) => `Europeisk roulette med en nolla. Satsa ${min}–${max} per insats och upp till ${tot} per runda. Vinster betalas ut med insatsen tillbaka. Återbetalning till spelaren 97,3 %.`,
  rulesHead: ["Insats", "Nummer", "Betalar"],
  rulesRows: ["Nummer", "Split", "Gata", "Trio (0/1/2 eller 0/2/3)", "Hörn", "Första fyra (0/1/2/3)", "Sexlinje", "Dussin", "Kolumn (2:1)", "Rött/Svart, Jämnt/Udda, 1–18/19–36"],
  rulesNote: "Lägg en marker mitt på ett nummer (nummer), på en linje (split), på ett kors (hörn), på nederkanten (gata) eller på kanten och en linje (sexlinje). Hjulet snurrar var 35:e sekund när det finns insatser på bordet. Nedräkningen visar när insatserna stängs; dealern snurrar hjulet några sekunder innan. Tangenter: Mellanslag upprepar dina senaste insatser, Ctrl+Z ångrar, Esc stänger.",
  rulesNoteSolo: "Lägg en marker mitt på ett nummer (nummer), på en linje (split), på ett kors (hörn), på nederkanten (gata) eller på kanten och en linje (sexlinje). Tangenter: Mellanslag spelar eller upprepar, Ctrl+Z ångrar, Esc stänger.",
  statsTitle: "Statistik", statsIntro: (n) => `De senaste ${n} rundorna vid det här bordet.`, hot: "Heta", cold: "Kalla",
  colour: "Färg", oddEven: "Udda/Jämnt", lowHigh: "Låga/Höga",
  settingsTitle: "Inställningar", soundLbl: "Ljud", volume: "Volym", quality: "Bildkvalitet", qHigh: "Hög", qLow: "Låg (inga skuggor, för långsammare datorer)",
  saved: "Dina val sparas i den här webbläsaren.",
  // laddningen
  loadKicker: "Live-roulette", loadSteps: { rum: "Rum", astrid: "Dealer", klipp: "Klipp", hjul: "Hjul" },
  loading: { start: "Öppnar studion", wheel: "Hjul", dealer: "Dealer", physics: "Fysik", table: "Bord", studio: "Studio", welcome: "Välkommen" },
  dealerTag: "AI-dealer",
  // mobilen (js/ui-mobil.mjs, js/chatt-mobil.mjs)
  menu: "Meny", menuTitle: "Meny", nickname: "Smeknamn", nicknameHint: "Visas i chatten och vinnarlistan.", rulesShort: "Regler", statsShort: "Statistik",
  backToTable: "BORDET", backToTableLbl: "Tillbaka till bordet", openChat: (n) => (n ? `Öppna bordschatten, ${n} nya` : "Öppna bordschatten"),
  nextRound: "NÄSTA RUNDA", betsOpenIn: (s) => `INSATSER ÖPPNAR OM ${s} S`, goodLuck: "LYCKA TILL", secs: (s) => `${s} S`, tapPlay: "TRYCK SPELA",
  atTable: (n) => `${n} vid bordet`, playersWon: (n, sum) => [String(n), n === 1 ? " spelare vann " : " spelare vann ", sum],
  players: (n, d, m) => `${n} ${n === 1 ? "spelare" : "spelare"} · ${d} på dator · ${m} på mobil`,
  noWinShort: "INGEN VINST DEN HÄR GÅNGEN", cleared: "Insatserna rensade", holdUndo: "Ångra. Håll för att rensa alla insatser",
  tableChat: "BORDSCHATT", saySomething: (d) => `Säg något till ${d}…`, msgLabel: "Meddelande till bordet", send: "Skicka",
  tableChatLbl: "Bordschatt", chatWith: (d) => `Chatta med ${d} och bordet…`, nicknameTitle: "Byt smeknamn",
  nicknameAria: "Ditt smeknamn. Skriv ett nytt och tryck Enter", minimiseChat: "Minimera chatten", openChatShort: "Öppna chatten",
  guest: "Gäst", and: "och", noMoreBetsChat: "Inga fler insatser",
  quickBet: ["Lycka till alla!", "Snurra, Astrid", "Snyggt", "Haha"], quickSpin: ["Kom igen!", "Nu kör vi", "Håller tummarna", "Haha"],
  youAre: (n) => `Du heter ${n}. Byt smeknamn i menyn.`, onlyYou: "Bara du ser det här meddelandet",
  notShared: "Delas inte med bordet.", slowDown: "Lugna ner dig lite: några meddelanden i minuten.", notSent: "Inte skickat. Försök igen.",
  answering: (d, who) => `${d} svarar ${who}`, andMore: " med flera", youLower: "dig",
  // the loading screen (SV2-872); keys are the steps of spel.mjs and js/grind.mjs
  ladd: { ejTillganglig: "Bordet är inte tillgängligt. Vi försöker igen…", over: "Live-roulette · AI-dealer", rum: "Rum", astrid: "Dealer", klipp: "Klipp", hjul: "Hjul", oppnar: "Öppnar studion",
    fysik: "Fysik", bord: "Bord", studio: "Studio", valkommen: "Välkommen", laddar: "Laddar", omstart: "Starta om",
    inaktiv: "Spelet stängdes på grund av inaktivitet", stangd: "Sessionen avslutad" },
  rulesNoteMobile: "Tryck på ett nummer för en enkel insats. Tryck på linjen mellan två nummer för en split, korset mellan fyra för ett hörn, vänsterkanten av en rad för en gata och vänsterkanten mellan två rader för en sexlinje. Hjulet snurrar varje runda; linjen under bilden visar när insatserna stängs.",
  // anslutningen och insatserna (eCOGRA, 19 nov; från GitLab main)
  connectionLost: "Anslutningen bröts. Ansluter till ditt bord igen.",
  restarting: "Bordet startar om. Dina insatser är säkra.",
  betsRetrying: "Insatserna kunde inte skickas. Försöker igen…",
  betsNotPlaced: "Insatserna lades inte: satsningen hade stängt.",
  betsRefused: "Insatserna kunde inte läggas.",
  betsRefusedWhy: (why) => `Insatserna kunde inte läggas: ${why}`,
  betsChecking: "Kontrollerar dina insatser med bordet…",
  operatorStop: "Bordet är pausat av operatören.",
  interrupted: (nr, n, insats, utbetalt, netto) => `Runda ${nr} avbröts och avgjordes efter en omstart: ${n}. Insats ${insats}, utbetalt ${utbetalt}, netto ${netto}.`,
  dismiss: "Stäng",
};
// SV2-885 part 8: the roulette server's refusals by key (server/roulette-rounds.mjs fel(), roulette-routes.mjs, the
// operator's switches), so a refused bet or top-up reads in the table's language; serverText() below
en.srv = {
  betting_closed: "Betting is closed", invalid_bet: "Invalid bet", invalid_bets: "Invalid bets",
  max_per_bet: "Max {n} per bet", max_per_round: "Max {n} per round", not_enough_balance: "Not enough balance",
  refill_not_empty: "Refill is for an empty balance", round_drawn: "Round already drawn", take_bets_back: "Take your bets back first",
  break_active: "Your demo break is active for 24 hours", no_guest: "No guest", slow_down: "Slow down a little",
  invalid_body: "Invalid body", table_unreadable: "The table could not be read.",
  op_player: "Your account has been suspended by the operator. A hand or round already in play will finish.",
  op_game: "{game} is closed by the operator. Rounds already in play will finish.",
  op_all: "All games are closed by the operator. Rounds already in play will finish.",
};
sv.srv = {
  betting_closed: "Insatserna är stängda", invalid_bet: "Ogiltig insats", invalid_bets: "Ogiltiga insatser",
  max_per_bet: "Högst {n} per insats", max_per_round: "Högst {n} per runda", not_enough_balance: "Saldot räcker inte",
  refill_not_empty: "Påfyllning går bara när saldot är slut", round_drawn: "Rundan är redan dragen", take_bets_back: "Ta tillbaka dina insatser först",
  break_active: "Din demopaus gäller i 24 timmar", no_guest: "Ingen gästsession", slow_down: "Ta det lite lugnare",
  invalid_body: "Ogiltig begäran", table_unreadable: "Bordet kunde inte läsas.",
  op_player: "Ditt konto har stängts av operatören. En hand eller runda som redan pågår spelas klart.",
  op_game: "{game} är stängt av operatören. Rundor som redan pågår spelas klart.",
  op_all: "Alla spel är stängda av operatören. Rundor som redan pågår spelas klart.",
};
/** A server answer ({error, key, values}) in the table's language, or the server's English when the key is unknown. */
export function serverText(j, lang = "en") {
  if (!j) return "";
  const tpl = j.key ? (TEXTER[lang] ?? en).srv?.[j.key] ?? null : null;
  return tpl ? tpl.replace(/\{(\w+)\}/g, (a, n) => (j.values && n in j.values ? String(j.values[n]) : a)) : (j.error ?? j.message ?? "");
}

export const TEXTER = { en, sv };

export function sprak(lang = "en") {
  const T = TEXTER[lang] ?? en;
  const t = new Proxy(T, { get: (o, k) => (k in o ? o[k] : en[k]) });
  const fmt = (n) => n.toLocaleString(t.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const kort = (n) => n.toLocaleString(t.locale, { maximumFractionDigits: 2 });
  // satsningens namn ur motorns katalog (nummer och typ), på bordets språk
  function betNamn(id) {
    const b = BET_BY_ID[id], B = t.bet;
    if (B[id]) return B[id];
    if (id === "first-four") return B.firstFour;
    const nr = b.numbers;
    if (b.type === "dozen") return t.dozens[+id.split("-")[1] - 1];
    if (b.type === "column") return `${B.column} ${id.split("-")[1]}`;
    if (b.type === "street" || b.type === "line") return `${B[b.type]} ${nr[0]}–${nr[nr.length - 1]}`;
    if (b.type === "straight") return `${B.straight} ${nr[0]}`;
    return `${B[b.type] ?? b.type} ${nr.join("/")}`;
  }
  return { t, fmt, kort, betNamn };
}
