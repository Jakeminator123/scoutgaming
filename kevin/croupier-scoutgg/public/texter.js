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
  insuranceText: 'Insurance pays 2 to 1 if the dealer has blackjack.',
  dealerChecks: '{dealer} checks for blackjack', noBj: 'No blackjack', noBjInsLoses: 'No blackjack. Insurance loses',
  dealerBj: 'Dealer has blackjack', dealerBjInsPays: 'Dealer has blackjack. Insurance pays 2 to 1',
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
  // Emil 27 Nov: the game goes on, choppy: the notice says what the player sees, not that it waits
  connProblem: 'Unstable connection', connProblemSub: 'Video and sound may stutter or pause briefly. The game continues.',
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
  // SV2-885 part 3 (4292's list, 23 Nov): demo information, guest name, settings close, design status, studio link,
  // the table & felt dialog and the boxes' screen-reader labels. Perfect Pairs, 21+3 and the felt names stay as they are.
  backToChat: 'Back to chat', guestName: 'Guest {n}', closeSettings: 'Close settings',
  designDefault: 'Default theme · BO connection unavailable', designPublished: 'Published design applied',
  backToStudio: '← Back to Table Studio', chatAndTable: 'Chat & table',
  tableFelt: 'Table & felt', yourTable: 'ASTRID · YOUR TABLE', close: 'Close', tableShape: 'Table shape',
  shapeOriginal: 'Original', shapeRounded: 'Rounded', shapeExtended: 'Extended · no edges', customFelt: 'Custom felt',
  feltNote: 'Same game and hand. These appearance choices affect your screen only.',
  themeUnavailable: 'Table theme unavailable. Showing the original table.',
  feltUnavailable: 'Felt colours are unavailable in this browser.',
  shapesUnavailable: 'Table shapes are unavailable in this browser.',
  loadingTable: 'Loading table…', tableFailed: 'Table failed to load. Please retry.',
  boxAria: 'Box {box}', betOnBox: 'Bet on box {box}', selectBox: 'Select box {box}', dealToBox: 'Deal to box {box}',
  sideOnBox: '{bet} on box {box}', awardAria: '{label}: {profit} profit; {returned} total return',
  // SV2-885 part 6 (Testaren/Birger 31 Dec): the redesign chrome (redesign.js): header buttons, menu, dock heading,
  // result, chat sheet and the take-a-seat line; the server's default names; the default maintenance banner.
  sound: 'Sound', gameRules: 'Game rules', fullscreen: 'Fullscreen', tableMenu: 'Table menu', on: 'On', off: 'Off', seatsOf: '{n} of 7',
  pausePlay: 'Pause play', playingAs: 'Playing as', change: 'Change', guest: 'Guest', sitAtBox: 'Sit at box {box}',
  helpLine: 'Demo play with session-based limits. Need to talk about gambling? Visit {link}.',
  placeYourBets: 'Place your bets', boxesOnFelt: 'Box {boxes} · {stake} on the felt', tapSpot: 'Tap a spot on the felt',
  makeDecision: 'Make your decision', deskTurnSub: 'Box {box} · You {total}', vsDealer: ' vs dealer {d}',
  phoneTurn: 'Your turn · Box {box}', phoneTurnSub: 'You {total}', dealerShows: ' · Dealer shows {d}',
  betsPlaced: 'Bets placed', dealingTimer: 'Dealing when the timer ends', youBox: 'You · Box {box}', youName: 'You',
  youWon: 'YOU WON', thisRound: 'THIS ROUND', pushLabel: 'PUSH', rebet: 'Rebet', rebetAmount: 'Rebet {amount}', rebet2: 'Rebet 2×',
  boxWon: '1 box won', boxesWon: '{n} boxes won', allBust: 'All {n} boxes bust', nBust: '{n} bust', sideBets: 'side bets {amount}',
  dealerTotal: 'dealer {d}', atTableCount: '{n} at the table', sayTo: 'Say something to {dealer}',
  nameGuest: 'Guest {n}', nameVisitor: 'Visitor {n}', namePlayer: 'Player {n}', nameFriend: 'Friend {n}',
  nameNewcomer: 'Newcomer {n}', nameRegular: 'Regular {n}', playerFallback: 'Player',
  handBox: 'box {box}', handSettled: ' · main/insurance returned {main} · side returned {side}', sideLost: 'lost',
  sidePending: ' · side return {side} (paid at round end)',
  clipUnplayable: 'Unable to play the clip', videoLoadFailed: 'Video loading failed. Check your connection and retry.',
  thinking: 'thinking...', thinkingQueued: 'thinking · {n} queued', queuedOnly: '{n} queued',
  voiceUnavailable: 'The voice connection is unavailable. Please try again.', finishRoundFirst: 'Finish the round before previewing clips.',
  variants: '{n} variants', faceDown: 'Face down', flip: 'Flip', clipLibraryFailed: 'Unable to load the clip library',
  changeDealerBetween: 'Change dealer between rounds.', ownTableNote: '{dealer} sits at a table of his own.',
  ownRoomNote: '{dealer} is filmed in her own room.', refillAdded: 'Added {amount} in demo funds',
  breakConfirm: 'Start a 24-hour demo break on this browser profile? New bets and refills will be blocked on every table. This break cannot be cancelled. Existing hands can stand or time out.',
  handWin: 'HAND WIN', winToastAria: '{title}: {amount} profit', cardBack: 'Black Scout card back',
  // SV2-885 part 7: the server's messages by key (server/shared-table.mjs fail(key), operator-controls.mjs, table-service.mjs)
  srv_bad_link: 'Invalid table link', srv_bad_name: 'Enter a name using 1 to 18 letters or numbers', srv_place_bets: 'Place your bets please',
  srv_insufficient: 'Insufficient demo balance', srv_request_id: 'Request ID required', srv_request_reused: 'Request ID reused with different input',
  srv_table_changed: 'Table changed. Please try again', srv_break_active: 'Your demo break is active for 24 hours',
  srv_leaving: 'Your current hand is finishing before you leave', srv_choose_boxes: 'Choose one or more boxes',
  srv_box_taken: 'That box was just taken. Choose another', srv_name_taken: 'That name is already at this table',
  srv_clear_before_boxes: 'Clear your bets before changing boxes', srv_boxes_name_first: 'Choose your boxes and enter your name first',
  srv_bad_language: 'Choose an available dealer language', srv_language_before_bets: 'Change dealer language before placing bets',
  srv_betting_closed: 'Betting is closed', srv_already_ready: 'You are ready for this round', srv_choose_own_box: 'Choose one of your boxes',
  srv_bad_chip: 'Choose a chip from this table', srv_no_repeat: 'No previous bet to repeat', srv_wait_turn: 'Wait for your turn',
  srv_other_turn: 'It is another player’s turn', srv_round_in_progress: 'The round is still in progress', srv_unknown_command: 'Unknown table command',
  srv_no_insurance: 'Insurance is not available', srv_session_required: 'A shared table session is required',
  srv_max_bet: 'Maximum {amount} per bet', srv_side_max: 'Side bets up to {amount}', srv_min_box: 'Minimum {amount} per box',
  srv_op_player: 'Your account has been suspended by the operator. A hand or round already in play will finish.',
  srv_op_game: '{game} is closed by the operator. Rounds already in play will finish.',
  srv_op_all: 'All games are closed by the operator. Rounds already in play will finish.',
  srv_op_feature: '{feature} is switched off by the operator. A round already dealt settles as it was dealt.',
  srv_side_off_one: '{feature} is switched off by the operator: your side bet of {amount} was not placed.',
  srv_side_off_two: '{a} and {b} are switched off by the operator: your side bet of {amount} was not placed.',
  maintenanceDefault: 'We are currently doing maintenance work. The dealer may not speak for a while.',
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
  insuranceText: 'Försäkringen betalar 2 till 1 om dealern har blackjack.',
  dealerChecks: '{dealer} kollar efter blackjack', noBj: 'Ingen blackjack', noBjInsLoses: 'Ingen blackjack. Försäkringen förlorar',
  dealerBj: 'Dealern har blackjack', dealerBjInsPays: 'Dealern har blackjack. Försäkringen betalar 2 till 1',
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
  connProblem: 'Ostabil anslutning', connProblemSub: 'Bild och ljud kan hacka eller stanna en kort stund. Spelet fortsätter.',
  preparingFull: 'Förbereder video i full kvalitet · {done}/{total}',
  videoInterrupted: 'Videonedladdningen avbröts. Tryck igen för att försöka på nytt.',
  newBoxes: 'Dina nya platser ({boxes}) gäller från nästa runda',
  outOfChips: 'Slut på marker. Tryck på Fyll på {amount} för att fortsätta spela.',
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
  backToChat: 'Tillbaka till chatten', guestName: 'Gäst {n}', closeSettings: 'Stäng inställningar',
  designDefault: 'Standardtema · ingen anslutning till BO', designPublished: 'Publicerad design används',
  backToStudio: '← Tillbaka till Table Studio', chatAndTable: 'Chatt och bord',
  tableFelt: 'Bord och filt', yourTable: 'ASTRID · DITT BORD', close: 'Stäng', tableShape: 'Bordets form',
  shapeOriginal: 'Original', shapeRounded: 'Rundat', shapeExtended: 'Utdraget · utan kanter', customFelt: 'Egen filt',
  feltNote: 'Samma spel och hand. Utseendet ändras bara på din skärm.',
  themeUnavailable: 'Bordstemat är inte tillgängligt. Originalbordet visas.',
  feltUnavailable: 'Filtfärger fungerar inte i den här webbläsaren.',
  shapesUnavailable: 'Bordsformer fungerar inte i den här webbläsaren.',
  loadingTable: 'Laddar bordet…', tableFailed: 'Bordet kunde inte laddas. Försök igen.',
  boxAria: 'Plats {box}', betOnBox: 'Satsa på plats {box}', selectBox: 'Välj plats {box}', dealToBox: 'Dela ut till plats {box}',
  sideOnBox: '{bet} på plats {box}', awardAria: '{label}: {profit} vinst; {returned} totalt utbetalt',
  sound: 'Ljud', gameRules: 'Spelregler', fullscreen: 'Helskärm', tableMenu: 'Bordsmeny', on: 'På', off: 'Av', seatsOf: '{n} av 7',
  pausePlay: 'Pausa spelet', playingAs: 'Du spelar som', change: 'Ändra', guest: 'Gäst', sitAtBox: 'Sätt dig på plats {box}',
  helpLine: 'Demospel med gränser per session. Vill du prata om spel om pengar? Besök {link}.',
  placeYourBets: 'Lägg dina insatser', boxesOnFelt: 'Plats {boxes} · {stake} på bordet', tapSpot: 'Tryck på en plats på bordet',
  makeDecision: 'Gör ditt val', deskTurnSub: 'Plats {box} · Du {total}', vsDealer: ' mot dealern {d}',
  phoneTurn: 'Din tur · Plats {box}', phoneTurnSub: 'Du {total}', dealerShows: ' · Dealern visar {d}',
  betsPlaced: 'Insatserna är lagda', dealingTimer: 'Utdelning när tiden är slut', youBox: 'Du · Plats {box}', youName: 'Du',
  youWon: 'DU VANN', thisRound: 'DEN HÄR RUNDAN', pushLabel: 'OAVGJORT', rebet: 'Samma insats', rebetAmount: 'Samma insats {amount}', rebet2: 'Samma insats 2×',
  boxWon: '1 plats vann', boxesWon: '{n} platser vann', allBust: 'Alla {n} platser tjocka', nBust: '{n} tjock', sideBets: 'sidospel {amount}',
  dealerTotal: 'dealern {d}', atTableCount: '{n} vid bordet', sayTo: 'Säg något till {dealer}',
  nameGuest: 'Gäst {n}', nameVisitor: 'Besökare {n}', namePlayer: 'Spelare {n}', nameFriend: 'Vän {n}',
  nameNewcomer: 'Nykomling {n}', nameRegular: 'Stamgäst {n}', playerFallback: 'Spelare',
  handBox: 'plats {box}', handSettled: ' · huvudinsats/försäkring utbetalt {main} · sidospel utbetalt {side}', sideLost: 'förlorat',
  sidePending: ' · sidospel utbetalt {side} (betalas när rundan är slut)',
  clipUnplayable: 'Klippet gick inte att spela upp', videoLoadFailed: 'Videon kunde inte laddas. Kontrollera anslutningen och försök igen.',
  thinking: 'tänker...', thinkingQueued: 'tänker · {n} i kö', queuedOnly: '{n} i kö',
  voiceUnavailable: 'Röstanslutningen är inte tillgänglig. Försök igen.', finishRoundFirst: 'Spela klart rundan innan du förhandsvisar klipp.',
  variants: '{n} varianter', faceDown: 'Dolt kort', flip: 'Vänd', clipLibraryFailed: 'Klippbiblioteket gick inte att ladda',
  changeDealerBetween: 'Byt dealer mellan rundorna.', ownTableNote: '{dealer} sitter vid ett eget bord.',
  ownRoomNote: '{dealer} är filmad i sitt eget rum.', refillAdded: '{amount} i demopengar har lagts till',
  breakConfirm: 'Starta en demopaus på 24 timmar i den här webbläsarprofilen? Nya insatser och påfyllningar spärras vid alla bord. Pausen kan inte avbrytas. Pågående händer kan stanna eller gå ut på tid.',
  handWin: 'VINST', winToastAria: '{title}: {amount} i vinst', cardBack: 'Scouts svarta kortbaksida',
  srv_bad_link: 'Ogiltig bordslänk', srv_bad_name: 'Skriv ett namn med 1 till 18 bokstäver eller siffror', srv_place_bets: 'Lägg dina insatser',
  srv_insufficient: 'Demosaldot räcker inte', srv_request_id: 'Begärans id saknas', srv_request_reused: 'Begärans id användes igen med andra uppgifter',
  srv_table_changed: 'Bordet har ändrats. Försök igen', srv_break_active: 'Din demopaus gäller i 24 timmar',
  srv_leaving: 'Din pågående hand spelas klart innan du lämnar', srv_choose_boxes: 'Välj en eller flera platser',
  srv_box_taken: 'Den platsen togs nyss. Välj en annan', srv_name_taken: 'Det namnet finns redan vid bordet',
  srv_clear_before_boxes: 'Rensa dina insatser innan du byter platser', srv_boxes_name_first: 'Välj platser och skriv ditt namn först',
  srv_bad_language: 'Välj ett språk som dealern har', srv_language_before_bets: 'Byt dealerns språk innan insatserna läggs',
  srv_betting_closed: 'Insatserna är stängda', srv_already_ready: 'Du är redo för den här rundan', srv_choose_own_box: 'Välj en av dina platser',
  srv_bad_chip: 'Välj en marker från det här bordet', srv_no_repeat: 'Det finns ingen tidigare insats att upprepa', srv_wait_turn: 'Vänta på din tur',
  srv_other_turn: 'Det är en annan spelares tur', srv_round_in_progress: 'Rundan pågår fortfarande', srv_unknown_command: 'Okänt bordskommando',
  srv_no_insurance: 'Försäkring går inte att ta', srv_session_required: 'Ett delat bord krävs',
  srv_max_bet: 'Högst {amount} per insats', srv_side_max: 'Sidospel upp till {amount}', srv_min_box: 'Minst {amount} per plats',
  srv_op_player: 'Ditt konto har stängts av operatören. En hand eller runda som redan pågår spelas klart.',
  srv_op_game: '{game} är stängt av operatören. Rundor som redan pågår spelas klart.',
  srv_op_all: 'Alla spel är stängda av operatören. Rundor som redan pågår spelas klart.',
  srv_op_feature: '{feature} är avstängt av operatören. En runda som redan delats ut avgörs som den delades ut.',
  srv_side_off_one: '{feature} är avstängt av operatören: ditt sidospel på {amount} lades inte.',
  srv_side_off_two: '{a} och {b} är avstängda av operatören: ditt sidospel på {amount} lades inte.',
  maintenanceDefault: 'Vi gör underhållsarbete just nu. Dealern kanske inte pratar på en stund.',
};

