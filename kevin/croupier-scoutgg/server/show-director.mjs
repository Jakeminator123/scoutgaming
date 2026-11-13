// The show's director (Emil 13 Nov): "the dealer must be more like a radio host or a game-show host: only short moments
// where she does not talk, much denser lines, stories, comments on the action, like someone running a show; fun,
// interactive, never repetitive, so one wonders what she will say and do next". For the blackjack and the roulette.
//
// Before, her own talk was one kind of line (a musing, a question or a joke) every 45-80 s. Now, whenever she is free
// and players are active, the director picks the next SEGMENT of the show (inslag), never the one just done, each with
// its own length, and her next line starts a breath after the last one ended (paus). The model writes every line
// (roulette-chat.mjs prat) with her last lines in front of it, so no opening, phrase, joke or topic comes twice.
//
//   kommentar   what is happening at the table right now, as a host calls a show (never advice, never what comes next)
//   fundering   a small musing of her own
//   fraga       a light question to one player by name (her memory of them goes with it)
//   skamt       a short joke
//   historia    a story from her life told in parts over several lines (a hook at the end of each part, then its ending)
//   kuriosa     a small true fact about the game, cards, casinos, numbers
//   publik      a question to the whole table to answer in the chat (this or that, a quick vote, a guess)
//   aterblick   picks up something said earlier at the table (a running joke, what a player told her)
export const INSLAG = Object.freeze({
  kommentar: { vikt: 3, ord: 14 },
  fundering: { vikt: 1.4, ord: 16 },
  fraga: { vikt: 2.2, ord: 18, namn: true, ejBeslut: true, glest: 3 },
  skamt: { vikt: 1.6, ord: 24, glest: 4 },
  historia: { vikt: 2.6, ord: 34, glest: 2, lang: true },
  kuriosa: { vikt: 1.8, ord: 22, glest: 2 },
  publik: { vikt: 1.2, ord: 20, ejBeslut: true, glest: 6, lang: true },
  aterblick: { vikt: 1.2, ord: 18, glest: 4, minst: 6 },
});

/**
 * The next segment. senaste: the segments done at this table, newest first. namngivna: players here with a name of their
 * own. beslut: a player is deciding (nothing that hurries or asks them). kort: only a short moment is free (a throw or a
 * deal is near): a quick line only. oppen: she is in the middle of a story (its next part is due sooner: a story left
 * hanging is worse than none). → { inslag, ord } (ord: the most words the line may have).
 */
export function valjInslag({ senaste = [], namngivna = 0, beslut = false, kort = false, oppen = false, random = Math.random } = {}) {
  const ok = ([namn, i]) => {
    if (namn === senaste[0]) return false;                                  // never the same segment twice in a row
    if (i.glest && senaste.slice(0, i.glest).includes(namn)) return false;  // nor too close to its last time
    if (i.namn && !namngivna) return false;
    if (i.ejBeslut && beslut) return false;
    if (i.lang && kort) return false;
    if (i.minst && senaste.length < i.minst) return false;
    return true;
  };
  let val = Object.entries(INSLAG).filter(ok);
  if (kort) val = val.filter(([n]) => n === 'kommentar' || n === 'fundering' || n === 'kuriosa');
  if (!val.length) val = [['fundering', INSLAG.fundering]];
  const vikt = ([namn, i]) => i.vikt * (oppen && namn === 'historia' ? 3 : 1);
  let r = random() * val.reduce((s, v) => s + vikt(v), 0), vald = val.at(-1);
  for (const v of val) if ((r -= vikt(v)) < 0) { vald = v; break; }
  return { inslag: vald[0], ord: kort ? Math.min(11, vald[1].ord) : vald[1].ord };
}

/** ms of quiet after a line before her next one starts: a breath, not a silence. */
export const paus = (random = Math.random) => Math.round(1500 + random() * 3000);

/** About how long a line of that many words takes her to say (ms), for fitting it before a throw or a deal. */
export const taltid = (ord) => Math.round(ord / 2.6 * 1000 + 600);
