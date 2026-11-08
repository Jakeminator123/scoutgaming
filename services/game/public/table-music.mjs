// Bakgrundsmusik vid bordet: en generativ motor i Web Audio utan ljudfiler,
// nätverk eller beroenden. Varje spår komponeras fras för fras ur en egen
// seedad slump (mulberry32). Slumpen här styr bara musiken och är aldrig
// spelslump. scheduleTrack är ren schemaläggning av ett tidsfönster och
// används både av live-schemaläggaren (i bitar, med lookahead) och vid
// offline-rendering; samma seed och samma fönster ger samma noder.

export const MUSIC_TRACKS = Object.freeze([
  {id: 'lounge', label: 'Lounge', about: 'Pianotrio med vispar'},
  {id: 'bossa', label: 'Bossa', about: 'Nylongitarr och bossarytm'},
  {id: 'pianobar', label: 'Pianobar', about: 'Ensamt piano sent på kvällen'},
  {id: 'monaco', label: 'Monaco', about: 'Mjuka stråkar, elegant'},
  {id: 'swing', label: 'Swing', about: 'Lätt swing med gående bas'},
  {id: 'chill', label: 'Chill', about: 'Rhodes och mjukt beat'},
  {id: 'nattklubb', label: 'Nattklubb', about: 'Dämpad deep house'},
  {id: 'vegas', label: 'Vegas', about: 'Retrosynt och neon'},
  {id: 'kasinogolv', label: 'Kasinogolv', about: 'Sorl, marker och avlägsna automater'},
  {id: 'salong', label: 'Salong', about: 'Tyst high-limit-rum med kortblandning'},
].map(track => Object.freeze(track)));

export const DEFAULT_MUSIC_VOLUME = 0.5;

const TRACK_IDS = new Set(MUSIC_TRACKS.map(track => track.id));
export function isMusicTrack(id) {
  return typeof id === 'string' && TRACK_IDS.has(id);
}