const TABLES = { en: EN, sv: SV };
// Kevin 24 Nov ("no swedish on these dealers english and spanish", "i said no swedish she speaks spanish"): the live-casino
// dealers never show Swedish, whatever the link says (an old link or Klippstudio's lang=sv): English, the game's other words
export const NO_SWEDISH = Object.freeze(['skorpionlive', 'betssondam']);
const Q = new URLSearchParams(globalThis.location?.search ?? '');
export const LANG = TABLES[Q.get('lang')] && !(Q.get('lang') === 'sv' && NO_SWEDISH.includes(Q.get('dealer'))) ? Q.get('lang') : 'en';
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

// The server names a chat or table seat it has no nickname for "Friend 3", "Visitor 12" (server.mjs NAMES): every viewer
// sees those in their own language. A name a player chose is shown as typed.
const DEFAULT_NAME = /^(Guest|Visitor|Player|Friend|Newcomer|Regular) (\d+)$/;
export function shownName(name) {
  const m = DEFAULT_NAME.exec(String(name ?? ''));
  return m ? t('name' + m[1], { n: m[2] }) : name;
}

/** A server message ({key, values, message} or {key, values, error}) in the page's language: srv_<key> from the table,
    or the server's English as sent when the key is unknown or missing (an older server). */
export function serverText(o) {
  if (!o) return '';
  const k = o.key && 'srv_' + o.key;
  return k && k in EN ? t(k, o.values ?? {}) : (o.message ?? o.error ?? '');
}

// maintenance-notice.js is a classic script that runs before the modules: it reads the texts from here once they exist.
globalThis.sggTexts = { t, en: (key) => EN[key], LANG };
try { globalThis.dispatchEvent?.(new Event('sgg:texts')); } catch {}
