// Tolkar Jakobs svenska beskrivningar till engelska prompter, färger och stilparametrar. Ingen AI: en ordlista
// (längsta fras först). Okända ord behålls som de är och listas i planen, så att Jakob ser exakt vad som skickas
// innan något betalas. Varje prompt kan ersättas helt med --rum-en / --dealer-en / --stol-en.

const ORD = Object.entries({
  // personer
  'ljust kort hår': 'short light blond hair', 'mörkt kort hår': 'short dark brown hair', 'ljust hår': 'light blond hair', 'mörkt hår': 'dark brown hair', 'ljust långt hår': 'long light blond hair', 'mörkt långt hår': 'long dark brown hair',
  'man': 'man', 'kvinna': 'woman', 'dam': 'woman', 'herre': 'man', 'ung': 'young', 'äldre': 'older', 'medelålders': 'middle-aged',
  // hår och ansikte
  'hår': 'hair', 'kort': 'short', 'långt': 'long', 'lång': 'long', 'kortklippt': 'short-cropped', 'lockigt': 'curly', 'rakt': 'straight', 'vågigt': 'wavy',
  'uppsatt': 'tied-up', 'hästsvans': 'ponytail', 'skägg': 'beard', 'skäggstubb': 'stubble', 'mustasch': 'moustache', 'glasögon': 'glasses',
  'leende': 'smiling warmly', 'ler': 'smiling', 'glad': 'friendly', 'lugn': 'calm', 'allvarlig': 'serious', 'vänlig': 'friendly',
  'blont': 'blond', 'blond': 'blond', 'brunett': 'brunette', 'rött': 'red', 'rödhårig': 'red-haired', 'grått': 'grey', 'gråsprängt': 'greying', 'silver': 'silver',
  // kläder
  'skjorta': 'shirt', 'blus': 'blouse', 'kavaj': 'blazer', 'blazer': 'blazer', 'väst': 'waistcoat', 'tröja': 'sweater', 'stickad tröja': 'knitted sweater',
  'klänning': 'dress', 'kostym': 'suit', 'slips': 'tie', 'fluga': 'bow tie', 'linneskjorta': 'linen shirt', 'pikétröja': 'polo shirt', 't-shirt': 't-shirt',
  'randig': 'striped', 'rutig': 'checked', 'enfärgad': 'plain', 'prickig': 'polka-dot', 'uppkavlade ärmar': 'rolled-up sleeves', 'öppen krage': 'open collar',
  // färger (ett ord per form)
  'ljusblå': 'light blue', 'ljusblått': 'light blue', 'blå': 'blue', 'blått': 'blue', 'marinblå': 'navy blue', 'mörkblå': 'dark blue', 'himmelsblå': 'sky blue',
  'vit': 'white', 'vitt': 'white', 'svart': 'black', 'grå': 'grey', 'ljusgrå': 'light grey', 'mörkgrå': 'charcoal grey', 'röd': 'red', 'vinröd': 'burgundy',
  'grön': 'green', 'grönt': 'green', 'mörkgrön': 'dark green', 'mossgrön': 'moss green', 'salviagrön': 'sage green', 'salvia': 'sage green', 'olivgrön': 'olive green',
  'beige': 'beige', 'sand': 'sand-coloured', 'sandfärgad': 'sand-coloured', 'havre': 'oatmeal', 'kräm': 'cream', 'krämvit': 'cream white', 'gräddvit': 'off-white',
  'brun': 'brown', 'brunt': 'brown', 'konjak': 'cognac', 'rost': 'rust', 'rostfärgad': 'warm rust terracotta', 'terrakotta': 'terracotta', 'gul': 'yellow', 'senap': 'mustard',
  'rosa': 'pink', 'lila': 'purple', 'orange': 'orange', 'ljus': 'light', 'ljust': 'light', 'ljusa': 'light', 'mörk': 'dark', 'mörkt': 'dark', 'mörka': 'dark', 'varm': 'warm', 'varmt': 'warm',
  // rum
  'nordisk': 'Nordic', 'nordiskt': 'Nordic', 'skandinavisk': 'Scandinavian', 'sommarstuga': 'summer cottage', 'sommarhus': 'summer house', 'stuga': 'cabin', 'villa': 'villa',
  'vardagsrum': 'living room', 'lounge': 'lounge', 'salong': 'salon', 'bibliotek': 'library', 'loft': 'loft', 'källare': 'cellar', 'bod': 'shed',
  'ribbvägg': 'vertical slat wall', 'ribbor': 'slats', 'panel': 'wood panelling', 'pärlspont': 'beadboard panelling', 'kalkvägg': 'limewashed wall', 'tegelvägg': 'brick wall',
  'vägg': 'wall', 'väggen': 'the wall', 'tak': 'ceiling', 'golv': 'floor', 'trägolv': 'wooden floorboards', 'fönster': 'windows', 'valvfönster': 'arched window',
  'gardiner': 'curtains', 'gardin': 'curtain', 'linnegardiner': 'sheer linen curtains', 'skog': 'forest', 'granskog': 'pine forest', 'björkskog': 'birch forest',
  'sjö': 'calm lake', 'hav': 'sea', 'äng': 'meadow', 'trädgård': 'garden', 'utsikt': 'view', 'olivträd': 'potted olive tree in a terracotta pot', 'krukväxt': 'potted plant',
  'fikus': 'fiddle-leaf fig', 'växter': 'plants', 'kakelugn': 'Swedish tiled stove', 'kamin': 'wood-burning stove', 'öppen spis': 'fireplace', 'hyllor': 'shelves',
  'bokhylla': 'bookshelf', 'keramik': 'ceramics', 'ljusstakar': 'candlesticks', 'lampa': 'lamp', 'golvlampa': 'floor lamp', 'taklampa': 'pendant lamp',
  'papperslampa': 'paper lamp', 'tavla': 'framed painting', 'tavlor': 'framed paintings', 'spegel': 'mirror', 'mattor': 'rugs',
  'dagsljus': 'daylight', 'solljus': 'sunlight', 'kvällsljus': 'evening light', 'skymning': 'dusk', 'mysig': 'cosy', 'luftig': 'airy', 'elegant': 'elegant', 'lyxig': 'luxurious',
  'modern': 'modern', 'futuristisk': 'futuristic', 'klassisk': 'classic', 'gustaviansk': 'Gustavian', 'dansk': 'Danish', 'lantlig': 'rustic',
  // material
  'ek': 'oak', 'ljus ek': 'light oak', 'björk': 'birch', 'ask': 'ash', 'valnöt': 'walnut', 'furu': 'pine', 'teak': 'teak', 'mahogny': 'mahogany', 'vitpigmenterad ek': 'white-pigmented oak',
  'ull': 'wool fabric', 'ullfilt': 'wool felt', 'bouclé': 'bouclé fabric', 'linne': 'linen', 'havrelinne': 'oatmeal linen', 'sammet': 'velvet', 'läder': 'leather',
  'naturläder': 'natural leather', 'mocka': 'suede', 'rotting': 'rattan', 'mässing': 'brass', 'marmor': 'marble', 'trä': 'wood',
  'fåtölj': 'armchair', 'stol': 'chair', 'vingfåtölj': 'wingback armchair', 'pall': 'stool', 'barstol': 'bar stool', 'ben': 'legs', 'ekben': 'oak legs', 'hög rygg': 'tall backrest',
  // småord
  'med': 'with', 'och': 'and', 'i': 'in', 'mot': 'overlooking', 'på': 'on', 'vid': 'by', 'från': 'from', 'utan': 'without', 'en': 'a', 'ett': 'a', 'två': 'two', 'tre': 'three',
  'stora': 'large', 'stor': 'large', 'små': 'small', 'liten': 'small', 'högt': 'tall', 'höga': 'tall', 'sidorna': 'the sides', 'mitten': 'the middle', 'bakom': 'behind', 'år': 'years old',
}).sort((a, b) => b[0].split(' ').length - a[0].split(' ').length || b[0].length - a[0].length);