// ---------------------------------------------------------------- slump
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashString(text) {
  let h = 0x811C9DC5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
function mix(...values) {
  let h = 0x9E3779B9;
  for (const value of values) {
    h = Math.imul(h ^ (value >>> 0), 0x85EBCA6B);
    h ^= h >>> 13;
    h = Math.imul(h, 0xC2B2AE35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}
const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
const between = (rng, lo, hi) => lo + (hi - lo) * rng();
const hz = midi => 440 * Math.pow(2, (midi - 69) / 12);
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// ---------------------------------------------------------------- harmonik
// Rotlösa voicings (a/b-form) över ackordets grundton, ackordtoner och skala.
const QUALITY = {
  maj7: {a: [4, 7, 11, 14], b: [11, 14, 16, 19], tones: [0, 4, 7, 11], scale: [0, 2, 4, 7, 9, 11]},
  '6/9': {a: [4, 9, 14, 19], b: [9, 14, 16, 19], tones: [0, 4, 7, 9], scale: [0, 2, 4, 7, 9]},
  m7: {a: [3, 7, 10, 14], b: [10, 14, 15, 19], tones: [0, 3, 7, 10], scale: [0, 2, 3, 5, 7, 9, 10]},
  m6: {a: [3, 7, 9, 14], b: [9, 14, 15, 19], tones: [0, 3, 7, 9], scale: [0, 2, 3, 5, 7, 9]},
  7: {a: [4, 9, 10, 14], b: [10, 14, 16, 21], tones: [0, 4, 7, 10], scale: [0, 2, 4, 7, 9, 10]},
  '7alt': {a: [4, 10, 13, 20], b: [10, 13, 16, 20], tones: [0, 4, 10], scale: [0, 1, 3, 4, 8, 10]},
  '9sus': {a: [5, 10, 14, 19], b: [10, 14, 17, 21], tones: [0, 5, 7, 10], scale: [0, 2, 5, 7, 9, 10]},
  m7b5: {a: [3, 6, 10, 14], b: [10, 14, 15, 18], tones: [0, 3, 6, 10], scale: [0, 2, 3, 5, 6, 8, 10]},
};
QUALITY.m9 = QUALITY.m7;

// '2:m7 7:7 | 0:maj7' = takt med två ackord, takt med ett.
function progressions(...lines) {
  return lines.map(line => line.split('|').map(bar => bar.trim().split(/\s+/).map(token => {
    const [degree, quality] = token.split(':');
    if (!QUALITY[quality]) throw Error('Okänt ackord ' + token);
    return {degree: Number(degree), quality};
  })));
}
const JAZZ = progressions(
  '2:m7 | 7:7 | 0:maj7 | 9:7alt', '0:maj7 | 9:m7 | 2:m7 | 7:7', '4:m7 | 9:7 | 2:m7 | 7:7',
  '5:maj7 | 5:m6 | 4:m7 9:7 | 2:m7 7:7', '0:maj7 | 5:7 | 4:m7 | 9:7alt', '11:m7b5 | 4:7alt | 9:m7 | 9:m7',
  '2:m7 1:7 | 0:maj7 | 0:6/9 | 7:7alt', '0:6/9 9:7 | 2:m7 7:7 | 4:m7 9:7 | 2:m7 7:7');
const BALLAD = progressions(
  '0:maj7 | 4:7alt | 9:m7 | 7:m7 0:7', '5:maj7 | 4:m7 | 3:7 | 2:m7 7:7', '0:maj7 | 9:m7 | 2:m7 | 7:7alt',
  '2:m7 | 7:7 | 4:m7 | 9:7alt', '5:maj7 | 5:m6 | 0:6/9 | 0:6/9', '0:6/9 | 11:m7b5 4:7alt | 9:m7 | 2:m7 7:9sus');
const BOSSA = progressions(
  '0:maj7 | 0:maj7 | 2:7 | 2:7 | 2:m7 | 1:7 | 0:maj7 | 1:7', '2:m7 | 7:7 | 0:maj7 | 0:6/9',
  '0:m7 | 5:7 | 10:maj7 | 10:6/9', '4:m7 | 3:7 | 2:m7 | 1:7', '0:maj7 | 9:m7 | 2:m7 | 7:9sus');
const ELEGANT = progressions(
  '0:maj7 | 9:m7 | 5:maj7 | 7:9sus 7:7', '0:6/9 | 4:m7 | 5:maj7 | 7:9sus', '9:m7 | 5:maj7 | 0:maj7 | 7:9sus',
  '5:maj7 | 7:7 | 4:m7 | 9:m7', '2:m7 | 7:9sus | 0:maj7 | 5:maj7', '5:maj7 | 5:m6 | 4:m7 | 9:7alt');
const SWING = progressions(
  '0:6/9 9:7 | 2:m7 7:7 | 0:6/9 9:7 | 2:m7 7:7', '4:m7 9:7 | 2:m7 7:7 | 0:maj7 | 0:6/9', '2:m7 | 7:7 | 0:6/9 | 9:7alt',
  '5:7 | 5:7 | 0:6/9 | 9:7', '2:m7 7:7 | 4:m7 9:7 | 2:m7 7:7 | 0:6/9');
const SOFT = progressions(
  '2:m9 | 7:9sus | 0:maj7 | 9:m9', '5:maj7 | 4:m7 | 2:m9 | 0:maj7', '9:m9 | 2:m9 | 5:maj7 | 7:9sus',
  '0:maj7 | 0:maj7 | 5:maj7 | 5:maj7', '4:m7 | 9:m9 | 2:m9 | 7:9sus');
const DEEP = progressions(
  '0:m9 | 0:m9 | 5:m9 | 5:m9', '0:m9 | 8:maj7 | 3:maj7 | 10:9sus', '0:m9 | 5:m9 | 3:maj7 | 7:m7', '0:m9 | 10:9sus | 8:maj7 | 7:m7');
const NEON = progressions(
  '0:m7 | 8:maj7 | 3:maj7 | 10:9sus', '0:m7 | 5:m7 | 10:9sus | 3:maj7', '8:maj7 | 10:9sus | 0:m7 | 0:m7', '5:m7 | 7:m7 | 8:maj7 | 10:9sus');

// ---------------------------------------------------------------- fraser
function chooseVoicing(rootPc, quality, center) {
  const q = QUALITY[quality];
  let best = null, bestScore = Infinity;
  for (const form of [q.a, q.b]) {
    for (const shift of [-12, 0, 12]) {
      const notes = form.map(interval => 48 + rootPc + interval + shift);
      if (notes[0] < 50 || notes[notes.length - 1] > 80) continue;
      const mean = notes.reduce((sum, note) => sum + note, 0) / notes.length;
      const score = Math.abs(mean - center) + 0.35 * Math.abs(mean - 63);
      if (score < bestScore) { bestScore = score; best = notes; }
    }
  }
  return best ?? q.a.map(interval => 48 + rootPc + interval);
}

function scaleNotes(seg, lo, hi, tonesOnly = false) {
  const set = new Set((tonesOnly ? QUALITY[seg.quality].tones : QUALITY[seg.quality].scale).map(i => (seg.root + i) % 12));
  const out = [];
  for (let m = lo; m <= hi; m++) if (set.has(((m % 12) + 12) % 12)) out.push(m);
  return out;
}
function nearest(list, midi) {
  let best = list[0];
  for (const m of list) if (Math.abs(m - midi) < Math.abs(best - midi)) best = m;
  return best;
}

class Phrase {
  constructor(def, seed, index) {
    this.def = def;
    this.rng = mulberry32(mix(seed, def.hash, index));
    const keyRng = mulberry32(mix(seed, def.hash, 0x51ED0000 + Math.floor(index / (def.section ?? 4))));
    this.key = pick(keyRng, def.keys);
    this.spb = 60 / def.bpm;
    this.bars = def.bars;
    this.duration = def.bars * 4 * this.spb;
    this.index = index;
    this.events = [];
    const wave = Math.sin(index * 0.83 + (seed % 1000)) * 0.28 + Math.sin(index * 0.29 + (seed % 77)) * 0.12;
    this.energy = clamp(0.55 + wave + (this.rng() - 0.5) * 0.2, 0.1, 1);
    this.segments = [];
    if (def.progs) {
      const bars = [];
      while (bars.length < def.bars) bars.push(...pick(this.rng, def.progs));
      let center = 63;
      for (let bar = 0; bar < def.bars; bar++) {
        const chords = bars[bar];
        chords.forEach((chord, i) => {
          const root = (this.key + chord.degree) % 12;
          const voicing = chooseVoicing(root, chord.quality, center);
          center = voicing.reduce((s, n) => s + n, 0) / voicing.length;
          let bass = 36 + root;
          if (bass > 45) bass -= 12;
          this.segments.push({bar, beat: i * 4 / chords.length, beats: 4 / chords.length, root, quality: chord.quality, voicing, bass});
        });
      }
    }
  }
  chordAt(bar, beat = 0) {
    let found = this.segments[0];
    const position = bar * 4 + beat;
    for (const seg of this.segments) if (seg.bar * 4 + seg.beat <= position + 1e-6) found = seg;
    return bar >= this.bars ? this.segments[0] : found;
  }
  // Takt/slag -> sekunder från frasens början, med swing på åttondelar eller sextondelar.
  at(bar, beat) {
    const whole = Math.floor(beat), frac = beat - whole;
    let swung = beat;
    const s8 = this.def.swing ?? 0.5, s16 = this.def.swing16 ?? 0.5;
    if (Math.abs(frac - 0.5) < 1e-6) swung = whole + s8;
    else if (Math.abs(frac - 0.25) < 1e-6) swung = whole + 0.5 * s16;
    else if (Math.abs(frac - 0.75) < 1e-6) swung = whole + 0.5 + 0.5 * s16;
    return (bar * 4 + swung) * this.spb;
  }
  human(t, amount = 0.008) {
    return Math.max(0, t + (this.rng() - 0.5) * 2 * amount);
  }
  vel(v, spread = 0.18) {
    return clamp(v * (1 + (this.rng() - 0.5) * spread * 2), 0.02, 1);
  }
  add(event) {
    if (event.t < this.duration + 4) this.events.push(event);
  }
  note(i, t, m, v, d, extra) {
    this.add({i, t: this.human(t), m, v: this.vel(v), d, ...extra});
  }
  chord(i, t, notes, v, d, {strum = 0.01, extra} = {}) {
    const base = this.human(t);
    notes.forEach((m, n) => this.add({i, t: base + n * strum * (0.5 + this.rng()), m, v: this.vel(v, 0.12), d, ...extra}));
  }
  hit(i, t, v, extra) {
    this.add({i, t: this.human(t, 0.006), v: this.vel(v, 0.25), ...extra});
  }
  // Många korta slag i en takt delar en brusröst (shaker, hihat): billigare än en röst per slag.
  grains(bar, hits, {f, type = 'highpass', q = 0.7, c}) {
    const times = hits.map(([beat, v, decay]) => [this.human(this.at(bar, beat), 0.005), this.vel(v, 0.25), decay]).sort((a, b) => a[0] - b[0]);
    if (!times.length) return;
    const t = times[0][0];
    this.add({i: 'grains', t, c, f, type, q, hits: times.map(([at, v, decay]) => [at - t, v, decay])});
  }
}

// En melodilinje: stegvis rörelse i ackordets skala, ackordtoner på betonade slag.
const CELLS = [[0, 1, 2, 3], [0.5, 1, 1.5], [0, 1.5, 2, 3], [2, 2.5, 3], [0, 0.5, 1, 2.5], [1, 1.5, 2, 2.5, 3], [0, 2], [1.5, 2.5, 3.5]];
function melody(P, startBar, bars, {i = 'piano', lo = 72, hi = 86, v = 0.5, legato = 0.9, c, cells = CELLS}) {
  const rng = P.rng;
  let pitch = nearest(scaleNotes(P.chordAt(startBar), lo, hi, true), lo + (hi - lo) * between(rng, 0.3, 0.7));
  const notes = [];
  for (let bar = startBar; bar < Math.min(P.bars, startBar + bars); bar++) {
    const cell = pick(rng, cells);
    for (const beat of cell) {
      if (rng() < 0.12) continue;
      const seg = P.chordAt(bar, beat);
      const scale = scaleNotes(seg, lo, hi);
      let index = scale.indexOf(nearest(scale, pitch));
      index = clamp(index + pick(rng, [-2, -1, -1, -1, 1, 1, 1, 2, 0, -3, 3]), 0, scale.length - 1);
      pitch = scale[index];
      if (Number.isInteger(beat) && rng() < 0.7) pitch = nearest(scaleNotes(seg, lo, hi, true), pitch);
      notes.push({t: P.at(bar, beat), beatAbs: bar * 4 + beat, m: pitch});
    }
  }
  notes.forEach((note, n) => {
    const next = notes[n + 1];
    const last = !next;
    const gap = next ? (next.beatAbs - note.beatAbs) : between(rng, 1.5, 2.5);
    P.note(i, note.t, note.m, v * (last ? 0.85 : 1), Math.max(0.12, gap * P.spb * legato), {c});
  });
}

function walkingBar(P, bar, v, i = 'bass') {
  const seg = P.chordAt(bar, 0), next = P.chordAt(bar + 1, 0);
  let previous = seg.bass;
  for (let beat = 0; beat < 4; beat++) {
    const here = P.chordAt(bar, beat);
    let m;
    if (beat === 0 || here.beat === beat) m = here.bass;
    else if (beat === 3) m = next.bass + (P.rng() < 0.5 ? 1 : -1);
    else m = nearest(scaleNotes(here, 31, 50, P.rng() < 0.7), previous + pick(P.rng, [-4, -3, 2, 3, 4, 5]));
    if (!m) m = here.bass;
    previous = m;
    P.note(i, P.at(bar, beat), m, v * (beat % 2 ? 0.88 : 1), P.spb * 0.92);
  }
}

// ---------------------------------------------------------------- stilar
const STYLES = {
  lounge(P) {
    const busy = P.energy;
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      // Bas: tvåtakt när det är lugnt, gående när det lyfter.
      if (busy > 0.62) walkingBar(P, bar, 0.62);
      else {
        P.note('bass', P.at(bar, 0), seg.bass, 0.66, P.spb * 1.9);
        const half = P.chordAt(bar, 2), fifth = half.bass + 7 > 47 ? half.bass - 5 : half.bass + 7;
        P.note('bass', P.at(bar, 2), half.beat === 2 ? half.bass : fifth, 0.58, P.spb * 1.8);
      }
      // Pianokomp: korta rytmceller med rotlösa voicings.
      for (const beat of pick(P.rng, [[0, 2.5], [1.5, 3], [1.5], [0.5, 2], [0, 1.5, 3.5], [2.5]])) {
        P.chord('piano', P.at(bar, beat), P.chordAt(bar, beat).voicing, 0.3, P.spb * between(P.rng, 0.7, 1.5), {strum: 0.008});
      }
      // Vispar: svep på ett och tre, lätta slag på två och fyra.
      for (const beat of [0, 2]) P.hit('brush', P.at(bar, beat), 0.4, {k: 'swish', d: P.spb * 1.6});
      for (const beat of [1, 3]) P.hit('brush', P.at(bar, beat), 0.45, {k: 'tap'});
      if (P.rng() < 0.5) P.hit('brush', P.at(bar, 3.5), 0.25, {k: 'tap'});
    }
    const leads = busy > 0.45 ? [0, 4] : [P.rng() < 0.5 ? 0 : 4];
    for (const bar of leads) if (P.rng() < 0.85) melody(P, bar + (P.rng() < 0.3 ? 1 : 0), 2 + (P.rng() < busy ? 1 : 0), {v: 0.42, lo: 70, hi: 86, c: 'lead'});
  },
  bossa(P) {
    const comp = pick(P.rng, [[0, 1.5, 3, 4.5, 6], [0.5, 1.5, 3, 4.5, 6.5], [0, 1.5, 2.5, 4, 5.5, 7]]);
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      const fifth = seg.bass + 7 > 47 ? seg.bass - 5 : seg.bass + 7;
      // Bas och tumme: ett och tre, med upptakt.
      P.note('bass', P.at(bar, 0), seg.bass, 0.6, P.spb * 1.4);
      P.note('bass', P.at(bar, 1.5), fifth, 0.38, P.spb * 0.45);
      P.note('bass', P.at(bar, 2), P.chordAt(bar, 2).beat === 2 ? P.chordAt(bar, 2).bass : fifth, 0.55, P.spb * 1.4);
      // Gitarrkomp över två takter.
      for (const position of comp) {
        const local = position - (bar % 2) * 4;
        if (local < 0 || local >= 4) continue;
        const notes = P.chordAt(bar, local).voicing;
        P.chord('pluck', P.at(bar, local), notes.slice(0, 4), 0.34, P.spb * between(P.rng, 0.4, 0.9), {strum: 0.014});
      }
      // Kantslag (clave) och shaker.
      for (const position of [0, 1.5, 3, 5, 6.5]) {
        const local = position - (bar % 2) * 4;
        if (local >= 0 && local < 4) P.hit('snare', P.at(bar, local), 0.32, {k: 'rim'});
      }
      P.grains(bar, [0, 1, 2, 3, 4, 5, 6, 7].map(s => [s / 2, s % 2 ? 0.2 : 0.32, 0.06]), {f: 5600, type: 'bandpass', q: 1.1, c: 'shaker'});
      if (P.energy > 0.5) P.hit('brush', P.at(bar, 0), 0.25, {k: 'swish', d: P.spb * 3});
    }
    if (P.rng() < 0.75) melody(P, P.rng() < 0.5 ? 0 : 4, 4, {i: 'bell', v: 0.32, lo: 70, hi: 86, legato: 0.85, c: 'lead',
      cells: [[0, 1.5, 3], [0, 2], [1, 2.5], [0, 0.5, 1, 2], [2, 3.5]]});
  },
  pianobar(P) {
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      // Vänster hand: bas och tiondel, sedan en mjuk voicing.
      const low = seg.bass + 12 > 52 ? seg.bass : seg.bass + 12;
      P.note('piano', P.at(bar, 0), low, 0.42, P.spb * 3.6, {c: 'left'});
      if (P.rng() < 0.6) P.note('piano', P.at(bar, 0) + 0.05, low + 12 + QUALITY[seg.quality].tones[1], 0.3, P.spb * 3, {c: 'left'});
      for (const beat of P.chordAt(bar, 2).beat === 2 ? [2] : pick(P.rng, [[1.5], [2], [1, 2.5]])) {
        P.chord('piano', P.at(bar, beat), P.chordAt(bar, beat).voicing, 0.24, P.spb * 2, {strum: 0.03, extra: {c: 'left'}});
      }
    }
    for (const bar of [0, 2, 4, 6]) if (P.rng() < 0.4 + P.energy * 0.4) melody(P, bar, 1 + (P.rng() < 0.5 ? 1 : 0), {v: 0.4, lo: 67, hi: 88, legato: 1.1, c: 'lead',
      cells: [[0, 1, 2], [0.5, 1, 2.5], [0, 2], [1, 1.5, 2, 3], [0, 0.5, 1.5]]});
  },
  monaco(P) {
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      for (const s of P.segments.filter(x => x.bar === bar)) {
        const length = s.beats * P.spb;
        P.chord('strings', P.at(bar, s.beat), s.voicing, 0.26, length + 0.2, {strum: 0.03});
        P.note('strings', P.at(bar, s.beat), s.bass + 12, 0.3, length + 0.2, {c: 'cello'});
      }
      // Harpa: brutna ackord uppåt varannan takt.
      if (bar % 2 === 0 || P.energy > 0.7) {
        const notes = scaleNotes(seg, seg.voicing[0], seg.voicing[0] + 22, true).slice(0, 7);
        notes.forEach((m, n) => P.note('pluck', P.at(bar, n * 0.5), m, 0.3, 1.8, {k: 'harp'}));
      }
      P.note('bass', P.at(bar, 0), seg.bass, 0.4, P.spb * 3.5);
    }
    if (P.energy > 0.35 && P.rng() < 0.8) melody(P, P.rng() < 0.5 ? 0 : 4, 4, {i: 'strings', v: 0.26, lo: 72, hi: 88, legato: 1.05, c: 'violin',
      cells: [[0, 2], [0], [0, 3], [1, 2], [0, 1, 2]]});
  },
  swing(P) {
    for (let bar = 0; bar < P.bars; bar++) {
      walkingBar(P, bar, 0.6);
      for (const beat of [0, 1, 1.5, 2, 3, 3.5]) P.hit('ride', P.at(bar, beat), beat % 1 ? 0.22 : (beat % 2 ? 0.36 : 0.3));
      P.grains(bar, [[1, 0.36, 0.05], [3, 0.36, 0.05]], {f: 6500, c: 'hat'});
      for (const beat of pick(P.rng, [[0, 1.5], [1.5, 3], [2.5], [0.5, 2.5], [1, 3.5]])) {
        P.chord('piano', P.at(bar, beat), P.chordAt(bar, beat).voicing, 0.27, P.spb * between(P.rng, 0.4, 0.8), {strum: 0.006});
      }
      if (P.rng() < 0.3) P.hit('brush', P.at(bar, pick(P.rng, [2.5, 3.5, 1.5])), 0.2, {k: 'tap'});
    }
    for (const bar of [0, 4]) if (P.rng() < 0.4 + P.energy * 0.5) melody(P, bar, 3, {v: 0.4, lo: 70, hi: 88, legato: 0.8, c: 'lead'});
  },
  chill(P) {
    const drums = P.energy > 0.22;
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      for (const [beat, hold] of pick(P.rng, [[[0, 1.6], [2.5, 1.2]], [[0, 3.5]], [[0, 1], [1.75, 1.2], [3, 0.8]], [[0.5, 1.8], [2.5, 1.3]]])) {
        P.chord('rhodes', P.at(bar, beat), P.chordAt(bar, beat).voicing, 0.33, hold * P.spb, {strum: 0.012});
      }
      P.note('bass', P.at(bar, 0), seg.bass, 0.6, P.spb * 1.4, {k: 'sub'});
      P.note('bass', P.at(bar, 2.5), P.chordAt(bar, 2.5).bass + (P.rng() < 0.3 ? 12 : 0), 0.45, P.spb * 1.2, {k: 'sub'});
      if (drums) {
        P.hit('kick', P.at(bar, 0), 0.55);
        P.hit('kick', P.at(bar, pick(P.rng, [2.5, 2.75, 2])), 0.42);
        for (const beat of [1, 3]) P.hit('snare', P.at(bar, beat), 0.38, {k: 'soft'});
        P.grains(bar, [0, 1, 2, 3, 4, 5, 6, 7].map(e => [e / 2, e % 2 ? 0.2 : 0.3, 0.045]), {f: 7500, c: 'hat'});
      }
    }
    if (P.energy > 0.35 && P.rng() < 0.6) melody(P, 4, 3, {i: 'rhodes', v: 0.3, lo: 70, hi: 84, legato: 0.9, c: 'lead'});
  },
  nattklubb(P) {
    const drop = P.energy < 0.28;
    const stabs = pick(P.rng, [[0.75, 2.5], [1.5, 3.25], [0.5, 1.75, 3], [1.5, 3.5]]);
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      if (!drop) for (let beat = 0; beat < 4; beat++) P.hit('kick', P.at(bar, beat), 0.62);
      P.grains(bar, [0.5, 1.5, 2.5, 3.5].map(beat => [beat, 0.3, 0.16]), {f: 8000, c: 'hat'});
      for (const beat of [1, 3]) if (!drop) P.hit('snare', P.at(bar, beat), 0.3, {k: 'clap'});
      P.grains(bar, [1, 3, 5, 7, 9, 11, 13, 15].map(s => [s / 4, s % 4 === 2 ? 0.2 : 0.13, 0.05]), {f: 5600, type: 'bandpass', q: 1.1, c: 'shaker'});
      for (const beat of [0.5, 1.75, 2.5, 3.5].filter(() => P.rng() < 0.85)) P.note('bass', P.at(bar, beat), seg.bass + (P.rng() < 0.2 ? 12 : 0), 0.62, P.spb * 0.45, {k: 'sub'});
      for (const beat of stabs) P.chord('rhodes', P.at(bar, beat), P.chordAt(bar, beat).voicing, 0.3, P.spb * 0.5, {strum: 0.004, extra: {c: 'stab'}});
      if (bar % 2 === 0) P.chord('pad', P.at(bar, 0), seg.voicing, 0.2, P.spb * 8);
    }
  },
  vegas(P) {
    const pattern = pick(P.rng, [[0, 1, 2, 3, 2, 1, 0, 1], [0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 1, 3, 2, 4, 3, 1]]);
    for (let bar = 0; bar < P.bars; bar++) {
      const seg = P.chordAt(bar);
      P.hit('kick', P.at(bar, 0), 0.55);
      P.hit('kick', P.at(bar, 2), 0.5);
      if (P.rng() < 0.4) P.hit('kick', P.at(bar, 2.5), 0.35);
      for (const beat of [1, 3]) P.hit('snare', P.at(bar, beat), 0.32, {k: 'gated'});
      P.grains(bar, [0, 1, 2, 3, 4, 5, 6, 7].map(e => [e / 2, e % 2 ? 0.17 : 0.27, 0.04]), {f: 9000, c: 'hat'});
      for (let e = 0; e < 8; e++) P.note('bass', P.at(bar, e / 2), seg.bass + (e % 2 ? 12 : 0), e % 2 ? 0.42 : 0.55, P.spb * 0.4, {k: 'synth'});
      if (bar % 2 === 0) P.chord('pad', P.at(bar, 0), seg.voicing, 0.22, P.spb * 8, {extra: {k: 'saw'}});
      const arp = scaleNotes(seg, seg.voicing[0] + 12, seg.voicing[0] + 32, true);
      if (P.energy > 0.3) for (let s = 0; s < 16; s++) {
        P.note('lead', P.at(bar, s / 4), arp[pattern[s % 8] % arp.length], s % 4 ? 0.2 : 0.3, P.spb * 0.2);
      }
      if (P.rng() < 0.15) P.note('bell', P.at(bar, 3), arp[arp.length - 1] + 12, 0.18, 1.2, {c: 'sparkle'});
    }
  },
  kasinogolv(P) {
    const rng = P.rng, D = P.duration;
    for (let t = 0; t < D; t += 6) P.add({i: 'bed', t, v: 0.7, d: 8, f: 380 + rng() * 120});
    let t = rng() * 0.6;
    while (t < D) { // sorl: överlappande röster i olika riktning
      const female = rng() < 0.45;
      const d = between(rng, 1.6, 4.2);
      P.add({i: 'talker', t, v: between(rng, 0.35, 0.75), d, p: female ? between(rng, 175, 235) : between(rng, 95, 140), fs: female ? 1.16 : 1,
        sd: Math.floor(rng() * 4294967296), pan: between(rng, -0.8, 0.8)});
      t += between(rng, 0.35, 1.2);
    }
    for (let c = rng() * 2; c < D; c += between(rng, 0.8, 2.6)) chipCluster(P, c, between(rng, -0.7, 0.7), 0.5);
    for (let s = between(rng, 2, 6); s < D; s += between(rng, 5, 11)) {
      P.add({i: 'slot', t: s, v: between(rng, 0.3, 0.6), d: 2.2, sd: Math.floor(rng() * 4294967296), pan: between(rng, -0.9, 0.9)});
    }
    if (rng() < 0.35) P.add({i: 'clink', t: between(rng, 1, D - 1), m: between(rng, 98, 104), v: 0.3, pan: between(rng, -0.6, 0.6)});
  },
  salong(P) {
    const rng = P.rng, D = P.duration;
    for (let t = 0; t < D; t += 6) P.add({i: 'bed', t, v: 0.5, d: 8, f: 300 + rng() * 80});
    let t = rng() * 2;
    while (t < D) {
      const female = rng() < 0.45;
      const d = between(rng, 1.4, 3.2);
      P.add({i: 'talker', t, v: between(rng, 0.22, 0.42), d, p: female ? between(rng, 170, 220) : between(rng, 92, 130), fs: female ? 1.15 : 1,
        sd: Math.floor(rng() * 4294967296), pan: between(rng, -0.6, 0.6)});
      t += d + between(rng, 0.4, 3.2);
    }
    const shuffleAt = between(rng, 1, Math.max(2, D - 6));
    if (rng() < 0.7) P.add({i: 'shuffle', t: shuffleAt, v: 0.55, d: 4, sd: Math.floor(rng() * 4294967296), pan: -0.15});
    for (let c = rng() * 4 + 1; c < D; c += between(rng, 2.5, 6)) {
      if (Math.abs(c - shuffleAt) < 4.5) continue;
      if (rng() < 0.5) chipCluster(P, c, between(rng, -0.5, 0.5), 0.42);
      else for (let n = 0, f = c; n < 2 + Math.floor(rng() * 3); n++, f += between(rng, 0.25, 0.6)) {
        P.add({i: 'flick', t: f, v: between(rng, 0.3, 0.45), pan: between(rng, -0.3, 0.3)});
      }
    }
    if (rng() < 0.5) P.add({i: 'clink', t: between(rng, 1, D - 1), m: between(rng, 97, 103), v: 0.3, pan: between(rng, -0.5, 0.5)});
    if (rng() < 0.3) P.add({i: 'slot', t: between(rng, 1, D - 3), v: 0.18, d: 2.2, sd: Math.floor(rng() * 4294967296), pan: pick(rng, [-0.9, 0.9])});
  },
};

