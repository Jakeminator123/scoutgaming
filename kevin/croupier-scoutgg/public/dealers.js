import { isHead } from './idle-chain.js';
import { PAOW_FACE_TRACKS } from './dealer-card-tracks-paow.js';
import { ASTRID2_FACE_TRACKS } from './dealer-card-tracks-astrid2.js';
import { SKORPION_FACE_TRACKS } from './dealer-card-tracks-skorpion.js';

// How flat a card lies on the table of a dealer whose cards the game draws (dealer.feltDepth: its height on screen as a
// share of its real height). Kevin 23 Nov ("så korten sitter perfekt i bordet ... matchar perfekt", his screenshot 15.21.04
// measured card by card): a straight card on his example is 1.37 times as wide as it is high (146 x 105 and 136 x 100 px);
// ours of 78 x 106 lying .625 deep was 1.18, visibly less flat. At .535 all six of his cards have our proportions, the
// leaning ones too (their long sides .78-.94 of their short ones). It was .625 since 21 Nov, the chips' own ellipse.
const FLAT = .535;

// How flat a card lies on the table of a dealer whose cards the game draws (dealer.feltDepth: its height on screen as a
// share of its real height). Kevin 23 Nov ("så korten sitter perfekt i bordet ... matchar perfekt", his screenshot 15.21.04
// measured card by card): a straight card on his example is 1.37 times as wide as it is high (146 x 105 and 136 x 100 px);
// ours of 78 x 106 lying .625 deep was 1.18, visibly less flat. At .535 all six of his cards have our proportions, the
// leaning ones too (their long sides .78-.94 of their short ones). It was .625 since 21 Nov, the chips' own ellipse.
const FLAT = .535;

// Dealer picker. Emil 10 Nov: the game has two dealers, Astrid (astrid2, the default) and Paow, keyed into the rooms.
// The classic Astrid (her filmed clips in media/deal/, media/idle/, media/repliker/) is no longer a dealer: her deal
// takes and lines stay only as the engine's catalogue (manifest.json), mapped to the chosen dealer's own takes. Dragan,
// Mårten and Adebayor are in the git tag arkiv/blackjack-alla-dealers-2026-11-10. The choice is per viewer and never
// changes the round, the shoe or what other players see.
//
// Paow and Astrid 2.0 are READY-pose dealers (H3's KLARA plates, 2026-10-07): they rest in VILA,
// lift a hand onto the card in the shoe (REDO) and deal from there, one short take per card.
// The shared table schedules one take per step, so each take exists in four variants and the
// client picks by where the step sits in a run of deals (readyVariant below):
//   pos4.mp4 REDO -> card   pos4-i.mp4 VILA -> in -> card   pos4-u.mp4 card -> ut -> VILA   pos4-iu.mp4 both
// Built by croupier-dealer-dragge/build_ready_dealer.py (meta.json next to the clips).
// Media is cached for a day (server.mjs), so rebuilt files get a new version here.
const V = '?v=20261119b';   // bumped 19 Nov (b): skorpion idles re-composited (motion over static hands, no hallucinated cards); (a) deal clips with head movement; bumped 23 Oct: Kevin's rejected idles left the rotation (dealers.js changes for every phone); bumped 21 Oct: huvud/huvudb were re-rendered under the same names, and the new takes arrived; a phone with a day-old cache fetches them anew

