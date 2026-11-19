// SV2-885 (Oleh): the blackjack UI was English at ?lang=sv. One text table for the game's own words, chosen by ?lang=
// like the loading texts (SV2-872, gpu-grind.js): sv or en, and en for every other language and every missing key.
// index.html marks its texts with data-t (text), data-t-aria (aria-label), data-t-title and data-t-ph (placeholder);
// the scripts ask t(key, values) for the texts they write. The static copy names Astrid: app.js swaps her name for the
// dealer the viewer picked, after these texts are in place (this module runs first: app.js imports it).
// test/blackjack-texter.test.mjs checks that sv and en have the same keys and that every key in index.html exists.

export const EN = {
  // stage and dock
  dealerAndRoom: 'Dealer and room', studioDealer: 'Dealer', studioRoom: 'Room',
  stageAria: 'Astrid at the table', boxesAria: 'Betting boxes', cardsAria: 'Cards on the table',
  controlsAria: 'Blackjack with demo funds', connectingTable: 'Connecting to the table...',
  closesIn: 'Closes in', seconds: 's', decision: 'Decision',
  timeToDecide: 'Time remaining to decide', timeToDeal: 'Time until dealing',
  chooseChip: 'Choose a chip', chipAria: 'Chip {n} dollars',
  undo: '↶ Undo', clear: 'Clear', doubleBets: '2× bets', repeat: '↻ Repeat', dealNow: 'Deal now →',
  deal: 'Deal', readyCheck: 'Ready ✓', loading: 'Loading…',
  double: 'Double', hit: 'Hit', stand: 'Stand', split: 'Split',
  insuranceText: 'Insurance costs half your main bets and pays 2 to 1 if Astrid has blackjack. It covers your boxes only.',
  insurance: 'Insurance', noThanks: 'No thanks',
  insuranceHint: 'Half your main bets. Covers your boxes only.', insufficient: 'Insufficient demo balance',
  nextRound: 'Next round →', reconnect: 'Reconnect',
  // wallet
  balance: 'Balance', refill: '+ {amount} demo', yourBet: 'Your bet', lastReturn: 'Last return', previousReturn: 'Previous return',
  lastRoundNone: 'Last completed round, including returned stakes',
  lastRoundTitle: 'Last completed round: staked {staked}, returned {returned} including stakes, net {net}',
  // header and settings
  tableLine: '{table} · {min} – {max} · {dealer}', tableName: '{name} Blackjack', aiDealer: 'AI dealer',
  chat: 'Chat', openChat: 'Open chat', closeChat: 'Close chat', boxes: 'Boxes', changeBoxes: 'Change boxes',
  soundOn: 'Sound on', soundOff: 'Sound off', muteAudio: 'Mute audio', unmuteAudio: 'Unmute audio',
  settings: 'Settings', tableSettings: 'Table settings', dealer: 'Dealer',
  dealerPickNote: 'Only changes the dealer you see. Change between rounds.',
  dealerLanguage: 'Dealer language', dealerLanguageJoin: 'Join the table to choose {dealer}’s language.',
  dealerLanguageNext: 'Available before placing bets in the next round.',
  dealerLanguageShared: 'Shared by everyone at this table. Choose before placing bets.',
  brand: 'Brand', allSeats: 'Bet on all my boxes', decks: '8 decks', cardsInShoe: '{n} cards in the shoe',
  voice: 'Voice', ambience: 'Ambience', gameSounds: 'Game sounds',
  bettingRule: 'Betting closes 20 seconds after the first bet, or when everyone is ready.',
  decisionRule: 'Decisions have 15 seconds after dealing. At expiry, the server stands or declines insurance.',
  tapForSound: '🔈 Tap for sound',
  // join gate
  joinDealer: 'Join Astrid', gateSub: 'Your table. Your company.',
  takePlace: 'Take your place', takePlaceHint: 'Tap Play to sit down. Want a particular box? Tap it on the felt first.',
  chooseNickname: 'Choose a nickname', yourNickname: 'Your nickname', nicknameExample: 'e.g. Kevin',
  nicknameNote: 'Other players at this table will see your nickname.',
  back: 'Back', changeNickname: 'Change nickname', chooseNicknameButton: 'Choose nickname',
  play: 'Play', playAs: 'Play as {name}', joinTable: 'Join table', joining: 'Joining...', preparingVideo: 'Preparing video…',
  demoNote: 'Demo funds only. Share this table link to play together.',
  yourBoxes: 'Your boxes: {boxes}', youSitAt: "You'll sit at box {box}", tableFull: 'The table is full',
  breakActiveNotice: 'Your 24-hour demo break is active.',
  // side panel
  atTable: 'At this table', inviteFriend: 'Invite a friend', tableChat: 'Table chat', demoInformation: 'Demo information',
  leaveTable: 'Leave table', leavingAfterHand: 'Leaving after hand…', takeBreak: 'Take a break', breakActive: 'Break active',
  gameEvents: 'Game events', connectingGame: 'Connecting to the game...', handsResults: 'Hands & results',
  clipLibrary: 'Clip library. The game selects each deal and voice line.', previewDeals: 'Preview deals on the felt',
  voiceLines: 'Voice lines', dealing: 'Dealing', previewHint: 'Preview deals between rounds. The centre is box 4.',
  nickname: 'Nickname', changeYourNickname: 'Change your nickname',
  nicknameAria: 'Your nickname. Type a new one and press Enter',
  messagePlaceholder: 'Say something to Astrid...', message: 'Message', send: 'Send',
  you: ' (you)', reconnecting: ' · reconnecting', beFirst: 'Be the first to join', noPlayers: 'No players yet',
  joinMyTable: 'Join my blackjack table', shared: 'Shared ✓', linkCopied: 'Link copied ✓', copyFailed: 'Copy failed',
  tableLink: 'Table link',
  // round status
  leftTable: 'You left the table. Your seats are available.',
  connectionLost: 'Connection lost. Reconnecting to your table.', unreachable: 'Unable to reach the table',
  preparingFull: 'Preparing full-quality video · {done}/{total}',
  videoInterrupted: 'Video download interrupted. Tap again to retry.',
  newBoxes: 'Your new boxes ({boxes}) apply from the next round',
  outOfChips: 'Out of chips. Tap + {amount} demo to keep playing.',
  breakUntil: 'Demo break until {until}. Existing hands can stand or time out.',
  finishingHand: 'Finishing your hand automatically, then freeing your seats',
  dealerDealing: '{dealer} is dealing', roundComplete: 'Round complete', readyWaiting: 'Ready. Waiting for the table',
  placeBets: 'Choose a chip and place your bets', wantInsurance: 'Would you like insurance?',
  waitingInsurance: 'Waiting for insurance decisions', yourTurn: 'Your turn · box {box} · {total}',
  isPlaying: '{name} is playing',
  // round result
  win: 'Win', push: 'Push', bust: 'Bust', lose: 'Lose', main: 'Main', stakeBack: 'stake back',
  boxResult: 'Box {box}', roundReturn: 'Returned {returned} · staked {staked}',
  yourRound: 'Your round: staked {staked} · returned {returned} · net {net}',
  // playback line and chat notices (app.js)
  dealingTo: 'Dealing to {to}', queued: ' · {n} queued', dealStartsAfter: 'Deal to {to} starts after this clip',
  previewChoose: 'Choose a box to preview its deal.', tableConnected: 'Shared table connected · recorded dealer voice',
  toBox: 'box {box}', connectionLostChat: 'Connection lost. Reconnecting...',
  clipFailed: 'The clip could not load. Reconnecting to the table.',
  reconnectingTryAgain: 'Reconnecting to the table. Please try again shortly.',
  // SV2-885, part 2: the rows under Hands & results, the refill notice, the chat's error lines, the win toast
  player: 'Player', handReturned: ' · main/insurance returned {main} · side returned {side}',
  handSide: ' · PP {pp} / 21+3 {tp}: {labels}', sideLost: 'lost', handSidePending: ' · side return {side} (paid at round end)',
  refillAdded: 'Added {amount} in demo funds',
  clipUnplayable: 'Unable to play the clip', videoFailed: 'Video loading failed. Check your connection and retry.',
  voiceUnavailable: 'The voice connection is unavailable. Please try again.',
  finishRoundFirst: 'Finish the round before previewing clips.', clipLibraryFailed: 'Unable to load the clip library',
  changeDealerBetween: 'Change dealer between rounds.', stillAlt: '{dealer} at the blackjack table',
  ownRoom: '{dealer} is filmed in her own room.',
  handWin: 'HAND WIN', toastBox: 'BOX {box}', toastAria: '{title}: {amount} profit',
  // SV2-885, part 3: the side panel's and settings' own buttons
  chatAndTable: 'Chat & table', closeSettings: 'Close settings', backToChat: 'Back to chat',
  // SV2-885, part 4 (Oleh's QA 19 Nov): default nickname, refill, presentation status, Table Studio, the table & felt
  // dialog, the boxes' screen-reader labels
  guestName: 'Guest {n}', presDefault: 'Default theme · BO connection unavailable', presApplied: 'Published design applied',
  presReady: 'Published design ready · applies next round', presKeep: 'BO connection unavailable · keeping current design',
  backToStudio: '← Back to Table Studio', tableFelt: 'Table & felt', yourTable: 'ASTRID · YOUR TABLE', close: 'Close',
  tableShape: 'Table shape', shapeOriginal: 'Original', shapeRounded: 'Rounded', shapeExtended: 'Extended · no edges',
  customFelt: 'Custom felt', styleNote: 'Same game and hand. These appearance choices affect your screen only.',
  styleThemeFailed: 'Table theme unavailable. Showing the original table.', feltUnavailable: 'Felt colours are unavailable in this browser.',
  shapesUnavailable: 'Table shapes are unavailable in this browser.', loadingTable: 'Loading table…', tableLoadFailed: 'Table failed to load. Please retry.',
  feltMidnight: 'Midnight', feltBurgundy: 'Burgundy',
  boxAria: 'Box {box}', betOnBox: 'Bet on box {box}', selectBox: 'Select box {box}', dealToBox: 'Deal to box {box}', sideOnBox: '{bet} on box {box}',
  sideProfitAria: '{label}: {profit} profit; {returned} total return', demoInfoPage: '/demo-information.html',
};

