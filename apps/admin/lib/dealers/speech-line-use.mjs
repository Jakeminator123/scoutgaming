// When each spoken line is actually played, in Admin's words (clip map and import). The shared table speaks the ten
// lines of services/game/presentation/partner-presentation.mjs; the result line follows settlementLine there
// (docs/games/SIGNALER.md#resultatrepliken). The solo game adds greeting, bust and sidebet; the rest play only in the
// rehearsal panel.
const REHEARSAL_ONLY = 'Spelas bara i repetitionen, aldrig i spelet.';
export const SPEECH_LINE_USE = Object.freeze({
  placebets: 'När ett nytt insatsfönster öppnar.',
  goodluck: 'När insatserna stängs och given börjar.',
  insurance: 'När dealern visar ess och försäkring erbjuds.',
  double: 'När en spelare dubblar.',
  blackjack: 'Vid avräkningen när bordet vinner och en vinnande hand är blackjack.',
  dealerblackjack: 'Vid avräkningen när dealern har blackjack och ingen spelare får lika med egen blackjack.',
  dealerbust: 'Vid avräkningen när dealern går över 21 och ingen spelare har gått över.',
  win: 'Vid avräkningen när de flesta händer som står kvar vinner.',
  push: 'Vid avräkningen när de flesta händer som står kvar får lika.',
  lose: 'Vid avräkningen när de flesta händer förlorar, eller när alla har gått över 21.',
  greeting: 'Bara i enspelarspelet, när spelaren går in. Aldrig vid delat bord.',
  bust: 'Bara i enspelarspelet, när en hand går över 21. Aldrig vid delat bord.',
  sidebet: 'Bara i enspelarspelet, när ett sidospel vinner. Aldrig vid delat bord.',
  peek: REHEARSAL_ONLY, chatter1: REHEARSAL_ONLY, chatter2: REHEARSAL_ONLY, farewell: REHEARSAL_ONLY,
  nofunds: 'Vid delat bord när dealerns röstsvar inte kan göras för att budgeten för tal är slut. Svaret står i text; högst en gång per bord och fem minuter.',
});