function chipCluster(P, t, pan, v) {
  const rng = P.rng;
  const kind = rng();
  const count = kind < 0.55 ? 1 + Math.floor(rng() * 3) : kind < 0.85 ? 3 + Math.floor(rng() * 5) : 8 + Math.floor(rng() * 8);
  const gap = kind < 0.85 ? between(rng, 0.035, 0.09) : between(rng, 0.045, 0.065);
  const f = between(rng, 2300, 3600);
  for (let n = 0; n < count; n++) {
    P.add({i: 'chip', t: t + n * gap * between(rng, 0.8, 1.2), v: v * between(rng, 0.6, 1) * (kind > 0.85 ? 0.7 : 1), f: f * between(rng, 0.94, 1.06), pan});
  }
}

const TRACKS = {
  lounge: {bpm: 92, swing: 0.64, bars: 8, keys: [5, 10, 3, 0], progs: JAZZ, level: 0.798, tone: 7500, room: 0.28},
  bossa: {bpm: 128, swing: 0.53, bars: 8, keys: [2, 5, 7, 0], progs: BOSSA, level: 1.1, tone: 7500, room: 0.22},
  pianobar: {bpm: 64, swing: 0.6, bars: 8, keys: [3, 1, 8, 5], progs: BALLAD, level: 1.39, tone: 8000, room: 0.36},
  monaco: {bpm: 70, swing: 0.5, bars: 8, keys: [2, 0, 9, 7], progs: ELEGANT, level: 1.83, tone: 6500, room: 0.42},
  swing: {bpm: 138, swing: 0.66, bars: 8, keys: [10, 5, 0, 3], progs: SWING, level: 0.734, tone: 7500, room: 0.24},
  chill: {bpm: 82, swing: 0.5, swing16: 0.58, bars: 8, keys: [2, 5, 9, 0], progs: SOFT, level: 1.01, tone: 6500, room: 0.26},
  nattklubb: {bpm: 120, swing: 0.5, swing16: 0.54, bars: 8, keys: [9, 2, 7, 4], progs: DEEP, level: 1.05, tone: 4200, room: 0.2},
  vegas: {bpm: 106, swing: 0.5, bars: 8, keys: [9, 4, 2, 7], progs: NEON, level: 2.52, tone: 6000, room: 0.24, delay: 0.75},
  kasinogolv: {bpm: 60, bars: 4, keys: [0], level: 6.15, tone: 7000, room: 0.5},
  salong: {bpm: 60, bars: 5, keys: [0], level: 12.6, tone: 6000, room: 0.4},
};
for (const [id, def] of Object.entries(TRACKS)) Object.assign(def, {id, hash: hashString(id), style: STYLES[id], duration: def.bars * 4 * 60 / def.bpm});