// Frame of the deal take (without the in-transition) from which the filmed card no longer moves (its planar track,
// review/2026-10-10-card-tracking); until then the game's card follows the track, from there it rests on its seat.
// 'in' = frames the in-transition adds in front of a -i variant.
// 'card' = the size (px) their prop card rests at: the game draws its cards at that size for them.
const PAOW_READY = { in: 21, land: { 1: 28, 2: 33, 3: 27, 4: 27, 5: 26, 6: 27, 7: 28, dealer: 37, hole: 29, flip: 31, '1v': 34, '2v': 33, '3v': 31, '4v': 37, '5v': 31, '6v': 31, '7v': 34, dealerv: 23 }, card: [78, 106], restStart: ['flip'], restEnd: ['hole', 'flip'], kik: 39 };   // restStart/restEnd: meta.json's (clipTiers)
// Astrid 2.0 (Emil 13 Oct): Astrid on Paow's green plate, H3 takes with the one-hand technique for 5-7 and the dealer
// (KLARA_ASTRID, metodik/videoklipp/skript/greenscreen/bygg-spelklipp.py). land = build-tracks.py's printout.
// Kevin 28 Oct: Adebayor (QTech's ambassador), built live from Klippstudion on this machine (verktyg/adebayor-live.mjs) and
// listed only where the server names him in LOCAL_DEALERS (/local-dealers.js), never prod or staging. His takes go from
// rest to rest with the card left on the box; the landing frames are Dragan's (same plate) until Spel-QA measures his.
const ADEBAYOR_READY = { in: 0, land: { 1: 29, 2: 27, 3: 27, 4: 24, 5: 26, 6: 27, 7: 33, dealer: 35, hole: 27, flip: 23, ...(globalThis.LOCAL_DEALERS_LAND ?? {}) }, card: [78, 106] };   // the live build's landing frames (/local-dealers.js) win
const SKORPION_READY = { in: 39, land: { 1: 25, 2: 23, 3: 27, 4: 24, 5: 26, 6: 23, 7: 24, dealer: 22, hole: 22, flip: 22 }, card: [79, 106] };   // Skorpion (lokal, Mac 2): H3-utdelningar, landningsrutor från build-skorpion-tracks.py 19/11
const ASTRID2_READY = { in: 24, land: { 1: 27, 2: 31, 3: 28, 4: 27, 5: 26, 6: 26, 7: 23, dealer: 24, hole: 37, flip: 25, '1v': 26, '2v': 26, '3v': 23, '4v': 24, '5v': 25, '6v': 23, '7v': 22, dealerv: 37 }, card: [79, 106], restStart: ['flip'], restEnd: ['hole', 'flip'], kik: 39 };   // kik: frames of her check of the hole card (meta.json, SV2-950)
// Emil 11 Nov (idle-v3): every idle of Astrid and Paow is new, made with MiniMax H3 from her rest image to her rest image
// (FL2V, only a box round the dealer is generated and set back into the untouched VILA, so the green and the shoe never
// move; metodik/videoklipp/IDLE-H3.md) and chosen by Emil one by one into the three ways the game plays idles. The old
// ones are kept in the tag arkiv/idle-fore-v3-2026-11-11. Both dealers have the same structure:
//   vanta*  1 s pieces (22 frames) while the player decides (fas decide, shared-table.mjs: only takes of <= 26 frames
//           play there, at every tempo, so a hit starts within a second): mostly nearly still (vantastilla), a quick
//           blink (vantablink), a small breath or finger move (vantaror). Laid in a chain, so the still ones weigh most.
//   lugn*   calm, head still: between rounds and the only takes under her talk (calmTalk, the mouth goes on them)
//   huvud*  a tilt of the head, a turn in the chair, a glance: between rounds only, a fifth of the weight (headMovesRarely),
//           never two close together (idle-chain.js), never under her talk and never in the wait for a decision
// [name, frames]: the frames are the files' (24 fps), the server reads them again from the files.
const V3 = '?v=20261111a';   // also her mouth places (lapprutor.json): the new avatar's pool, so a cached old file never pairs with it
const IDLE_V3 = {
  astrid2: {
    vanta: [['vantastilla1', 22], ['vantastilla2', 22], ['vantastilla3', 22], ['vantastilla4', 22], ['vantastilla5', 22],
      ['vantablink1', 22], ['vantablink2', 22], ['vantablink3', 22],
      ['vantaror1', 22], ['vantaror2', 22], ['vantaror3', 22], ['vantaror4', 22], ['vantaror5', 22], ['vantaror6', 22], ['vantaror7', 22]],
    lugn: [['lugn1', 22], ['lugn2', 22], ['lugn3', 22], ['lugn4', 22], ['lugn5', 22], ['lugn6', 107], ['lugn7', 107], ['lugn8', 22]],
    huvud: [['huvud1', 22], ['huvud2', 27], ['huvud3', 31], ['huvud4', 107], ['huvud5', 107], ['huvud6', 107]],
  },
  paow: {
    vanta: [['vantastilla1', 22], ['vantastilla2', 22], ['vantastilla3', 22], ['vantastilla4', 22], ['vantastilla5', 22],
      ['vantablink1', 22], ['vantablink2', 22], ['vantablink3', 22],
      ['vantaror1', 22], ['vantaror2', 22], ['vantaror3', 22], ['vantaror4', 22]],
    lugn: [['lugn1', 22], ['lugn2', 22], ['lugn3', 22], ['lugn4', 107], ['lugn5', 107], ['lugn6', 107], ['lugn7', 107], ['lugn8', 32]],
    huvud: [['huvud1', 22], ['huvud2', 29], ['huvud3', 22], ['huvud4', 107], ['huvud5', 107], ['huvud6', 107]],
  },
};
// weights: in the wait the nearly still pieces most, then the small moves, the blink least (one now and then)
const VANTA_WEIGHT = { vantastilla: 4, vantaror: 2, vantablink: 2 };
const LUGN_WEIGHT = 6, HUVUD_WEIGHT = 6;
// The local dealers (Adebayor, Skorpion and the Klippstudio banks: LOCAL_DEALERS, this machine only) keep the H3 idle
// helpers (Kevin 21-23 Oct): the calm takes for the wait, the rest-to-rest takes and the weight of the new ones.
const CALM_IDLE = /^(andas|andasb|djupandetag|fingrar|axlar|rakrygg|vikt|lugnandetag|hand)/;
const calmIdle = id => CALM_IDLE.test(id);
const H3_IDLES = [['andas', 20, 'andas lugnt'], ['andasb', 20, 'andas lugnt'], ['djupandetag', 8, 'ett djupare andetag'],
  ['blickvanster', 6, 'blicken mot spelarna till vänster'], ['blickhoger', 4, 'blicken mot spelarna till höger'],
  ['blickhogerb', 4, 'blicken mot spelarna till höger'], ['huvud', 3, 'lutar huvudet lite'], ['huvudb', 3, 'lutar huvudet lite'],
  ['fingrar', 4, 'fingrarna rör sig lätt']];
