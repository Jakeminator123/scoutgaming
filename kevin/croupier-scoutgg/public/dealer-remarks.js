// The dealer's own lines around the play: the win-streak banter, the greeting, table talk. Pure: the random source is injected.

// Emil 10 Nov: the remarks on a player's own hit or stand ("Standing on eleven? You can't bust with one more card",
// "Hitting on seventeen? Bold") are gone: the dealer never comments on a decision. Their clips and texts are in the tag
// arkiv/blackjack-alla-dealers-2026-11-10 and in croupier-consult/blackjack-arkiv/2026-11-10_kommentarer-efter-drag/.

// "Things are going really well for you, lend me some money?" once a streak reaches n wins.
export function createWinStreak(n = 2) {
  let streak = 0;
  return won => { streak = won ? streak + 1 : 0; return streak === n ? 'banter_1' : null; };
}

// Greeting when the viewer sits down: a named take when one was recorded for that first
// name (made in advance, so no visitor name ever reaches a voice provider), else the guest one.
const NAMED = ['kevin', 'axel', 'john', 'emil', 'fredrik', 'jakob', 'ian'];
export function greetingFor(name) {
  const first = String(name ?? '').trim().split(/\s+/)[0].toLowerCase();
  return NAMED.includes(first) ? `greet_${first}` : 'greet_guest';
}

// Table talk when two or more players sit at the table: known recorded lines, one at random.
export const TABLE_TALK = ['table_trust_1', 'table_cash_1'];   // "Du kan inte lita på någon i det här spelet." / "Alla tänker på sig själva och cashen i första hand."
export function tableTalkFor(players, rand = Math.random) {
  return players >= 2 && rand() < .4 ? TABLE_TALK[Math.floor(rand() * TABLE_TALK.length) % TABLE_TALK.length] : null;
}
