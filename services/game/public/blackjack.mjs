// Display helpers for the blackjack client. The browser shows the server's cards and
// totals; it never shuffles, draws or decides an outcome. The server's shoe, its random
// draws and the native round live in services/game/games (docs/games/RNG.md).
export { handValue } from '../games/blackjack/round.mjs';