// Kanaler per spår: nivå, panorering, rumsklang och eko.
const CHANNELS = {
  piano: {g: 0.9, p: 0.05, s: 0.3}, left: {g: 0.85, p: -0.12, s: 0.32}, lead: {g: 0.75, p: 0.15, s: 0.34},
  rhodes: {g: 0.9, p: -0.1, s: 0.24}, stab: {g: 0.7, p: 0.1, s: 0.3, dl: 0.35}, pluck: {g: 0.85, p: -0.18, s: 0.26},
  bass: {g: 0.6, p: 0, s: 0.05}, pad: {g: 0.6, p: 0, s: 0.4}, strings: {g: 0.75, p: 0.12, s: 0.45},
  cello: {g: 0.55, p: -0.2, s: 0.4}, violin: {g: 0.55, p: 0.25, s: 0.5}, bell: {g: 0.6, p: 0.2, s: 0.4},
  sparkle: {g: 0.4, p: 0.4, s: 0.6, dl: 0.5},
  kick: {g: 0.5, p: 0, s: 0.02}, snare: {g: 0.55, p: 0.06, s: 0.18}, hat: {g: 0.35, p: 0.22, s: 0.08},
  ride: {g: 0.32, p: 0.28, s: 0.12}, brush: {g: 0.5, p: 0.1, s: 0.14}, shaker: {g: 0.3, p: -0.3, s: 0.1},
  talker: {g: 0.8, p: 0, s: 0.55}, bed: {g: 0.9, p: 0, s: 0.3}, chip: {g: 0.55, p: 0, s: 0.32},
  slot: {g: 0.28, p: 0, s: 0.75}, shuffle: {g: 0.6, p: -0.1, s: 0.22}, flick: {g: 0.5, p: 0, s: 0.22},
  clink: {g: 0.35, p: 0, s: 0.45},
};
const TRACK_CHANNELS = {
  vegas: {lead: {g: 0.4, p: 0.2, s: 0.2, dl: 0.45}, pad: {g: 0.5, p: 0, s: 0.35}, bass: {g: 0.3, p: 0, s: 0.03}, kick: {g: 0.36, p: 0, s: 0.02}},
  nattklubb: {bass: {g: 0.4, p: 0, s: 0.04}, kick: {g: 0.36, p: 0, s: 0.02}, pad: {g: 0.5, p: 0, s: 0.4}, hat: {g: 0.9, p: 0.22, s: 0.1}, shaker: {g: 0.7, p: -0.3, s: 0.1}, stab: {g: 0.9, p: 0.1, s: 0.3, dl: 0.35}},
  chill: {bass: {g: 0.45, p: 0, s: 0.05}, kick: {g: 0.4, p: 0, s: 0.02}, hat: {g: 0.9, p: 0.22, s: 0.08}, rhodes: {g: 1, p: -0.1, s: 0.24}},
  bossa: {bass: {g: 0.45, p: 0, s: 0.05}, lead: {g: 0.55, p: 0.2, s: 0.4}, shaker: {g: 0.4, p: -0.3, s: 0.1}},
  kasinogolv: {chip: {g: 0.3, p: 0, s: 0.35}, talker: {g: 1, p: 0, s: 0.55}},
  salong: {chip: {g: 0.16, p: 0, s: 0.35}, flick: {g: 0.2, p: 0, s: 0.25}, shuffle: {g: 0.3, p: -0.1, s: 0.25},
    clink: {g: 0.15, p: 0, s: 0.45}, talker: {g: 1.1, p: 0, s: 0.55}, slot: {g: 0.15, p: 0, s: 0.75}},
};