const NEW_IDLE_WEIGHT = 6;
const extraIdles = (id, list) => list.map(([k, beskrivning]) => ({ id: k, url: `/media/dealers/${id}/v2/${k}.mp4${V}`, vikt: NEW_IDLE_WEIGHT, beskrivning, dur: 1.625, calm: calmIdle(k) }));
const h3IdlesFor = (id, dir = 'idle-v2', dur = 3.04, only = null) => H3_IDLES.filter(([k]) => !only || only.includes(k)).map(([k, vikt, beskrivning]) => ({ id: k, url: `/media/dealers/${id}/${dir}/${k}.mp4${V}`, vikt, beskrivning, dur, calm: calmIdle(k) }));
// Kevin 23 Oct: "his head is moving too much": the head takes (idle-chain.js isHead: huvud*, turns, glances, nods) are weighted
// down to a fifth of a dealer's idle weight, so the calm ones dominate; idle-chain.js keeps two head takes at least four
// apart and never in a row. The other takes keep their weights.
const HEAD_SHARE = .2;
const headMovesRarely = idles => {
  const rest = idles.filter(i => !isHead(i.id)).reduce((n, i) => n + i.vikt, 0), head = idles.filter(i => isHead(i.id)).reduce((n, i) => n + i.vikt, 0);
  if (!rest || !head) return idles;
  const k = rest * HEAD_SHARE / (1 - HEAD_SHARE) / head;
  return idles.map(i => !isHead(i.id) ? i : { ...i, head: true, vikt: Math.round(i.vikt * k * 1000) / 1000 });
};
const v3Idles = id => {
  const s = IDLE_V3[id], take = (k, frames, more) => ({ id: k, url: `/media/dealers/${id}/idle-v2/${k}.mp4${V3}`, dur: frames / 24, calm: true, ...more });
  const between = [...s.lugn.map(([k, n]) => take(k, n, { vikt: LUGN_WEIGHT })), ...s.huvud.map(([k, n]) => take(k, n, { vikt: HUVUD_WEIGHT }))];
  return headMovesRarely(between).concat(s.vanta.map(([k, n]) => take(k, n, { vikt: VANTA_WEIGHT[k.replace(/\d+$/, '')], fas: 'decide' })));
};
const ASTRID2_IDLES = v3Idles('astrid2');
const PAOW_IDLES = v3Idles('paow');

// serverGreets (Kevin 23 Oct): the server greets the player by nickname in this dealer's own voice (server.mjs welcomeGuest,
// over his idle takes when the lip-sync worker is warm), so the recorded greet_guest without a name is not played as well:
// the two met at the table at once. Astrid 2.0 too (e2e 23 Oct: she greeted twice within 0.3 s), and Mårten (Kevin 23 Oct:
// the server plays his own recorded greeting at once, he has no moving lip sync).
export const DEALERS = {
  // Paow speaks with her cloned voice (ElevenLabs: Swedish y1V84kz5yZKaet9DveFF, Kevin 12 Nov; English WZVEBKUreb9jAKojf0QF, her
  // previous voice, Kevin 17 Nov), lip-synced on her own endpoint.
  // Her hole card (Emil, 9 Oct) is filmed face down and ends at rest; her turn of it is filmed too (rest to rest).
  paow: { id: 'paow', name: 'Paow', still: '/media/dealers/rooms-v2/darkhall.webp' + V, face: '/media/dealers/faces/paow.jpg' + V,
    keyed: { still: '/media/dealers/paow/v2/vila.webp' + V }, layerScale: 1, ready: PAOW_READY,
    feltDepth: FLAT, cardScale: 1.2,   // Kevin 21 Nov: her cards lie flat like the chips, turned toward her, a little bigger (as Skorpion's)
    clips: '/media/dealers/paow/v2/', land: PAOW_READY.land, lines: ['sv', 'en'], linesDir: '/media/dealers/paow/repliker/', linesV: '?v=20261125', idles: PAOW_IDLES, handMatte: false, faceTracks: PAOW_FACE_TRACKS, serverGreets: true,
    // Emil 11 Nov: under her talk only her calm takes (lugn*), the head and the wait pieces never, like Astrid
    calmTalk: true,
    // Emil 11 Nov: her calls ("Too many", "21", "Blackjack") as Astrid's: the page plays the shared chat's rules for her
    // too (sharedChat, she is in the server's CHAT_DEALERS since 10 Nov): her voice never without her mouth (mouthFirst: a
    // call whose mouth is not here in time is shown, not heard; her calls are kept and warmed so it is), no still before or
    // after her talk (the talk holds her idles itself), her idles again once a round is paid out, the wait pieces on until
    // the hit's take, and the slow-internet levels for her mouth and voice
    sharedChat: true,
    // Emil 10 Nov: Paow deals at the table's tempo too (Normal 1.5x, Fast 2x), like Astrid: her hit takes loaded before the
    // table opens, and her mouth places (lapprutor.json from her avatar paow, metodik lapprutor.py) for the lip sync
    preloadHits: true, lipPlaces: '/media/dealers/paow/lapprutor.json' + V3 },
  // sharedChat (Emil 6 Nov): the roulette's shared chat and her own talk at the table (server/blackjack-bordchatt.mjs,
  // blackjack-prat.mjs), the GPU only for active players (app.js); calmTalk: under her talk only takes that keep her head still
  // Astrid 2.0: Astrid as a keyed ready dealer, playing like Paow and Dragge. Her voice is the one her recorded lines have
  // (ElevenLabs Helena, d1PjUBrElTJTH5EkXPZp); her lines are those recordings on her rest image (the moving lip sync
  // draws her mouth). label = the name in the pickers; name stays Astrid, as she calls herself.
  astrid2: { id: 'astrid2', name: 'Astrid', label: 'Astrid', still: '/media/dealers/rooms-v2/darkhall.webp' + V, face: '/media/dealers/faces/astrid2.jpg?v=20261014',
    keyed: { still: '/media/dealers/astrid2/v2/vila.webp' + V }, layerScale: 1, ready: ASTRID2_READY,
    feltDepth: FLAT, cardScale: 1.2,   // Kevin 21 Nov: her cards lie flat like the chips, turned toward her, a little bigger (as Skorpion's)
    clips: '/media/dealers/astrid2/v2/', land: ASTRID2_READY.land, lines: ['en'], linesDir: '/media/dealers/astrid2/repliker/', linesV: '?v=20261125', idles: ASTRID2_IDLES, handMatte: false, faceTracks: ASTRID2_FACE_TRACKS, serverGreets: true, preloadHits: true, sharedChat: true, calmTalk: true, lipPlaces: '/media/dealers/astrid2/lapprutor.json' + V3 },
};