/** Fras för fras, längsta ordlisteträff först. Returnerar { en, okanda[] }. */
export function oversatt(sv) {
  const okanda = [];
  const phrases = String(sv ?? '').replace(/…|\.\.\./g, '').split(/\s*[,;]\s*/).map(s => s.trim()).filter(Boolean);
  const out = phrases.map(phrase => {
    const words = phrase.replace(/\b(man|kvinna|dam|herre)\s+(\d+)\s*år\b/gi, '$2 år $1').replace(/(\d+)\s*år/gi, '$1-year-old').split(/\s+/);
    const res = [];
    for (let i = 0; i < words.length;) {
      let hit = null;
      for (const [k, v] of ORD) { const n = k.split(' ').length; if (words.slice(i, i + n).join(' ').toLowerCase() === k) { hit = [n, v]; break; } }
      if (hit) { res.push(hit[1]); i += hit[0]; continue; }
      const w = words[i]; if (!/^\d+(-year-old)?$/.test(w)) okanda.push(w);
      res.push(w); i++;
    }
    return res.join(' ');
  });
  return { en: out.join(', '), okanda: [...new Set(okanda)] };
}

// Färger för kontrastmåtten (sRGB). Hår och skjorta för jakob-3 är desamma som 36-nordisk-bakgrund antog.
const HARFARG = [[/ljust|blont|blond|ljusblond/, [205, 180, 135], 'ljust/blont'], [/rött|rödhårig|kopparfärgat/, [150, 70, 40], 'rött'], [/svart/, [30, 28, 28], 'svart'],
  [/grått|gråsprängt|silver|vitt/, [170, 168, 162], 'grått'], [/mörkt|brunt|brunett/, [85, 60, 45], 'mörkt/brunt']];