// ---------------------------------------------------------------- ljudkällor per kontext
const contextCache = new WeakMap();
function cacheFor(context) {
  let cache = contextCache.get(context);
  if (!cache) contextCache.set(context, cache = {waves: new Map(), noise: null, room: null});
  return cache;
}
const WAVE_SHAPES = {
  piano: n => [1, 0.62, 0.36, 0.24, 0.17, 0.12, 0.08, 0.06, 0.04, 0.03, 0.02, 0.015][n - 1] ?? 0,
  nylon: n => n > 14 ? 0 : Math.abs(Math.sin(n * Math.PI * 0.19)) / Math.pow(n, 1.15),
  harp: n => n > 10 ? 0 : Math.abs(Math.sin(n * Math.PI * 0.35)) / Math.pow(n, 1.4),
  bass: n => [1, 0.42, 0.18, 0.09, 0.05, 0.03][n - 1] ?? 0,
};
function wave(context, name) {
  const cache = cacheFor(context);
  if (!cache.waves.has(name)) {
    const size = 20, real = new Float32Array(size), imag = new Float32Array(size);
    for (let n = 1; n < size; n++) imag[n] = WAVE_SHAPES[name](n);
    cache.waves.set(name, context.createPeriodicWave(real, imag));
  }
  return cache.waves.get(name);
}
function noiseBuffer(context) {
  const cache = cacheFor(context);
  if (!cache.noise) {
    const length = Math.floor(context.sampleRate * 2);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0), rng = mulberry32(0xC0FFEE);
    for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
    cache.noise = buffer;
  }
  return cache.noise;
}
// Rumsklangens impulssvar räknas en gång per samplingsfrekvens.
const roomData = new Map();
function roomImpulse(sampleRate) {
  if (roomData.has(sampleRate)) return roomData.get(sampleRate);
  const seconds = 2.4, length = Math.floor(sampleRate * seconds), predelay = Math.floor(sampleRate * 0.018);
  const channels = [0, 1].map(channel => {
    const rng = mulberry32(0xA11CE + channel), data = new Float32Array(length);
    let low = 0;
    for (let i = predelay; i < length; i++) {
      const time = (i - predelay) / sampleRate;
      const damp = 0.85 * Math.exp(-time * 1.8) + 0.08; // högre frekvenser klingar av snabbare
      low += damp * ((rng() * 2 - 1) - low);
      data[i] = low * Math.exp(-time * 6.9 / 1.9) * Math.min(1, (i - predelay) / (sampleRate * 0.004));
    }
    for (const [ms, gain] of [[7, 0.5], [13, 0.35], [21, 0.3], [29, 0.22], [37, 0.18], [52, 0.12]]) {
      const at = predelay + Math.floor(sampleRate * ms / 1000 * (channel ? 1.09 : 1));
      if (at < length) data[at] += gain * (rng() < 0.5 ? -1 : 1);
    }
    return data;
  });
  roomData.set(sampleRate, channels);
  return channels;
}
function roomBuffer(context) {
  const cache = cacheFor(context);
  if (!cache.room) {
    const [left, right] = roomImpulse(context.sampleRate);
    const buffer = context.createBuffer(2, left.length, context.sampleRate);
    buffer.getChannelData(0).set(left);
    buffer.getChannelData(1).set(right);
    cache.room = buffer;
  }
  return cache.room;
}

// ---------------------------------------------------------------- buss per spår och destination
const MAX_VOICES = 24;
const busCache = new WeakMap();
function busFor(context, destination, def) {
  let buses = busCache.get(destination);
  if (!buses) busCache.set(destination, buses = new Map());
  if (buses.has(def.id)) return buses.get(def.id);
  const sum = context.createGain();
  const tone = context.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = def.tone; tone.Q.value = 0.5;
  const highpass = context.createBiquadFilter();
  highpass.type = 'highpass'; highpass.frequency.value = 55; highpass.Q.value = 0.6;
  const level = context.createGain();
  level.gain.value = def.level;
  sum.connect(tone); tone.connect(highpass); highpass.connect(level); level.connect(destination);
  // Sänden summeras till mono: rumsklangen faltas två gånger i stället för fyra.
  const roomIn = context.createGain();
  roomIn.channelCount = 1; roomIn.channelCountMode = 'explicit'; roomIn.channelInterpretation = 'speakers';
  const room = context.createConvolver();
  room.buffer = roomBuffer(context);
  roomIn.connect(room);
  const roomReturn = context.createGain();
  roomReturn.gain.value = def.room;
  room.connect(roomReturn); roomReturn.connect(sum);
  let delay = null;
  if (def.delay) {
    delay = context.createDelay(2);
    delay.delayTime.value = 60 / def.bpm * def.delay;
    const feedback = context.createGain(), filter = context.createBiquadFilter();
    feedback.gain.value = 0.32; filter.type = 'lowpass'; filter.frequency.value = 2200;
    delay.connect(filter); filter.connect(feedback); feedback.connect(delay); filter.connect(sum);
  }
  const bus = {sum, room: roomIn, delay, channels: new Map(), voices: [], def};
  buses.set(def.id, bus);
  return bus;
}
function channelFor(context, bus, name) {
  if (bus.channels.has(name)) return bus.channels.get(name);
  const spec = TRACK_CHANNELS[bus.def.id]?.[name] ?? CHANNELS[name] ?? CHANNELS.piano;
  const input = context.createGain();
  input.gain.value = spec.g;
  const pan = context.createStereoPanner();
  pan.pan.value = spec.p;
  input.connect(pan); pan.connect(bus.sum);
  const send = context.createGain();
  send.gain.value = spec.s;
  pan.connect(send); send.connect(bus.room);
  if (spec.dl && bus.delay) {
    const echo = context.createGain();
    echo.gain.value = spec.dl;
    pan.connect(echo); echo.connect(bus.delay);
  }
  bus.channels.set(name, input);
  return input;
}

// ---------------------------------------------------------------- röster
const SILENT = 0.0001;
function release(nodes, sources, end) {
  for (const source of sources) source.stop(end);
  sources[0].onended = () => { for (const node of nodes) { try { node.disconnect(); } catch { /* redan frikopplad */ } } };
}
function osc(context, type, frequency, detune = 0) {
  const node = context.createOscillator();
  if (typeof type === 'string') node.type = type; else node.setPeriodicWave(type);
  node.frequency.value = frequency;
  node.detune.value = detune;
  return node;
}
// Filterparametrar räknas en gång per block (k-rate) i stället för per sampel:
// svepen är långsamma och datorn slipper räkna om koefficienterna hela tiden.
function filter(context, type, frequency, q = 0.7) {
  const node = context.createBiquadFilter();
  node.type = type;
  for (const param of [node.frequency, node.Q, node.detune, node.gain]) {
    try { if ('automationRate' in param) param.automationRate = 'k-rate'; } catch { /* äldre webbläsare */ }
  }
  node.frequency.value = frequency; node.Q.value = q;
  return node;
}
function gain(context, value = 0) {
  const node = context.createGain();
  node.gain.value = value;
  return node;
}
function noise(context, rngValue) {
  const node = context.createBufferSource();
  node.buffer = noiseBuffer(context);
  node.loop = true;
  node.loopStart = 0;
  node.loopEnd = node.buffer.duration;
  node.offsetSeconds = rngValue * 1.5;
  return node;
}
function startNoise(node, t) { node.start(t, node.offsetSeconds ?? 0); }
// Anslag, avklingning mot "stopAt", sedan exponentiell släppning till noll.
function decayEnvelope(param, t, peak, attack, tau, stopAt, rel) {
  const knee = t + attack;
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, knee);
  const held = Math.max(SILENT, peak * Math.exp(-Math.max(0, stopAt - knee) / tau));
  if (stopAt > knee + 0.001) param.exponentialRampToValueAtTime(held, stopAt);
  param.exponentialRampToValueAtTime(SILENT, stopAt + rel);
  param.linearRampToValueAtTime(0, stopAt + rel + 0.01);
}
function sustainEnvelope(param, t, peak, attack, stopAt, rel) {
  const knee = Math.min(t + attack, stopAt);
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, knee);
  if (stopAt > knee + 0.001) param.setValueAtTime(peak, stopAt);
  param.exponentialRampToValueAtTime(SILENT, stopAt + rel);
  param.linearRampToValueAtTime(0, stopAt + rel + 0.01);
}
function panned(context, out, pan) {
  if (pan === undefined) return {node: out, extra: []};
  const node = context.createStereoPanner();
  node.pan.value = clamp(pan, -1, 1);
  node.connect(out);
  return {node, extra: [node]};
}