// his second idle set (RunpodMaster 29 Oct, rest to rest, locked first and last frame): calm breathing and shoulders, a look down and up, a blink, a nod, a glance at the shoe
// Kevin 29 Oct ('where is my idle clips'): at rest only the calm takes play, and 'andas' at weight 20 was almost all he did;
// his nine takes get even weights so every one shows (nerupp counts as calm: a quiet look down and up; nick is a nod, not calm)
// Kevin 29 Oct: not many head movements at rest, more hands: the hand and breathing takes carry the weight, the head takes
// (huvud, the glances, nick, nerupp) are rare and never calm
const ADEBAYOR_WEIGHTS = { fingrar: 12, andas: 10, lugnandetag: 8, djupandetag: 6, blickvanster: 1, blickhoger: 1, huvud: 1, nerupp: 1, nick: 1,
  handtrumma: 10, handflytt: 8, handgnid: 8 };   // the hand takes Spel-QA approved (pass 11)
const adebayorWeights = idles => idles.map(i => ({ ...i, vikt: ADEBAYOR_WEIGHTS[i.id] ?? i.vikt }));
const ADEBAYOR_NEW_IDLES = [['lugnandetag', 'andas lugnt'], ['nerupp', 'ser ner och upp igen'], ['nick', 'nickar lätt'],
  ['handtrumma', 'fingrarna trummar lätt'], ['handflytt', 'händerna flyttas lite'], ['handgnid', 'tummen gnider pekfingret']];   // handknapp, handlyft, handstryk out (Spel-QA 29 Oct)
// only the takes the live build has made (/local-dealers.js from v2/meta.json); a listed clip that does not exist would stall the preload
const adebayorBuilt = idles => (globalThis.LOCAL_DEALERS_IDLES ? idles.filter(i => globalThis.LOCAL_DEALERS_IDLES.includes(i.id)) : idles);   // axlar, blinkhuvud, blickskon out (Spel-QA 29 Oct: the smile grows to a grin, teeth show, a big turn down)
if (globalThis.LOCAL_DEALERS?.includes('adebayor')) DEALERS.adebayor = { id: 'adebayor', name: 'Adebayor', label: 'Adebayor (lokal)', still: '/media/dealers/rooms-v2/darkhall.png' + V, face: '/media/dealers/faces/adebayor.jpg' + V,
  keyed: { still: '/media/dealers/adebayor/v2/vila.png?v=' + (globalThis.LOCAL_DEALERS_V ?? 0) }, layerScale: 1, ready: ADEBAYOR_READY,
  clips: '/media/dealers/adebayor/v2/', land: ADEBAYOR_READY.land, /* no recorded lines: Astrid's are skipped (unusedLine); his voice is TTS over the moving lip sync */ idles: headMovesRarely(adebayorWeights(adebayorBuilt([...h3IdlesFor('adebayor', 'v2', 1.625, ['andas', 'blickhoger', 'blickvanster', 'djupandetag', 'fingrar', 'huvud']), ...extraIdles('adebayor', ADEBAYOR_NEW_IDLES)]))), handMatte: false, serverGreets: true };   // the server greets his players by name over his idle chain, like Paow and Dragan

// Kevin 19 Nov: Skorpion's idle clips are managed live in the local Klippstudio app (Ta bort/Lägg till): the server scans
// v2/ for present idle clips (not in v2/_disabled/) and injects their keys as globalThis.SKORPION_IDLES, so removing a clip
// in the app drops its idle on the next page load — no code change, no restart. Empty/undefined -> he rests on the still.
const skorpionIdles = () => headMovesRarely(h3IdlesFor('skorpion', 'v2', 1.625, globalThis.SKORPION_IDLES ?? []));
// Kevin 19 Nov: Skorpion (lokal, Mac 2), curly-haired goalkeeper dealer — H3 deal clips with head movement; idles app-managed. Listed only when LOCAL_DEALERS names him; never prod or staging.
if (globalThis.LOCAL_DEALERS?.includes('skorpion')) DEALERS.skorpion = { id: 'skorpion', name: 'Skorpion', label: 'Skorpion (lokal)', still: '/media/dealers/rooms-v2/darkhall.png' + V, face: '/media/dealers/skorpion/v2/vila.png' + V,
  // mint (Kevin 20 Nov): his sleeve stripes and shirt triangles are mint green; the key keeps them in his arms and chest
  // (source px, above the rail at 735), not past the shoe's corner (x > 800, y > 612)
  keyed: { still: '/media/dealers/skorpion/v2/vila.png?v=' + (globalThis.LOCAL_DEALERS_V ?? 0), mint: { rect: [0, 330, 1080, 735], cut: [800, 612] } }, layerScale: 1, ready: SKORPION_READY,
  clips: '/media/dealers/skorpion/v2/', land: SKORPION_READY.land, idles: skorpionIdles(), handMatte: false, faceTracks: SKORPION_FACE_TRACKS, serverGreets: false,
  feltDepth: FLAT, cardScale: 1.2 };   // Kevin 21 Nov: his cards lie flat on the table like the chips, a little bigger (card-table-layout.js)
