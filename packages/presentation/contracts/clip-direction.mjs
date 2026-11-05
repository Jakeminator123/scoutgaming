// Styrning efter beskrivning: the words Admin, Adminroboten and later OpenClaw
// use for a clip, mapped only to facts the clip map already stores (körregel,
// klippets fack, uppmätt längd, sparad beskrivning och klippnamn). Read-only and
// advisory: a match never binds, publishes or plays a clip. A filename, media
// version or dealer slug is never a source of meaning. Browser- and server-safe.

// A tag is a stored fact in plain words. `words` are what a person may write.
export const CLIP_DIRECTION_TAGS = Object.freeze([
  { tag: 'grundloop', label: 'Grundloop', fact: 'Basklippet i dealerns vila.', words: ['grundloop', 'basloop', 'basklipp'] },
  { tag: 'standard', label: 'Standard', fact: 'Facket standardval i utkastet.', words: ['standard', 'standardklipp', 'vanlig', 'vanliga'] },
  { tag: 'variant', label: 'Variant', fact: 'Ett alternativ utöver facket standard.', words: ['variant', 'varianter', 'alternativ', 'variation'] },
  { tag: 'lugn', label: 'Lugn', fact: 'Körregeln markerar klippet som lugnt.', words: ['lugn', 'lugna', 'lugnt', 'stilla', 'calm'] },
  { tag: 'huvudrörelse', label: 'Huvudrörelse', fact: 'Körregeln markerar en huvudrörelse.', words: ['huvudrörelse', 'huvudrörelser', 'huvud', 'blick', 'blickar'] },
  { tag: 'insatser', label: 'Under insatser', fact: 'Körregeln spelar klippet medan insatser läggs.', words: ['insats', 'insatser', 'insatsfasen'] },
  { tag: 'beslut', label: 'Spelarens beslut', fact: 'Körregeln spelar klippet medan spelaren beslutar.', words: ['beslut', 'beslutet', 'tur', 'turen'] },
  { tag: 'knäppta händer', label: 'Knäppta händer', fact: 'Klippet börjar eller slutar med knäppta händer.', words: ['knäppta', 'knäppt', 'clasped'] },
  { tag: 'openclaw', label: 'OpenClaw får föreslå', fact: 'OpenClaw får föreslå klippet bland tillåtna alternativ.', words: ['openclaw', 'ai'] },
  { tag: 'regel', label: 'Regel', fact: 'Klippet kan väljas av en regel.', words: ['regel', 'regler', 'regelstyrd'] },
  { tag: 'slump', label: 'Slump', fact: 'Klippet kan väljas av slumpen.', words: ['slump', 'slumpen', 'slumpvis'] },
  { tag: 'kortast', label: 'Kortast i facket', fact: 'Kortast uppmätta klipp bland klipp med samma fack och poser.', words: ['snabb', 'snabba', 'snabbt', 'snabbare', 'snabbast', 'kortare', 'kortast', 'kvick'] },
  { tag: 'längst', label: 'Längst i facket', fact: 'Längst uppmätta klipp bland klipp med samma fack och poser.', words: ['långsam', 'långsamma', 'långsamt', 'långsammare', 'längre', 'längst'] },
].map(row => Object.freeze({ ...row, words: Object.freeze(row.words) })));

// Klippkartans grupper (dealer-import-catalog DEALER_IMPORT_GROUPS) in everyday words.
export const CLIP_DIRECTION_GROUPS = Object.freeze({
  wait: Object.freeze(['vila', 'vilan', 'viloklipp', 'idle']),
  ready: Object.freeze(['sko', 'skon', 'redo', 'övergång']),
  players: Object.freeze(['giv', 'given', 'givning', 'ge', 'dela', 'delning', 'utdelning', 'spelarplats', 'plats']),
  dealer: Object.freeze(['giv', 'given', 'dealerkort', 'dolt', 'öppet', 'vänd', 'vända', 'vändning']),
  speech: Object.freeze(['tal', 'replik', 'repliker', 'fras', 'säger']),
  stage: Object.freeze(['entré', 'kommer', 'går', 'utgång']),
});

// A few everyday mood words widen a free-text search of saved descriptions and
// clip names. They never create a tag or claim that a clip shows the mood.
export const CLIP_DIRECTION_MOODS = Object.freeze({
  glad: Object.freeze(['glad', 'ler', 'leende', 'skratt', 'munter', 'gladlynt']),
  vänlig: Object.freeze(['vänlig', 'varm', 'hälsning', 'nick', 'nickar']),
});

const STOP = new Set(['en', 'ett', 'och', 'eller', 'med', 'som', 'vid', 'för', 'på', 'i', 'att', 'den', 'det', 'de', 'till', 'av', 'är', 'när',
  'lite', 'mer', 'mycket', 'gärna', 'vill', 'ha', 'jag', 'vi', 'klipp', 'klippet', 'klippen', 'nästa', 'kommande', 'dealer', 'dealern']);
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
const fold = value => typeof value === 'string' ? value.normalize('NFC').toLocaleLowerCase('sv') : '';
// Ids keep their dots, slashes and colons (a clip UUID, `deal.player.centre/box3`); words lose trailing punctuation.
export function clipDirectionTerms(text) {
  if (typeof text !== 'string' || text.length > 240 || CONTROL.test(text)) return [];
  return [...new Set(fold(text).split(/[^\p{L}\p{N}._:/-]+/u).map(term => term.replace(/^[._:/-]+|[._:/-]+$/g, ''))
    .filter(term => term.length >= 2 && !STOP.has(term)))].slice(0, 12);
}