const pianoRing = m => clamp(6.5 - (m - 36) * 0.075, 1.2, 6.5);
const INSTRUMENTS = {
  piano: {
    tail: ev => Math.max(0.08, Math.min(ev.d, pianoRing(ev.m))) + 0.3,
    play(context, out, ev, t) {
      const f = hz(ev.m), ring = pianoRing(ev.m), stopAt = t + Math.max(0.08, Math.min(ev.d, ring));
      const shape = wave(context, 'piano');
      const a = osc(context, shape, f, 2.5), b = osc(context, shape, f * 1.0006, -2.5);
      const lp = filter(context, 'lowpass', 1000, 0.5), amp = gain(context);
      lp.frequency.setValueAtTime(Math.min(12000, f * (4 + 9 * ev.v)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.min(6000, Math.max(f * 1.6, 380)), t + Math.min(1.5, ring * 0.5));
      a.connect(lp); b.connect(lp); lp.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, 0.16 * ev.v, 0.004, ring * 0.32, stopAt, 0.28);
      a.start(t); b.start(t);
      release([a, b, lp, amp], [a, b], stopAt + 0.3);
    },
  },
  rhodes: {
    tail: ev => ev.d + 0.4,
    play(context, out, ev, t) {
      const f = hz(ev.m), stopAt = t + Math.max(0.08, ev.d);
      const carrier = osc(context, 'sine', f), mod = osc(context, 'sine', f), depth = gain(context), amp = gain(context);
      const tine = osc(context, 'sine', f * 7.02), tineGain = gain(context);
      depth.gain.setValueAtTime(f * (1.2 + 1.8 * ev.v), t);
      depth.gain.exponentialRampToValueAtTime(f * 0.18, t + 1.4);
      mod.connect(depth); depth.connect(carrier.frequency);
      tine.connect(tineGain); tineGain.connect(amp);
      decayEnvelope(tineGain.gain, t, 0.05 * ev.v, 0.002, 0.07, t + 0.12, 0.05);
      carrier.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, 0.15 * ev.v, 0.004, 2.6, stopAt, 0.35);
      for (const node of [carrier, mod, tine]) node.start(t);
      tine.stop(t + 0.2);
      release([carrier, mod, tine, depth, amp, tineGain], [carrier, mod], stopAt + 0.4);
    },
  },
  pluck: {
    tail: ev => Math.min(ev.d, ev.k === 'harp' ? 1.7 : 1.6) + 0.25,
    play(context, out, ev, t) {
      const f = hz(ev.m), harp = ev.k === 'harp', stopAt = t + Math.max(0.08, Math.min(ev.d, harp ? 1.7 : 1.6));
      const source = osc(context, wave(context, harp ? 'harp' : 'nylon'), f);
      const lp = filter(context, 'lowpass', 1000, 0.9), amp = gain(context);
      lp.frequency.setValueAtTime(Math.min(9000, f * (harp ? 8 : 9)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f * 2.2, 500), t + (harp ? 0.9 : 0.6));
      source.connect(lp); lp.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, (harp ? 0.15 : 0.19) * ev.v, 0.003, harp ? 0.9 : 0.55, stopAt, 0.2);
      source.start(t);
      release([source, lp, amp], [source], stopAt + 0.25);
    },
  },
  bass: {
    tail: ev => ev.d + 0.2,
    play(context, out, ev, t) {
      const f = hz(ev.m), stopAt = t + Math.max(0.06, ev.d), kind = ev.k ?? 'upright';
      const source = kind === 'synth' ? osc(context, 'sawtooth', f) : kind === 'sub' ? osc(context, 'triangle', f) : osc(context, wave(context, 'bass'), f);
      const lp = filter(context, 'lowpass', 400, kind === 'synth' ? 3 : 0.7), amp = gain(context);
      lp.frequency.setValueAtTime(kind === 'synth' ? 1400 : 900, t);
      lp.frequency.exponentialRampToValueAtTime(kind === 'synth' ? 260 : 320, t + 0.22);
      source.connect(lp); lp.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, (kind === 'sub' ? 0.42 : kind === 'synth' ? 0.2 : 0.36) * ev.v, kind === 'upright' ? 0.012 : 0.008,
        kind === 'upright' ? 0.75 : 1.2, stopAt, 0.12);
      source.start(t);
      release([source, lp, amp], [source], stopAt + 0.2);
    },
  },
  pad: {
    tail: ev => ev.d + 1.5,
    play(context, out, ev, t) {
      const f = hz(ev.m), stopAt = t + ev.d, type = ev.k === 'saw' ? 'sawtooth' : 'square';
      const a = osc(context, 'sawtooth', f, -7), b = osc(context, type, f, 7);
      const cutoff = (ev.k === 'saw' ? 1000 : 700) * (0.85 + (ev.m % 7) * 0.05);
      const lp = filter(context, 'lowpass', cutoff, 1.1), amp = gain(context);
      lp.frequency.setValueAtTime(cutoff * 0.7, t);
      lp.frequency.linearRampToValueAtTime(cutoff * 1.5, t + ev.d * 0.55);
      lp.frequency.linearRampToValueAtTime(cutoff * 0.8, stopAt + 1.4);
      a.connect(lp); b.connect(lp); lp.connect(amp); amp.connect(out);
      sustainEnvelope(amp.gain, t, 0.05 * ev.v, 1.1, stopAt, 1.4);
      for (const node of [a, b]) node.start(t);
      release([a, b, lp, amp], [a, b], stopAt + 1.5);
    },
  },
  strings: {
    tail: ev => ev.d + 1.6,
    play(context, out, ev, t) {
      const f = hz(ev.m), stopAt = t + ev.d;
      const voices = [-9, 8].map(cents => osc(context, 'sawtooth', f, cents));
      const lp = filter(context, 'lowpass', Math.min(5000, 900 + f * 1.6), 0.4), amp = gain(context);
      const nodes = [...voices, lp, amp], sources = [...voices];
      if (ev.c === 'violin') { // vibrato som kommer in efter anslaget
        const vib = osc(context, 'sine', 5.1), vibDepth = gain(context, 0);
        vibDepth.gain.setValueAtTime(0, t);
        vibDepth.gain.linearRampToValueAtTime(8, t + 0.8);
        vib.connect(vibDepth);
        for (const voice of voices) vibDepth.connect(voice.detune);
        nodes.push(vib, vibDepth); sources.push(vib);
      }
      for (const voice of voices) voice.connect(lp);
      lp.connect(amp); amp.connect(out);
      sustainEnvelope(amp.gain, t, 0.055 * ev.v, 0.75, stopAt, 1.5);
      for (const node of sources) node.start(t);
      release(nodes, sources, stopAt + 1.6);
    },
  },
  bell: {
    tail: ev => Math.min(ev.d, 2) + 0.4,
    play(context, out, ev, t) {
      const f = hz(ev.m), stopAt = t + Math.max(0.1, Math.min(ev.d, 2));
      const carrier = osc(context, 'sine', f), mod = osc(context, 'sine', f * 4), depth = gain(context), amp = gain(context);
      depth.gain.setValueAtTime(f * 1.2, t);
      depth.gain.exponentialRampToValueAtTime(f * 0.05, t + 0.6);
      mod.connect(depth); depth.connect(carrier.frequency); carrier.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, 0.13 * ev.v, 0.003, 1.1, stopAt, 0.35);
      carrier.start(t); mod.start(t);
      release([carrier, mod, depth, amp], [carrier, mod], stopAt + 0.4);
    },
  },
  lead: {
    tail: ev => ev.d + 0.15,
    play(context, out, ev, t) {
      const f = hz(ev.m), stopAt = t + Math.max(0.05, ev.d);
      const source = osc(context, 'square', f), lp = filter(context, 'lowpass', 1000, 2), amp = gain(context);
      lp.frequency.setValueAtTime(Math.min(8000, f * 5), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.2, 300), t + 0.18);
      source.connect(lp); lp.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, 0.07 * ev.v, 0.004, 0.3, stopAt, 0.1);
      source.start(t);
      release([source, lp, amp], [source], stopAt + 0.15);
    },
  },
  kick: {
    tail: () => 0.5,
    play(context, out, ev, t) {
      const source = osc(context, 'sine', 100), amp = gain(context);
      source.frequency.setValueAtTime(105, t);
      source.frequency.exponentialRampToValueAtTime(44, t + 0.11);
      source.connect(amp); amp.connect(out);
      decayEnvelope(amp.gain, t, 0.55 * ev.v, 0.003, 0.11, t + 0.32, 0.12);
      source.start(t);
      release([source, amp], [source], t + 0.47);
    },
  },
  snare: {
    tail: () => 0.3,
    play(context, out, ev, t) {
      const kind = ev.k ?? 'soft', rng = mulberry32(Math.floor(t * 1000) + 7);
      const source = noise(context, rng());
      const band = filter(context, 'bandpass', kind === 'rim' ? 2200 : kind === 'clap' ? 1300 : kind === 'gated' ? 1800 : 1600, kind === 'rim' ? 1.4 : 0.8);
      const amp = gain(context);
      source.connect(band); band.connect(amp); amp.connect(out);
      const nodes = [source, band, amp], sources = [source];
      let end;
      if (kind === 'clap') {
        const peak = 0.3 * ev.v;
        amp.gain.setValueAtTime(0, t);
        for (const offset of [0, 0.011, 0.022]) {
          amp.gain.linearRampToValueAtTime(peak, t + offset + 0.002);
          amp.gain.linearRampToValueAtTime(peak * 0.25, t + offset + 0.009);
        }
        amp.gain.exponentialRampToValueAtTime(SILENT, t + 0.2);
        amp.gain.linearRampToValueAtTime(0, t + 0.21);
        end = t + 0.22;
      } else if (kind === 'gated') {
        sustainEnvelope(amp.gain, t, 0.22 * ev.v, 0.002, t + 0.12, 0.04);
        end = t + 0.18;
      } else {
        decayEnvelope(amp.gain, t, (kind === 'rim' ? 0.25 : 0.22) * ev.v, 0.002, kind === 'rim' ? 0.02 : 0.05, t + (kind === 'rim' ? 0.05 : 0.14), 0.05);
        end = t + (kind === 'rim' ? 0.11 : 0.2);
        const body = osc(context, 'triangle', kind === 'rim' ? 820 : 190), bodyAmp = gain(context);
        body.connect(bodyAmp); bodyAmp.connect(out);
        decayEnvelope(bodyAmp.gain, t, (kind === 'rim' ? 0.18 : 0.16) * ev.v, 0.002, 0.03, t + 0.06, 0.03);
        body.start(t);
        nodes.push(body, bodyAmp); sources.push(body);
      }
      startNoise(source, t);
      release(nodes, sources, end);
    },
  },
  hat: {
    tail: ev => (ev.d ?? 0.05) + 0.06,
    play(context, out, ev, t) {
      const source = noise(context, (t * 7.31) % 1), hp = filter(context, 'highpass', ev.f ?? 7000, 0.7), amp = gain(context);
      source.connect(hp); hp.connect(amp); amp.connect(out);
      const d = ev.d ?? 0.05;
      decayEnvelope(amp.gain, t, 0.13 * ev.v, 0.002, d * 0.5, t + d, 0.04);
      startNoise(source, t);
      release([source, hp, amp], [source], t + d + 0.06);
    },
  },
  ride: {
    tail: () => 0.65,
    play(context, out, ev, t) {
      const source = noise(context, (t * 3.77) % 1), band = filter(context, 'bandpass', 7200, 1.2), amp = gain(context);
      const ping = osc(context, 'sine', 5120), ping2 = osc(context, 'sine', 7430), pingAmp = gain(context);
      source.connect(band); band.connect(amp); ping.connect(pingAmp); ping2.connect(pingAmp); pingAmp.connect(amp); amp.connect(out);
      decayEnvelope(pingAmp.gain, t, 0.12, 0.001, 0.15, t + 0.3, 0.1);
      decayEnvelope(amp.gain, t, 0.16 * ev.v, 0.002, 0.25, t + 0.5, 0.12);
      startNoise(source, t); ping.start(t); ping2.start(t);
      release([source, band, amp, ping, ping2, pingAmp], [source, ping, ping2], t + 0.64);
    },
  },
  brush: {
    tail: ev => (ev.k === 'swish' ? ev.d ?? 0.6 : 0.1) + 0.1,
    play(context, out, ev, t) {
      const swish = ev.k === 'swish';
      const source = noise(context, (t * 5.13) % 1), band = filter(context, 'bandpass', swish ? 3400 : 4800, swish ? 0.5 : 0.8), amp = gain(context);
      source.connect(band); band.connect(amp); amp.connect(out);
      if (swish) {
        const d = ev.d ?? 0.6;
        band.frequency.setValueAtTime(2600, t);
        band.frequency.linearRampToValueAtTime(4200, t + d * 0.6);
        amp.gain.setValueAtTime(0, t);
        amp.gain.linearRampToValueAtTime(0.06 * ev.v, t + d * 0.25);
        amp.gain.exponentialRampToValueAtTime(SILENT, t + d);
        amp.gain.linearRampToValueAtTime(0, t + d + 0.01);
        startNoise(source, t);
        release([source, band, amp], [source], t + d + 0.05);
      } else {
        decayEnvelope(amp.gain, t, 0.2 * ev.v, 0.002, 0.025, t + 0.06, 0.03);
        startNoise(source, t);
        release([source, band, amp], [source], t + 0.1);
      }
    },
  },
  grains: {
    tail: ev => ev.hits[ev.hits.length - 1][0] + ev.hits[ev.hits.length - 1][2] + 0.05,
    play(context, out, ev, t) {
      const source = noise(context, (t * 2.71) % 1), shape = filter(context, ev.type, ev.f, ev.q), amp = gain(context);
      source.connect(shape); shape.connect(amp); amp.connect(out);
      const g = amp.gain;
      g.setValueAtTime(0, t);
      let free = t;
      ev.hits.forEach(([offset, v, decay], n) => {
        const at = Math.max(free, t + offset), next = ev.hits[n + 1] ? t + ev.hits[n + 1][0] : Infinity;
        const attack = ev.type === 'bandpass' ? 0.012 : 0.002, end = Math.min(at + attack + decay, next - 0.002);
        if (end <= at + attack + 0.002) return;
        g.setValueAtTime(0, at);
        g.linearRampToValueAtTime(0.11 * v, at + attack);
        g.exponentialRampToValueAtTime(Math.max(SILENT, 0.11 * v * Math.exp(-(end - at - attack) / (decay * 0.4))), end - 0.001);
        g.linearRampToValueAtTime(0, end);
        free = end;
      });
      startNoise(source, t);
      release([source, shape, amp], [source], free + 0.02);
    },
  },
  shaker: {
    tail: () => 0.12,
    play(context, out, ev, t) {
      const source = noise(context, (t * 9.7) % 1), band = filter(context, 'bandpass', 5600, 1.1), amp = gain(context);
      source.connect(band); band.connect(amp); amp.connect(out);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(0.1 * ev.v, t + 0.018);
      amp.gain.exponentialRampToValueAtTime(SILENT, t + 0.09);
      amp.gain.linearRampToValueAtTime(0, t + 0.1);
      startNoise(source, t);
      release([source, band, amp], [source], t + 0.11);
    },
  },
  // Sorl: brus och ett mjukt röstband genom två formantfilter, stavelse för stavelse.
  talker: {
    tail: ev => ev.d + 0.1,
    play(context, out, ev, t) {
      const rng = mulberry32(ev.sd), end = t + ev.d;
      const VOWELS = [[730, 1090], [530, 1840], [300, 2250], [570, 840], [320, 900], [660, 1720], [640, 1190], [490, 1350]];
      const breath = noise(context, rng()), voice = osc(context, 'sawtooth', ev.p);
      const breathGain = gain(context, 0.55), voiceGain = gain(context, 0.16);
      const f1 = filter(context, 'bandpass', 600, 5), f2 = filter(context, 'bandpass', 1400, 7), f2Gain = gain(context, 0.55);
      const amp = gain(context), lp = filter(context, 'lowpass', 1900, 0.5);
      const {node: target, extra} = panned(context, out, ev.pan);
      breath.connect(breathGain); voice.connect(voiceGain);
      for (const g of [breathGain, voiceGain]) { g.connect(f1); g.connect(f2); }
      f1.connect(amp); f2.connect(f2Gain); f2Gain.connect(amp); amp.connect(lp); lp.connect(target);
      let s = t + 0.04;
      const first = pick(rng, VOWELS);
      f1.frequency.setValueAtTime(first[0] * ev.fs, t);
      f2.frequency.setValueAtTime(first[1] * ev.fs, t);
      voice.frequency.setValueAtTime(ev.p, t);
      amp.gain.setValueAtTime(0, t);
      const peakBase = 0.28 * ev.v;
      while (s < end - 0.25) {
        const length = between(rng, 0.11, 0.3), vowel = pick(rng, VOWELS), peak = peakBase * between(rng, 0.5, 1);
        f1.frequency.setTargetAtTime(vowel[0] * ev.fs, s, 0.03);
        f2.frequency.setTargetAtTime(vowel[1] * ev.fs, s, 0.03);
        voice.frequency.setTargetAtTime(ev.p * (1 + between(rng, -0.08, 0.14) - 0.08 * (s - t) / ev.d), s, 0.05);
        amp.gain.linearRampToValueAtTime(peak * 0.2, s);
        amp.gain.linearRampToValueAtTime(peak, s + 0.045);
        amp.gain.linearRampToValueAtTime(peak * 0.65, s + length * 0.85);
        s += length;
        if (rng() < 0.14) { amp.gain.linearRampToValueAtTime(peakBase * 0.04, s + 0.06); s += between(rng, 0.12, 0.35); }
      }
      amp.gain.linearRampToValueAtTime(0, Math.max(s, t + 0.1) + 0.08);
      startNoise(breath, t); voice.start(t);
      const stop = Math.max(s, t + 0.1) + 0.1;
      release([breath, voice, breathGain, voiceGain, f1, f2, f2Gain, amp, lp, ...extra], [breath, voice], stop);
    },
  },
  bed: {
    tail: ev => ev.d + 0.05,
    play(context, out, ev, t) {
      const source = noise(context, (t * 0.731) % 1), low = filter(context, 'lowpass', ev.f, 0.5), mid = filter(context, 'bandpass', 900, 0.6);
      const midGain = gain(context, 0.18), amp = gain(context);
      source.connect(low); source.connect(mid); mid.connect(midGain); low.connect(amp); midGain.connect(amp); amp.connect(out);
      const peak = 0.11 * ev.v, end = t + ev.d;
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(peak, t + 2);
      amp.gain.setValueAtTime(peak, end - 2);
      amp.gain.linearRampToValueAtTime(0, end);
      startNoise(source, t);
      release([source, low, mid, midGain, amp], [source], end + 0.02);
    },
  },
  chip: {
    tail: () => 0.12,
    play(context, out, ev, t) {
      const {node: target, extra} = panned(context, out, ev.pan);
      const amp = gain(context), partials = [1, 1.52, 2.31].map(ratio => osc(context, 'sine', ev.f * ratio));
      const click = noise(context, (t * 13.1) % 1), hp = filter(context, 'highpass', 3500, 0.7), clickAmp = gain(context);
      for (const [n, partial] of partials.entries()) {
        const g = gain(context);
        partial.connect(g); g.connect(amp);
        decayEnvelope(g.gain, t, [0.5, 0.3, 0.18][n], 0.001, [0.022, 0.014, 0.009][n], t + 0.05, 0.03);
        extra.push(g);
      }
      click.connect(hp); hp.connect(clickAmp); clickAmp.connect(amp);
      decayEnvelope(clickAmp.gain, t, 0.35, 0.0008, 0.004, t + 0.01, 0.01);
      amp.gain.value = 0.22 * ev.v;
      amp.connect(target);
      for (const partial of partials) partial.start(t);
      startNoise(click, t);
      release([...partials, click, hp, clickAmp, amp, ...extra], [...partials, click], t + 0.1);
    },
  },
  slot: {
    tail: ev => ev.d + 0.5,
    play(context, out, ev, t) {
      const rng = mulberry32(ev.sd), {node: target, extra} = panned(context, out, ev.pan);
      const lp = filter(context, 'lowpass', 2600, 0.5), bus = gain(context, 0.12 * ev.v);
      bus.connect(lp); lp.connect(target);
      const root = 72 + Math.floor(rng() * 7), steps = [0, 4, 7, 12, 16, 19, 24];
      const kind = rng(), count = 6 + Math.floor(rng() * 8), rate = between(rng, 0.07, 0.11);
      const nodes = [lp, bus, ...extra], sources = [];
      for (let n = 0; n < count; n++) {
        const step = kind < 0.4 ? steps[n % steps.length] : kind < 0.7 ? (n % 2 ? 7 : 12) : steps[(count - n) % steps.length];
        const at = t + n * rate, f = hz(root + step);
        const carrier = osc(context, 'sine', f), mod = osc(context, 'sine', f * 2), depth = gain(context, f * 0.6), amp = gain(context);
        mod.connect(depth); depth.connect(carrier.frequency); carrier.connect(amp); amp.connect(bus);
        decayEnvelope(amp.gain, at, 0.5, 0.002, 0.12, at + 0.3, 0.08);
        carrier.start(at); mod.start(at); carrier.stop(at + 0.4); mod.stop(at + 0.4);
        nodes.push(carrier, mod, depth, amp); sources.push(carrier, mod);
      }
      sources[sources.length - 2].onended = () => { for (const node of nodes) { try { node.disconnect(); } catch { /* redan frikopplad */ } } };
    },
  },
  // Kortblandning: en riffel av snabba kortsnärtar, sedan en bryggning och en knackning.
  shuffle: {
    tail: () => 4,
    play(context, out, ev, t) {
      const rng = mulberry32(ev.sd), {node: target, extra} = panned(context, out, ev.pan);
      const source = noise(context, rng()), band = filter(context, 'bandpass', 3200, 0.7), hp = filter(context, 'highpass', 900, 0.7), amp = gain(context);
      source.connect(hp); hp.connect(band); band.connect(amp); amp.connect(target);
      const g = amp.gain, peak = 0.32 * ev.v;
      g.setValueAtTime(0, t);
      let s = t + 0.02;
      for (let pass = 0; pass < 2; pass++) {
        const grains = 38 + Math.floor(rng() * 16), length = between(rng, 0.9, 1.3);
        for (let n = 0; n < grains; n++) {
          const x = n / grains, gap = Math.max(0.022, length / grains * (1.3 - 0.6 * Math.sin(Math.PI * x)));
          const a = peak * between(rng, 0.5, 1) * (0.6 + 0.4 * Math.sin(Math.PI * x));
          g.linearRampToValueAtTime(a, s + 0.0015);
          g.linearRampToValueAtTime(a * 0.2, s + 0.008);
          g.linearRampToValueAtTime(0, s + Math.min(0.02, gap - 0.001));
          s += gap;
        }
        s += between(rng, 0.25, 0.45);
        // bryggan: ett mjukt brus när korten faller ihop
        g.linearRampToValueAtTime(peak * 0.25, s + 0.12);
        g.linearRampToValueAtTime(0, s + 0.45);
        s += 0.6;
      }
      for (let n = 0; n < 2; n++) { // knacka ihop leken
        g.linearRampToValueAtTime(peak * 0.7, s + 0.002);
        g.linearRampToValueAtTime(0, s + 0.03);
        s += 0.14;
      }
      startNoise(source, t);
      release([source, band, hp, amp, ...extra], [source], Math.max(s + 0.05, t + 0.1));
    },
  },
  flick: {
    tail: () => 0.2,
    play(context, out, ev, t) {
      const {node: target, extra} = panned(context, out, ev.pan);
      const source = noise(context, (t * 4.19) % 1), band = filter(context, 'bandpass', 2600, 0.6), amp = gain(context);
      source.connect(band); band.connect(amp); amp.connect(target);
      band.frequency.setValueAtTime(3200, t);
      band.frequency.exponentialRampToValueAtTime(1500, t + 0.14);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(0.16 * ev.v, t + 0.004);
      amp.gain.linearRampToValueAtTime(0.05 * ev.v, t + 0.03);
      amp.gain.exponentialRampToValueAtTime(SILENT, t + 0.15);
      amp.gain.linearRampToValueAtTime(0, t + 0.16);
      startNoise(source, t);
      release([source, band, amp, ...extra], [source], t + 0.18);
    },
  },
  clink: {
    tail: () => 0.8,
    play(context, out, ev, t) {
      const {node: target, extra} = panned(context, out, ev.pan), f = hz(ev.m), amp = gain(context);
      const partials = [1, 2.76, 5.4].map(ratio => osc(context, 'sine', f * ratio));
      amp.connect(target);
      const gains = partials.map((partial, n) => {
        const g = gain(context);
        partial.connect(g); g.connect(amp);
        decayEnvelope(g.gain, t, [0.1, 0.05, 0.03][n] * ev.v, 0.001, [0.25, 0.12, 0.06][n], t + 0.6, 0.1);
        return g;
      });
      amp.gain.value = 1;
      for (const partial of partials) partial.start(t);
      release([...partials, ...gains, amp, ...extra], partials, t + 0.75);
    },
  },
};