// Kevin 20 Nov: dealers built live in Klippstudio from the clips chosen in each bank (build-bank-dealer.py writes live-<stamp>/ and
// /local-dealers.js says which, so a new choice is a new URL). Nothing chosen yet: flat green clips and still, the table stays empty.
// Kevin 21 Nov ("more handmovements clips"): their hand takes beside H3_IDLES, calm like fingrar, weighted like new idles
const HAND_IDLES = { handflator: 'visar handflatorna', handknack: 'knackar lätt med fingret', handknapp: 'knäpper händerna',
  handbjud: 'bjuder in spelarna med handen', handgnid: 'gnider händerna lugnt' };
const liveHandIdles = (dir, have) => have.filter(k => HAND_IDLES[k])
  .map(k => ({ id: k, url: `${dir}${k}.mp4`, vikt: NEW_IDLE_WEIGHT, beskrivning: HAND_IDLES[k], dur: 1.625, calm: calmIdle(k) }));
// Kevin 23 Nov ("we need paows iddle clips as well"): a build with Paow's set of resting clips under her names (live.sets, from
// the build's meta.json) plays them as hers are played (v3Idles): vanta* in the wait for a decision, lugn* and huvud* between
// rounds, the head rarely. His older rest-to-rest takes stay beside them.
const liveSetIdles = (dir, sets) => {
  const take = (k, frames, more) => ({ id: k, url: `${dir}${k}.mp4`, dur: frames / 24, calm: true, ...more });
  const between = [...(sets.lugn ?? []).map(([k, n]) => take(k, n, { vikt: LUGN_WEIGHT })), ...(sets.huvud ?? []).map(([k, n]) => take(k, n, { vikt: HUVUD_WEIGHT }))];
  return between.concat((sets.vanta ?? []).map(([k, n]) => take(k, n, { vikt: VANTA_WEIGHT[k.replace(/\d+$/, '')] ?? 2, fas: 'decide' })));
};
// Kevin 23 Nov: 'skorpionlive' is the new Skorpion at the live-casino camera (his portrait stills of 19:03, the game's own card
// spots). His build carries his own table picture (live.plate): the page shows it behind him instead of a room, and nothing of
// him is cut at a room's rail. His hole card ends at rest and his turn of it goes rest to rest, as Paow's (live.restEnd/Start).
for (const [id, name] of [['skorpionbetsson', 'Skorpion Betsson'], ['betssondam', 'Betsson-dam'], ['skorpionlive', 'Skorpion Live']]) {
  const live = globalThis.LOCAL_LIVE?.[id];
  if (!globalThis.LOCAL_DEALERS?.includes(id) || !live) continue;
  const dir = `/media/dealers/${id}/${live.dir}/`, land = { ...SKORPION_READY.land, ...(live.land ?? {}) };
  // Kevin 24 Nov ("really a opensource tool made for this"): the build keyed by CorridorKey (script/ck_key.py: ck/, every clip
  // and the rest still with their own matte, server/local-dealers.mjs live.ck) plays from there, unkeyed by the page
  // (dealer-layer.js packed); ?ck=0 plays the green clips and keys them here as before.
  const ck = !!live.ck && !/[?&]ck=0\b/.test(globalThis.location?.search ?? ''), clipDir = ck ? `${dir}ck/` : dir;
  const plate = live.plate ? `${dir}plate.png?v=${live.v}` : null;
  const rest = { ...(live.restStart?.length ? { restStart: live.restStart } : {}), ...(live.restEnd?.length ? { restEnd: live.restEnd } : {}) };
  // his table in layers (live.table: rooms of his own and the felt's colour chosen in the game or in Klippstudio's Bord panel);
  // own-table.js puts it together. Until it has, and where there are no layers, the one flat picture (plate) shows.
  const ownTable = plate && live.table ? { ownTable: { dir: `${dir}table/`, v: live.v, ...live.table } } : {};
  DEALERS[id] = { id, name, label: `${name} (lokal)`, still: plate ?? '/media/dealers/rooms-v2/darkhall.png' + V, ...(plate ? { plate } : {}), ...(plate && live.wide ? { plateWide: `${dir}plate-wide.jpg?v=${live.v}` } : {}), ...ownTable, face: `${dir}vila.png`,
    // Kevin 21 Nov: cut at the room's rail (y 714), their plates' table starts ~130 px lower (dealer-layer.js bodyCut)
    // Kevin 24 Nov ("his hair still has some green"): Skorpion Live's colours allow the strict despill (dealer-layer.js despillAvg)
    keyed: { still: ck ? `${clipDir}vila.png?v=${live.v}` : `${dir}vila.png`, ...(ck ? { packed: true } : {}), ...(plate ? (id === 'betssondam' && live.table?.railTop ? { bodyCut: live.table.railTop } : {}) : { bodyCut: 714 }),   // Kevin 24 Nov: her own table's rail lies where her filmed table hid her (row 714: live_table.py --rail), her jersey goes behind it ...(plate && live.table?.shade ? { shade: live.table.shade } : {}), ...(id === 'skorpionlive' ? { despill: 'avg' } : {}),
      // Kevin 24 Nov ("her arms are not fixed"): her jersey is red 4.4x its green with almost no blue, her skin 1.4x; from 2.3 the cut
      // at the room's rail takes 78 % of the jersey and under 1 % of her skin (the default 1.6 took 5 %: her forearms in tatters)
      ...(id === 'betssondam' ? { jersey: [2.3, 2.6, .14, .18] } : {}) }, layerScale: 1, ready: { in: live.in ?? 39, land, card: [79, 106], ...rest },
    ...(land['1v'] != null ? { preloadHits: true } : {}),   // he has the hit takes that end at rest on film: fetched before the table opens, as Paow's
    clips: clipDir, land, idles: headMovesRarely([...h3IdlesFor(id, ck ? `${live.dir}/ck` : live.dir, 1.625, live.idles ?? []), ...liveHandIdles(clipDir, live.idles ?? []), ...(live.sets ? liveSetIdles(clipDir, live.sets) : [])]), handMatte: false, serverGreets: false,
    // Kevin 24 Nov ("the motion tracking is off the mouth is jumping again"): under their talk only calm takes, as Paow's
    // (calmTalk: no head moves, no second-long wait pieces). Without it the chain under her answer cut to a new piece every
    // second (vantaror, vantastilla, vantablink...) and the mouth jumped with every cut
    calmTalk: true,
    // Kevin 24 Nov 09:30 ("she dosent talk i hear"): the table's calls in the dealer's own voice, as Paow's (server/local-dealers.mjs lines)
    ...(live.lines?.length ? { lines: live.lines, linesDir: `/media/dealers/${id}/repliker/`, linesV: `?v=${live.linesV}` } : {}),
    // Kevin 21 Nov: the real card follows his card and lies where he put it (tracks of the chosen deal takes, like Skorpion's)
    // Kevin 24 Nov 09:25 ("cards are to small and they have frames where they look so wierd"): bigger, and plain white paper
    // without the grey outline (game-cards.js cardStyle 'clean'); the scale is the same in his hand and on the table
    ...(live.tracks ? { faceTracks: live.tracks } : {}), feltDepth: FLAT, cardScale: 1.45, cardStyle: 'clean' };   // flat on the table like the chips
}