export const SV = {
  dealerAndRoom: 'Dealer och rum', studioDealer: 'Dealer', studioRoom: 'Rum',
  stageAria: 'Astrid vid bordet', boxesAria: 'Spelplatser', cardsAria: 'Korten på bordet',
  controlsAria: 'Blackjack med demopengar', connectingTable: 'Ansluter till bordet...',
  closesIn: 'Stänger om', seconds: 's', decision: 'Beslut',
  timeToDecide: 'Tid kvar att bestämma', timeToDeal: 'Tid kvar till utdelning',
  chooseChip: 'Välj en marker', chipAria: 'Marker {n} dollar',
  undo: '↶ Ångra', clear: 'Rensa', doubleBets: '2× insatser', repeat: '↻ Upprepa', dealNow: 'Dela ut nu →',
  deal: 'Dela ut', readyCheck: 'Redo ✓', loading: 'Laddar…',
  double: 'Dubbla', hit: 'Ta kort', stand: 'Stanna', split: 'Dela',
  insuranceText: 'Försäkringen kostar halva dina huvudinsatser och betalar 2 till 1 om Astrid har blackjack. Den gäller bara dina platser.',
  insurance: 'Försäkring', noThanks: 'Nej tack',
  insuranceHint: 'Halva dina huvudinsatser. Gäller bara dina platser.', insufficient: 'Demosaldot räcker inte',
  nextRound: 'Nästa runda →', reconnect: 'Anslut igen',
  balance: 'Saldo', refill: 'Fyll på {amount}', yourBet: 'Din insats', lastReturn: 'Senaste utbetalning', previousReturn: 'Förra utbetalningen',
  lastRoundNone: 'Senaste avslutade runda, inklusive återbetalda insatser',
  lastRoundTitle: 'Senaste avslutade runda: insats {staked}, utbetalt {returned} inklusive insatser, netto {net}',
  tableLine: '{table} · {min} – {max} · {dealer}', tableName: '{name} Blackjack', aiDealer: 'AI-dealer',
  chat: 'Chatt', openChat: 'Öppna chatten', closeChat: 'Stäng chatten', boxes: 'Platser', changeBoxes: 'Byt platser',
  soundOn: 'Ljud på', soundOff: 'Ljud av', muteAudio: 'Stäng av ljudet', unmuteAudio: 'Slå på ljudet',
  settings: 'Inställningar', tableSettings: 'Bordsinställningar', dealer: 'Dealer',
  dealerPickNote: 'Byter bara den dealer du ser. Byt mellan rundorna.',
  dealerLanguage: 'Dealerns språk', dealerLanguageJoin: 'Sätt dig vid bordet för att välja språk för {dealer}.',
  dealerLanguageNext: 'Kan väljas före insatserna i nästa runda.',
  dealerLanguageShared: 'Gäller alla vid bordet. Välj innan insatserna läggs.',
  brand: 'Varumärke', allSeats: 'Satsa på alla mina platser', decks: '8 kortlekar', cardsInShoe: '{n} kort i skon',
  voice: 'Röst', ambience: 'Bakgrundsljud', gameSounds: 'Spelljud',
  bettingRule: 'Insatserna stänger 20 sekunder efter första insatsen, eller när alla är redo.',
  decisionRule: 'Du har 15 sekunder på dig efter utdelningen. När tiden gått ut stannar servern eller tackar nej till försäkring.',
  tapForSound: '🔈 Tryck för ljud',
  joinDealer: 'Spela med Astrid', gateSub: 'Ditt bord. Ditt sällskap.',
  takePlace: 'Ta plats', takePlaceHint: 'Tryck på Spela för att sätta dig. Vill du ha en viss plats? Tryck på den på bordet först.',
  chooseNickname: 'Välj ett smeknamn', yourNickname: 'Ditt smeknamn', nicknameExample: 't.ex. Kevin',
  nicknameNote: 'Andra spelare vid bordet ser ditt smeknamn.',
  back: 'Tillbaka', changeNickname: 'Byt smeknamn', chooseNicknameButton: 'Välj smeknamn',
  play: 'Spela', playAs: 'Spela som {name}', joinTable: 'Sätt dig vid bordet', joining: 'Ansluter...', preparingVideo: 'Förbereder video…',
  demoNote: 'Endast demopengar. Dela bordets länk för att spela tillsammans.',
  yourBoxes: 'Dina platser: {boxes}', youSitAt: 'Du sätter dig på plats {box}', tableFull: 'Bordet är fullt',
  breakActiveNotice: 'Din demopaus på 24 timmar är aktiv.',
  atTable: 'Vid bordet', inviteFriend: 'Bjud in en vän', tableChat: 'Bordschatt', demoInformation: 'Demoinformation',
  leaveTable: 'Lämna bordet', leavingAfterHand: 'Lämnar efter given…', takeBreak: 'Ta en paus', breakActive: 'Paus aktiv',
  gameEvents: 'Spelhändelser', connectingGame: 'Ansluter till spelet...', handsResults: 'Händer och resultat',
  clipLibrary: 'Klippbibliotek. Spelet väljer varje utdelning och replik.', previewDeals: 'Förhandsvisa utdelningar på bordet',
  voiceLines: 'Repliker', dealing: 'Utdelning', previewHint: 'Förhandsvisa utdelningar mellan rundorna. Mitten är plats 4.',
  nickname: 'Smeknamn', changeYourNickname: 'Byt ditt smeknamn',
  nicknameAria: 'Ditt smeknamn. Skriv ett nytt och tryck Enter',
  messagePlaceholder: 'Säg något till Astrid...', message: 'Meddelande', send: 'Skicka',
  you: ' (du)', reconnecting: ' · ansluter igen', beFirst: 'Bli först vid bordet', noPlayers: 'Inga spelare än',
  joinMyTable: 'Spela vid mitt blackjackbord', shared: 'Delat ✓', linkCopied: 'Länken kopierad ✓', copyFailed: 'Kunde inte kopiera',
  tableLink: 'Bordets länk',
  leftTable: 'Du lämnade bordet. Dina platser är lediga.',
  connectionLost: 'Anslutningen bröts. Ansluter till ditt bord igen.', unreachable: 'Bordet kunde inte nås',
  preparingFull: 'Förbereder video i full kvalitet · {done}/{total}',
  videoInterrupted: 'Videonedladdningen avbröts. Tryck igen för att försöka på nytt.',
  newBoxes: 'Dina nya platser ({boxes}) gäller från nästa runda',
  outOfChips: 'Slut på marker. Tryck på + {amount} demo för att fortsätta spela.',
  breakUntil: 'Demopaus till {until}. Pågående händer kan stanna eller låta tiden gå ut.',
  finishingHand: 'Din hand spelas klart automatiskt, sedan frigörs dina platser',
  dealerDealing: '{dealer} delar ut', roundComplete: 'Rundan är klar', readyWaiting: 'Redo. Väntar på bordet',
  placeBets: 'Välj en marker och lägg dina insatser', wantInsurance: 'Vill du ta försäkring?',
  waitingInsurance: 'Väntar på beslut om försäkring', yourTurn: 'Din tur · plats {box} · {total}',
  isPlaying: '{name} spelar',
  win: 'Vinst', push: 'Oavgjort', bust: 'Tjock', lose: 'Förlust', main: 'Huvudinsats', stakeBack: 'insatsen tillbaka',
  boxResult: 'Plats {box}', roundReturn: 'Utbetalt {returned} · insats {staked}',
  yourRound: 'Din runda: insats {staked} · utbetalt {returned} · netto {net}',
  dealingTo: 'Delar ut till {to}', queued: ' · {n} i kö', dealStartsAfter: 'Utdelningen till {to} börjar efter det här klippet',
  previewChoose: 'Välj en plats för att förhandsvisa dess utdelning.', tableConnected: 'Delat bord anslutet · inspelad dealerröst',
  toBox: 'plats {box}', connectionLostChat: 'Anslutningen bröts. Ansluter igen...',
  clipFailed: 'Klippet kunde inte laddas. Ansluter till bordet igen.',
  reconnectingTryAgain: 'Ansluter till bordet igen. Försök snart igen.',
  player: 'Spelare', handReturned: ' · huvudinsats/försäkring utbetalt {main} · sidoinsats utbetalt {side}',
  handSide: ' · PP {pp} / 21+3 {tp}: {labels}', sideLost: 'förlorad', handSidePending: ' · sidoinsats {side} (betalas när rundan är slut)',
  refillAdded: '{amount} i demopengar har lagts till',
  clipUnplayable: 'Klippet kunde inte spelas', videoFailed: 'Videon kunde inte laddas. Kontrollera anslutningen och försök igen.',
  voiceUnavailable: 'Röstanslutningen är inte tillgänglig. Försök igen.',
  finishRoundFirst: 'Spela klart rundan innan du förhandsvisar klipp.', clipLibraryFailed: 'Klippbiblioteket kunde inte laddas',
  changeDealerBetween: 'Byt dealer mellan rundorna.', stillAlt: '{dealer} vid blackjackbordet',
  ownRoom: '{dealer} filmas i sitt eget rum.',
  handWin: 'VINST', toastBox: 'PLATS {box}', toastAria: '{title}: {amount}',
  chatAndTable: 'Chatt och bord', closeSettings: 'Stäng inställningarna', backToChat: 'Tillbaka till chatten',
  guestName: 'Gäst {n}', presDefault: 'Standardtema · ingen anslutning till BO', presApplied: 'Publicerad design används',
  presReady: 'Publicerad design klar · gäller från nästa runda', presKeep: 'Ingen anslutning till BO · nuvarande design behålls',
  backToStudio: '← Tillbaka till Table Studio', tableFelt: 'Bord och filt', yourTable: 'ASTRID · DITT BORD', close: 'Stäng',
  tableShape: 'Bordets form', shapeOriginal: 'Original', shapeRounded: 'Rundad', shapeExtended: 'Utökad · utan kanter',
  customFelt: 'Egen filtfärg', styleNote: 'Samma spel och hand. De här utseendevalen gäller bara din skärm.',
  styleThemeFailed: 'Bordstemat är inte tillgängligt. Originalbordet visas.', feltUnavailable: 'Filtfärger fungerar inte i den här webbläsaren.',
  shapesUnavailable: 'Bordsformer fungerar inte i den här webbläsaren.', loadingTable: 'Laddar bordet…', tableLoadFailed: 'Bordet kunde inte laddas. Försök igen.',
  feltMidnight: 'Midnatt', feltBurgundy: 'Vinröd',
  boxAria: 'Plats {box}', betOnBox: 'Satsa på plats {box}', selectBox: 'Välj plats {box}', dealToBox: 'Dela ut till plats {box}', sideOnBox: '{bet} på plats {box}',
  sideProfitAria: '{label}: {profit} i vinst; {returned} tillbaka totalt', demoInfoPage: '/demo-information.sv.html',
};

const TABLES = { en: EN, sv: SV };
export const LANG = TABLES[new URLSearchParams(globalThis.location?.search ?? '').get('lang')] ? new URLSearchParams(globalThis.location.search).get('lang') : 'en';
const TEXTS = TABLES[LANG];

/** The text for key in the page's language (en when sv lacks it), with {name} filled from values. */
export function t(key, values = {}) {
  const text = TEXTS[key] ?? EN[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all));
}

const ATTRS = { tAria: 'aria-label', tTitle: 'title', tPh: 'placeholder' };

/** Writes the marked texts of root (index.html's data-t, data-t-aria, data-t-title, data-t-ph) in the page's language. */
export function applyTexts(root = globalThis.document) {
  if (!root?.querySelectorAll) return;
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const [data, attr] of Object.entries(ATTRS)) {
    const sel = `[data-${data.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}]`;
    for (const el of root.querySelectorAll(sel)) el.setAttribute(attr, t(el.dataset[data]));
  }
  for (const b of root.querySelectorAll('.chip-picker [data-chip]')) b.setAttribute('aria-label', t('chipAria', { n: b.dataset.chip }));
  if (LANG !== 'en' && root.documentElement) root.documentElement.lang = LANG;
}

applyTexts();