// ---------------------------------------------------------------- schemaläggning
const phraseCache = new Map();
function phraseFor(def, seed, index) {
  const key = `${def.id}|${seed}|${index}`;
  let phrase = phraseCache.get(key);
  if (!phrase) {
    const p = new Phrase(def, seed, index);
    def.style(p);
    p.events.sort((x, y) => x.t - y.t);
    phrase = p.events;
    phraseCache.set(key, phrase);
    if (phraseCache.size > 12) phraseCache.delete(phraseCache.keys().next().value);
  }
  return phrase;
}

export function scheduleTrack(context, destination, id, {from, to, seed = 1, origin = 0} = {}) {
  const def = TRACKS[id];
  if (!def) throw Error('Okänt musikspår ' + id);
  if (!(Number.isFinite(from) && Number.isFinite(to)) || !(to > from)) return 0;
  const bus = busFor(context, destination, def);
  const first = Math.max(0, Math.floor((from - origin) / def.duration) - 1);
  const last = Math.floor((to - origin) / def.duration);
  // Händelser från angränsande fraser kan överlappa; spela dem i tidsordning.
  const due = [];
  for (let index = first; index <= last; index++) {
    const start = origin + index * def.duration;
    for (const ev of phraseFor(def, seed >>> 0, index)) {
      const at = start + ev.t;
      if (at >= to) break;
      if (at >= from) due.push([at, ev]);
    }
  }
  due.sort((x, y) => x[0] - y[0]);
  let scheduled = 0;
  for (const [at, ev] of due) {
    const instrument = INSTRUMENTS[ev.i];
    bus.voices = bus.voices.filter(end => end > at);
    if (bus.voices.length >= MAX_VOICES) continue;
    bus.voices.push(at + instrument.tail(ev));
    instrument.play(context, channelFor(context, bus, ev.c ?? ev.i), ev, at);
    scheduled++;
  }
  return scheduled;
}