function pick() {
  try {
    const q = new URLSearchParams(globalThis.location?.search ?? '');
    const ok = id => !!DEALERS[id];
    const unretired = id => (id && DEALERS[id] ? id : RETIRED[id] ?? id);   // a dealer this machine lists (LOCAL_DEALERS) is not retired here
    const asked = unretired(q.get('dealer'));
    if (asked && ok(asked)) { globalThis.localStorage?.setItem('dealer', asked); return asked; }
    const saved = unretired(globalThis.localStorage?.getItem('dealer'));
    return ok(saved) ? saved : 'astrid2';
  } catch { return 'astrid2'; }
}
// a link or a saved choice of a dealer no longer in the game (server/studio-tables.mjs RETIRED_DEALERS)
const RETIRED = { marten: 'paow', dragge: 'paow', astrid: 'astrid2', adebayor: 'astrid2' };

// Klippstudio (Kevin 22 Nov: "markera och ta mig till klippet ... kan ta bort och lägg till", "motion tracking av/på"): idle
// clips taken out of play and card tracks switched off there (media/dealers/klippstudio-av.json, via /local-dealers.js).
// A dealer always keeps at least one idle; a switched-off track lays that card the static way (no following the hand).
{
  const ks = globalThis.KS_OFF ?? {};
  for (const [id, off] of Object.entries(ks.idles ?? {})) {
    const d = DEALERS[id]; if (!d || !Array.isArray(d.idles) || !off?.length) continue;
    const gone = new Set(off.map(p => `/media/dealers/${id}/${p}`));
    const keep = d.idles.filter(i => !gone.has(String(i?.url ?? '').split('?')[0]));
    if (keep.length) d.idles = keep;
  }
  for (const [id, tracks] of Object.entries(ks.tracks ?? {})) {
    const d = DEALERS[id]; if (!d?.faceTracks || !tracks?.length) continue;
    d.faceTracks = Object.fromEntries(Object.entries(d.faceTracks).filter(([k]) => !tracks.includes(k)));
  }
}
export const dealer = DEALERS[pick()];
export const isAlternative = dealer.id !== 'astrid';

// Emil's deal clip URL -> the same take for the chosen dealer (in the run variant, for a ready dealer).
export function dealerClipUrl(url, variant = '') {
  if (!isAlternative || !url) return url;
  const m = /\/media\/deal\/([a-z0-9]+)\.mp4/.exec(url);
  return m ? `${dealer.clips}${m[1]}${dealer.ready && variant ? '-' + variant : ''}.mp4${V}` : url;
}