const tagFor = term => CLIP_DIRECTION_TAGS.filter(row => row.words.includes(term) || row.tag === term).map(row => row.tag);
const groupsFor = term => Object.entries(CLIP_DIRECTION_GROUPS).filter(([, words]) => words.includes(term)).map(([id]) => id);
const wordsOf = row => fold([row.name, row.description, row.slotName, row.groupName].filter(value => typeof value === 'string').join(' '))
  .split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
function freeTextHit(words, term) {
  const wanted = CLIP_DIRECTION_MOODS[term] ?? [term];
  return term.length >= 3 && wanted.some(want => words.some(word => word.startsWith(want)));
}

/** Tags from stored facts only: idle rotation, körregel, selection methods and measured duration rank. */
export function clipDirectionTags({ standard = false, grundloop = false, variant = false, rotation = null, use = null, selection = null, durationRank = null } = {}) {
  const tags = [];
  if (grundloop) tags.push('grundloop');
  if (standard) tags.push('standard');
  if (variant) tags.push('variant');
  if (rotation?.calm === true) tags.push('lugn');
  if (rotation?.head === true) tags.push('huvudrörelse');
  if (rotation?.phase === 'bets') tags.push('insatser');
  if (rotation?.phase === 'decide') tags.push('beslut');
  if (rotation?.from === 'clasped' || rotation?.to === 'clasped') tags.push('knäppta händer');
  if (use === 'openclaw' || selection?.model === true) tags.push('openclaw');
  if (use === 'rules' || selection?.rules === true) tags.push('regel');
  if (selection?.random === true) tags.push('slump');
  if (durationRank === 'shortest') tags.push('kortast');
  if (durationRank === 'longest') tags.push('längst');
  return tags;
}

/** Shortest and longest measured clip within each group of comparable clips (same dealer, slot and poses). */
export function clipDurationRanks(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!Number.isFinite(row.durationMs) || row.durationMs <= 0 || row.archived) continue;
    const key = JSON.stringify([row.dealerId, row.slot, row.pose?.start ?? null, row.pose?.end ?? null]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const ranks = new Map();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const ordered = [...members].sort((a, b) => a.durationMs - b.durationMs || String(a.id).localeCompare(String(b.id)));
    if (ordered[0].durationMs === ordered.at(-1).durationMs) continue;
    ranks.set(ordered[0].id, 'shortest'); ranks.set(ordered.at(-1).id, 'longest');
  }
  return ranks;
}

/**
 * Ranks clip-map rows for a description such as "lugn", "glad" or "snabb giv".
 * Every term must be explained by a tag, the clip map group or saved text; terms
 * that explain no row are returned as unmatched so nobody guesses. dealerIds
 * narrows to those dealers when a term is a dealer id or name.
 */
export function matchClipDirection(rows, text, { dealers = [] } = {}) {
  const terms = clipDirectionTerms(text);
  const dealerIds = new Set(dealers.filter(dealer => terms.includes(fold(dealer.id)) || terms.includes(fold(dealer.label))).map(dealer => dealer.id));
  const named = new Set(dealers.flatMap(dealer => dealerIds.has(dealer.id) ? [fold(dealer.id), fold(dealer.label)] : []));
  const wanted = terms.filter(term => !named.has(term));
  const pool = rows.filter(row => !dealerIds.size || dealerIds.has(row.dealerId));
  const hits = new Map();
  for (const row of pool) {
    const words = wordsOf(row), matched = [], ids = new Set([row.id, row.slot, row.variantId].filter(value => typeof value === 'string').map(fold));
    for (const term of wanted) {
      if (ids.has(term)) { matched.push({ term, by: 'id', value: term }); continue; }
      const tags = tagFor(term).filter(tag => row.tags?.includes(tag));
      if (tags.length) { matched.push({ term, by: 'tag', value: tags[0] }); continue; }
      if (groupsFor(term).includes(row.group)) { matched.push({ term, by: 'group', value: row.group }); continue; }
      if (freeTextHit(words, term)) matched.push({ term, by: 'text', value: term });
    }
    // A stored fact (id, tag, clip map group) outweighs a word in a name or description.
    if (matched.length || !wanted.length) hits.set(row.id, { row, score: matched.reduce((sum, hit) => sum + (hit.by === 'text' ? 1 : 2), 0), matched });
  }
  const explained = new Set([...hits.values()].flatMap(hit => hit.matched.map(row => row.term)));
  const matches = [...hits.values()].sort((a, b) => b.score - a.score || String(a.row.dealerId).localeCompare(String(b.row.dealerId))
    || String(a.row.slot).localeCompare(String(b.row.slot)) || String(a.row.name).localeCompare(String(b.row.name), 'sv') || String(a.row.id).localeCompare(String(b.row.id)));
  return { terms: wanted, dealerIds: [...dealerIds].sort(), unmatched: wanted.filter(term => !explained.has(term)), matches };
}