const KLADFARG = [[/ljusblå/, [175, 198, 222]], [/himmelsblå/, [150, 190, 230]], [/marinblå|mörkblå/, [32, 42, 80]], [/blå/, [55, 85, 150]], [/ljusgrå/, [190, 190, 188]],
  [/mörkgrå/, [60, 62, 66]], [/grå/, [128, 128, 128]], [/vinröd/, [110, 25, 40]], [/röd/, [170, 30, 40]], [/mörkgrön|mossgrön|olivgrön|salvia|grön/, [60, 120, 70]],
  [/svart/, [25, 25, 28]], [/krämvit|gräddvit|kräm/, [238, 230, 212]], [/vit/, [236, 236, 232]], [/beige|sand|havre/, [210, 190, 160]], [/konjak|brun/, [110, 75, 50]],
  [/rost|terrakotta/, [170, 85, 55]], [/rosa/, [230, 170, 180]], [/gul|senap/, [215, 180, 60]], [/lila/, [120, 80, 140]], [/orange/, [220, 120, 40]]];
const GRONT_PLAGG = /grön|grönt|smaragd|mint|lime|oliv|salvia/;

export function tolkaDealer(sv) {
  const s = String(sv ?? '').toLowerCase();
  const hairPhrase = s.split(/[,;]/).find(p => /hår/.test(p)) ?? '';
  const clothPhrase = s.split(/[,;]/).find(p => /skjorta|blus|kavaj|blazer|väst|tröja|klänning|kostym|t-shirt|pikétröja/.test(p)) ?? '';
  const hair = HARFARG.find(([re]) => re.test(hairPhrase));
  const cloth = KLADFARG.find(([re]) => re.test(clothPhrase));
  const varningar = [];
  if (GRONT_PLAGG.test(clothPhrase)) varningar.push(`Grönt plagg (${clothPhrase.trim()}): produktionens grönnyckel tar bort det (Veras första blus, JOURNAL.md "STOPP"). Byt färg innan dealern körs.`);
  const { en, okanda } = oversatt(sv);
  return {
    en, okanda, varningar,
    harfarg: hair ? hair[1] : [150, 120, 90], harfargKalla: hair ? `ordet "${hair[2]}" i "${hairPhrase.trim()}"` : 'antagen (inget hårord hittat)',
    kladfarg: cloth ? cloth[1] : [128, 128, 128], kladfargKalla: cloth ? `"${clothPhrase.trim()}"` : 'antagen (inget plaggord hittat)',
    // Dealer Factorys identitetsmall vill ha klädsel och uttryck, inte ansiktet (det kommer ur porträttet/fotot).
    kladerEn: oversatt([clothPhrase, ...s.split(/[,;]/).filter(p => /le(r|ende)|glad|lugn|allvarlig|vänlig/.test(p))].filter(Boolean).join(', ')).en,
  };
}

// Bakgrundens layout (36-nordisk-bakgrund/layout, draw_layouts.py): L1 fönster vänster + växt höger, L2 kamin/kakelugn,
// L3 fönster på båda sidor + växt vänster om mitten (B5), L4 hyllor + valvfönster.
export function valjLayout(sv) {
  const s = String(sv ?? '').toLowerCase();
  if (/kakelugn|kamin|spis/.test(s)) return { id: 'L2', skal: 'kamin/kakelugn nämns' };
  if (/hyll|bokhyll|keramik/.test(s)) return { id: 'L4', skal: 'hyllor nämns' };
  if (/fönster|sjö|skog|hav|utsikt/.test(s) && /gardin|olivträd|växt|två fönster/.test(s)) return { id: 'L3', skal: 'fönster med gardiner/växt nämns (som B5)' };
  return { id: 'L1', skal: 'förval (fönster vänster, växt höger)' };
}

// Bordets stil → 37-nordiskt-bords parametrar (nordic_tasks.py CANDS). Exakt träff på en renderad kandidat återanvänds.
const TRA = [[/vitpigment/, 'vitpigmenterad ek', [228, 216, 198]], [/björk/, 'björk', [226, 206, 174]], [/ask/, 'ask', [214, 194, 162]], [/valnöt/, 'valnöt', [54, 36, 24]],
  [/mahogny/, 'mahogny', [96, 40, 28]], [/ek/, 'ljus ek', [200, 160, 112]]];