// Every run variant of one of a ready dealer's takes (any other URL passes through), for the preloader.
export function dealerClipVariants(url) {
  const m = dealer.ready && url?.startsWith(dealer.clips) ? /\/([a-z0-9]+)\.mp4/.exec(url) : null;
  // Emil 28 Oct: a dealer with preloadHits also has his hit takes (-v, -iv: the card that ends at rest) loaded before the
  // table opens: fetched when the plan came, a hit on a slow line waited for them (0.7 s lead, 1.3-1.9 MB at crf 16)
  const hits = dealer.preloadHits && m && dealer.ready.land?.[`${m[1].replace(/^pos/, '')}v`] != null ? ['v', 'iv'] : [];
  return m ? ['', 'i', 'u', 'iu', ...hits].map(v => `${dealer.clips}${m[1]}${v ? '-' + v : ''}.mp4${V}`) : [url];
}

// Emil 12 Nov ("it must flow on a worse line too"): which of a take's files a table needs, and when. Every run variant of
// every take was fetched before the Deal button opened (13 MB for one seat in H.264; at 3 Mbit/s the last clip was down
// after 87 s). But on a table that times its deals on his takes (a studio table: the server names each step's variant,
// server/shared-table.mjs readyTimeline) only some of them can ever be named:
//   a take starts '' (joined to the card before) or 'i' (from rest); a take filmed from rest (flip) only ''
//   it ends '' (joined to the next card), or at rest: 'v' where he has that take (every seat and his own card), else 'u';
//   a take that ends at rest on film (hole, flip) only ''
// so pos3-u and pos3-iu, hole-u, flip-i ... are never played there. And of those that are, the first cards of a round
// only use the ones that end joined ('' and 'i': the run ends on the hole card); the ones that end at rest are a hit or
// the dealer drawing, seconds later.
//   first: what must be down before a round can start (the Deal button waits for these)
//   next:  right after, in the background, in this order (a hit, his turn of the hole card, his own draw; the lines)
//   rest:  never named on such a table: not fetched (the preview's event buttons fetch theirs when pressed)
// On any other table (the server does not name variants: every card is the whole move, -iu) everything is first, as before.
export function clipTiers(url, timed = Boolean(tableDealer), d = dealer) {
  const m = d.ready && url?.startsWith(d.clips) ? /\/([a-z0-9]+)\.mp4/.exec(url) : null;
  if (!m) return /goodluck/.test(url ?? '') || !timed ? { first: [url], next: [], rest: [] } : { first: [], next: [url], rest: [] };
  const take = m[1].replace(/^pos/, ''), q = url.slice(url.indexOf('.mp4') + 4), file = v => `${d.clips}${m[1]}${v ? '-' + v : ''}.mp4${q}`;
  // SV2-950: her check of the hole card is one file, rest to rest, and comes after the round's first cards
  if (take === 'kik') return timed ? { first: [], next: [file('')], rest: [] } : { first: [file('')], next: [], rest: [] };
  const every = ['', 'i', 'u', 'iu', ...(d.ready.land?.[`${take}v`] != null ? ['v', 'iv'] : [])];
  if (!timed) return { first: every.map(file), next: [], rest: [] };
  const starts = (d.ready.restStart ?? []).includes(take) ? [''] : ['', 'i'];
  const ends = (d.ready.restEnd ?? []).includes(take) ? [] : starts.map(s => s + (d.ready.land?.[`${take}v`] != null ? 'v' : 'u'));
  // his turn of the hole card comes after the players' decisions: never among a round's first cards
  const first = take === 'flip' ? [] : starts, next = take === 'flip' ? starts : ends;
  return { first: first.map(file), next: next.map(file), rest: every.filter(v => !first.includes(v) && !next.includes(v)).map(file) };
}

// Which variant a ready dealer plays for a plan step: 'i' when the step opens a run of deals
// (he lifts his hand to the shoe first), 'u' when it closes one (he puts it back to rest).
const dealing = s => s && s.clip && (s.kind === 'deal' || s.kind === 'reveal');
// On his own studio table the server times the run on his takes and names each step's variant (the cards
// join REDO to REDO). Elsewhere the slots are timed on Astrid's filmed deals (2.7-3.5 s), so every card is
// the whole move (-iu: rest, shoe, card, rest) stretched to its slot; a joined take would leave him frozen.
export function readyVariant(plan, step) {
  if (!dealer.ready || !dealing(step)) return '';
  return typeof step.variant === 'string' ? step.variant : 'iu';
}
// A studio table (/t/<slug>) has its own dealer, and the server times its deals on his takes: the game keeps him.
export const tableDealer = (() => { try { const q = new URLSearchParams(globalThis.location?.search ?? ''); return q.has('table') && DEALERS[q.get('dealer')] ? q.get('dealer') : null; } catch { return null; } })();
// Takes filmed from rest to rest (his turn of the hole card, meta.json restStart): every run variant is the take itself.
export const REST_TAKES = ['flip'];
// Seconds the variant's in-transition adds before the deal take itself starts.
export const variantOffset = (variant, track) => (dealer.ready && variant?.includes('i') && !REST_TAKES.includes(track) ? dealer.ready.in / 24 : 0);

// Saves the choice and reloads with it in the address, so a ?dealer= link
// never overrides a newer pick.
// Emil's replik URL (any language) -> the chosen dealer's own take of that line in the
// table's language, or English when he has none in it. Null when he has no such line.
export function dealerLineUrl(url, language) {
  if (!isAlternative || !dealer.lines || !url) return null;
  const m = /\/media\/repliker(?:-[a-z]+)?\/([a-z0-9]+_\d)(?:_[a-z]+)?\.mp4/.exec(url);
  if (!m) return null;
  const lang = dealer.lines.includes(language) ? language : 'en';
  return `${dealer.linesDir}${lang}/${m[1]}.mp4${dealer.linesV ?? V}`;
}