// Masterkedjan: kompressor och begränsare före volymen, så att toppen hålls låg.
export const MUSIC_OUTPUT_TRIM = 0.28;
export function createMusicOutput(context, destination = context.destination) {
  const input = context.createGain();
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -18; compressor.knee.value = 10; compressor.ratio.value = 2.5;
  compressor.attack.value = 0.02; compressor.release.value = 0.3;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -6; limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.002; limiter.release.value = 0.12;
  const trim = context.createGain();
  trim.gain.value = MUSIC_OUTPUT_TRIM;
  const volume = context.createGain();
  volume.gain.value = 0;
  input.connect(compressor); compressor.connect(limiter); limiter.connect(trim); trim.connect(volume); volume.connect(destination);
  return {
    input,
    volume,
    setVolume(value, at = context.currentTime, glide = 0.06) {
      const level = clamp(Number(value) || 0, 0, 1);
      volume.gain.cancelScheduledValues(at);
      volume.gain.setTargetAtTime(level * level, at, glide);
    },
    disconnect() { try { volume.disconnect(); } catch { /* redan frikopplad */ } },
  };
}

// Schemaläggaren planerar en dryg sekund framåt från en 100 ms-timer: en huvudtråd som står still upp till så länge
// (en tung ram, en flikväxling) ger ingen lucka i musiken.
export const MUSIC_LOOKAHEAD = 1.2;
const LOOKAHEAD = MUSIC_LOOKAHEAD, TICK_MS = 100, CROSSFADE = 2, STOP_FADE = 1.5;
export function createTableMusic({createContext = () => new AudioContext(), onState = () => {}} = {}) {
  let context = null, output = null, timer = null, current = null, volume = DEFAULT_MUSIC_VOLUME, paused = false, plays = 0;
  let runners = [];
  const report = () => onState({current, volume, paused, playing: !!current && !paused});
  const ensure = () => {
    if (context && context.state !== 'closed') return true;
    try {
      context = createContext();
      output = createMusicOutput(context);
      output.setVolume(volume, context.currentTime, 0.01);
      return true;
    } catch {
      context = null; output = null;
      return false;
    }
  };
  const fade = (runner, target, seconds) => {
    const now = context.currentTime, g = runner.gain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(target, now + seconds);
  };
  const tick = () => {
    if (!context || paused) return;
    const now = context.currentTime, horizon = now + LOOKAHEAD;
    runners = runners.filter(runner => {
      if (runner.endAt !== null && now > runner.endAt + 0.1) {
        try { runner.gain.disconnect(); } catch { /* redan frikopplad */ }
        return false;
      }
      const until = runner.endAt === null ? horizon : Math.min(horizon, runner.endAt);
      if (runner.cursor < until) {
        try {
          scheduleTrack(context, runner.gain, runner.id, {from: Math.max(runner.cursor, now), to: until, seed: runner.seed, origin: runner.origin});
        } catch { /* en trasig röst får inte stoppa schemaläggaren */ }
        runner.cursor = until;
      }
      return true;
    });
    if (!runners.length) halt();
  };
  const run = () => { if (!timer && !paused) timer = setInterval(tick, TICK_MS); };
  const halt = () => { if (timer) clearInterval(timer); timer = null; };
  const retire = seconds => {
    for (const runner of runners) {
      if (runner.endAt !== null) continue;
      fade(runner, 0, seconds);
      runner.endAt = context.currentTime + seconds;
    }
  };
  return {
    play(id) {
      if (!isMusicTrack(id) || !ensure()) return false;
      if (context.state === 'suspended' && !paused) context.resume().catch(() => {});
      if (current === id && runners.some(runner => runner.id === id && runner.endAt === null)) return true;
      retire(CROSSFADE);
      const now = context.currentTime, gainNode = context.createGain();
      gainNode.gain.value = 0;
      gainNode.connect(output.input);
      const runner = {id, gain: gainNode, seed: mix(hashString(id), Date.now() >>> 0, ++plays), origin: now + 0.05, cursor: now + 0.05, endAt: null};
      gainNode.gain.setValueAtTime(0, now);
      gainNode.gain.linearRampToValueAtTime(1, now + CROSSFADE);
      runners.push(runner);
      current = id;
      tick();
      run();
      report();
      return true;
    },
    stop() {
      if (!context) { current = null; report(); return; }
      retire(STOP_FADE);
      current = null;
      report();
    },
    setVolume(value) {
      volume = clamp(Number(value) || 0, 0, 1);
      if (output) output.setVolume(volume, context.currentTime);
      report();
    },
    pause() {
      if (paused) return;
      paused = true;
      halt();
      if (context && context.state === 'running') context.suspend().catch(() => {});
      report();
    },
    resume() {
      if (!paused) return;
      paused = false;
      if (context && context.state === 'suspended') context.resume().catch(() => {});
      if (runners.length) { tick(); run(); }
      report();
    },
    get current() { return current; },
    get volume() { return volume; },
    close() {
      halt();
      runners = [];
      current = null;
      if (context) { const previous = context; context = null; output = null; previous.close().catch(() => {}); }
      report();
    },
  };
}