const FILT = [[/salvia/, 'salvia', [128, 146, 118], 'felt'], [/havre/, 'havre', [178, 166, 142], 'felt'], [/linnegrå|linne/, 'linnegrå', [160, 158, 150], 'felt'],
  [/mossgrön|mossa/, 'mossgrön', [104, 124, 92], 'felt'], [/smaragd|grön filt|grön/, 'smaragd', [10, 76, 46], 'felt'], [/sand|gråbeige/, 'sand', [150, 140, 128], 'felt'],
  [/läder/, 'ljust läder', [178, 130, 88], 'leather'], [/vinröd|burgundy/, 'vinröd', [92, 22, 34], 'felt'], [/blå|marin/, 'marinblå', [28, 44, 78], 'felt']];
export const BORD_37 = {   // renderade kandidater i material/37-nordiskt-bord (wood, felt, surface, back) → fil
  N1: { tra: 'ljus ek', filt: 'havre', back: 'bricka' }, N2: { tra: 'ask', filt: 'salvia', back: 'bricka' }, N2R: { tra: 'ask', filt: 'salvia', back: 'list' },
  N3: { tra: 'björk', filt: 'linnegrå', back: 'bricka' }, N4: { tra: 'ljus ek', filt: 'ljust läder', back: 'bricka' }, N5: { tra: 'ljus ek', filt: 'mossgrön', back: 'bricka' },
  N6: { tra: 'vitpigmenterad ek', filt: 'sand', back: 'bricka' },
};
export function tolkaBord(sv) {
  const s = String(sv ?? '').toLowerCase();
  const tra = TRA.find(([re]) => re.test(s)) ?? TRA[TRA.length - 1];
  const filt = FILT.find(([re]) => re.test(s)) ?? FILT[0];
  const back = /list|reling/.test(s) ? 'list' : 'bricka';
  const stil = { tra: tra[1], traRgb: tra[2], filt: filt[1], filtRgb: filt[2], yta: filt[3], back };
  const traff = Object.entries(BORD_37).find(([, c]) => c.tra === stil.tra && c.filt === stil.filt && c.back === stil.back);
  return { ...stil, ateranvand: traff ? traff[0] : null };
}

export function tolkaStol(sv) {
  const s = String(sv ?? '').toLowerCase();
  const { en, okanda } = oversatt(sv);
  const farg = KLADFARG.find(([re]) => re.test(s));
  const typ = /vingfåtölj/.test(s) ? 'wingback armchair' : /barstol|pall/.test(s) ? 'bar stool' : 'Scandinavian armchair with a tall rounded backrest';
  return { en, okanda, typ, farg: farg ? farg[1] : null };
}

export function tolkaRum(sv) {
  const { en, okanda } = oversatt(sv);
  return { en, okanda, layout: valjLayout(sv) };
}

// ---- promptmallar (exakt samma delar som i omgång 9; texterna står i 36- och 38-mapparnas spec-*.json) ----------------
export const BG_HEAD = 'Use @layout only as a placement guide for where things stand; do not copy its flat colours or blurry shapes.';
export const BG_TAIL = 'Real interior photograph at the eye height of a seated person, straight frontal view of the back wall, soft natural daylight from the windows with gentle realistic shadows, light airy Nordic palette, full-frame camera with a 35mm lens, natural colours. The whole lower part of the frame is bare empty floorboards: no rug, no furniture, no table and no chairs anywhere in the middle or lower half. No people, no text, no letters, no logos, no signs. Not CGI, not a 3D render, not an illustration.';
export function bakgrundPrompt(rumEn) {
  const middle = /middle|behind/i.test(rumEn) ? '' : ' In the middle, behind where the dealer sits, a calm plain wall in a mid tone.';
  return `${BG_HEAD} ${rumEn.charAt(0).toUpperCase()}${rumEn.slice(1)}.${middle} ${BG_TAIL}`.replace(/\s+/g, ' ').slice(0, 1000);
}
export function stolPrompt(stol) {
  return (`${stol.typ} upholstered all over in ${stol.en}. The whole chair visible with a small margin. @chair is only a blurred grey placeholder silhouette: follow its camera angle (three-quarter view from the front left), height, scale and position, but design the chair exactly as described here, with real materials and colours, not grey and not the placeholder's shape details. Plain flat solid #00FF00 background, no shadow on the background, no floor, soft daylight studio light, photorealistic product photograph.`).replace(/\s+/g, ' ').slice(0, 1000);
}
export function portrattPrompt(dealerEn) {
  return (`Photorealistic studio portrait photograph of a fictional adult: ${dealerEn}. Head and shoulders, facing the camera straight on, eyes open, natural relaxed expression, `
    + 'even soft studio light, plain light grey seamless background, 85mm lens, sharp focus, natural skin texture. Wholly fictional person, not a celebrity. '
    + 'No text, no logos, no jewelry, no hat. Photorealistic, not CGI, not an illustration.').replace(/\s+/g, ' ').slice(0, 1000);
}