// An alternative dealer without recorded lines never fetches Astrid's: they would only be skipped.
export const unusedLine = url => isAlternative && !dealer.lines && /\/media\/repliker/.test(url ?? '');

// A line only the alternative dealer has (remarks, banter), in the table's language.
export function dealerExtraLineUrl(id, language) {
  if (!isAlternative || !dealer.lines) return null;
  return `${dealer.linesDir}${dealer.lines.includes(language) ? language : 'en'}/${id}.mp4${dealer.linesV ?? V}`;
}

// The public room has one table per dealer (CH: a player who went to Astrid stayed in the boxes at
// Dragge's table, because every dealer was only a per-viewer skin over one table). Astrid keeps the
// original room; a link with ?session= (a studio table, a shared table link) keeps its own table.
export const dealerRoom = id => (id === 'astrid' ? 'astrid' : id);

export function chooseDealer(id) {
  try { globalThis.localStorage?.setItem('dealer', id); } catch {}
  const url = new URL(location.href);
  // Switching dealer in the public room moves you to his table: leave this one first, so your boxes
  // free up for the others here (keepalive lets the request finish while the page reloads).
  if (!url.searchParams.has('session') && dealerRoom(id) !== dealerRoom(dealer.id)) {
    try {
      fetch('/api/table', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session: dealerRoom(dealer.id), op: 'leave', requestId: 'switch-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }) }).catch(() => {});
    } catch {}
  }
  url.searchParams.set('dealer', id); location.replace(url);
}

// Rooms behind a keyed dealer. Every room shares Astrid's table pixel for pixel
// (croupier-dealer-dragge/rooms.py), so only the wall behind him changes.
// Emil 12 Nov: the rooms' stills and the dealers' rest plates are fetched as WebP (tools/still-webp.py: 0.3 MB for a room
// and a plate, 2.8 MB as PNG; the PNGs stay beside them as the source). stage-pending.js starts the same two files
// before this module runs: its V and names must be these, or both are fetched twice (they were: 5.7 MB at the start).
// Rooms behind a keyed dealer. Every room shares Astrid's table pixel for pixel; rooms-v2 carry
// the bigger shoe where the KLARA plates draw from (croupier-dealer-dragge/rooms_v2.py).
export const ROOMS = [
  // wide: the room widened around the 1080 x 1920 frame for the desktop table (desk.css; greenscreen KLARA_DESKTOP, Emil 16 Oct; the other three
  // Emil 28 Oct, metodik bredda-rum-gemini.py)
  { id: 'darkhall', name: 'Dark Hall', still: '/media/dealers/rooms-v2/darkhall.webp' + V, thumb: '/media/dealers/rooms-v2/darkhall-thumb.jpg' + V, wide: '/media/dealers/rooms-wide/darkhall.jpg?v=20261028b' },
  { id: 'mahogany', name: 'Mahogany Privé', still: '/media/dealers/rooms-v2/mahogany.webp' + V, thumb: '/media/dealers/rooms-v2/mahogany-thumb.jpg' + V, wide: '/media/dealers/rooms-wide/mahogany.jpg?v=20261028b' },
  { id: 'golden', name: 'Golden Salon', still: '/media/dealers/rooms-v2/golden.webp' + V, thumb: '/media/dealers/rooms-v2/golden-thumb.jpg' + V, wide: '/media/dealers/rooms-wide/golden.jpg?v=20261028b' },
  { id: 'azure', name: 'Azure Venue', still: '/media/dealers/rooms-v2/azure.webp' + V, thumb: '/media/dealers/rooms-v2/azure-thumb.jpg' + V, wide: '/media/dealers/rooms-wide/azure.jpg?v=20261028b' },
];

export function savedRoom() {
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('room');   // a Table Studio link picks the room
  if (ROOMS.some(r => r.id === asked)) { try { globalThis.localStorage?.setItem('room', asked); } catch {} return ROOMS.find(r => r.id === asked); }
  try { return ROOMS.find(r => r.id === globalThis.localStorage?.getItem('room')) ?? ROOMS[0]; } catch { return ROOMS[0]; }
}

export function chooseRoom(id) {
  try { globalThis.localStorage?.setItem('room', id); } catch {}
}

// A dealer at a table of his own (ownTable) has rooms of his own: the walls behind HIS table, never the game's four (their
// stills hold a table shot from a lower camera). ?room= picks one of them (a Table Studio or Klippstudio link), then the
// viewer's last pick for this dealer, then his first.
export function ownRoom(d) {
  const rooms = d?.ownTable?.rooms ?? []; if (!rooms.length) return null;
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('room'), hit = rooms.find(r => r.id === asked);
  if (hit) { chooseOwnRoom(d, hit.id); return hit; }
  try { return rooms.find(r => r.id === globalThis.localStorage?.getItem(`room:${d.id}`)) ?? rooms[0]; } catch { return rooms[0]; }
}
export function chooseOwnRoom(d, id) {
  try { globalThis.localStorage?.setItem(`room:${d.id}`, id); } catch {}
}
