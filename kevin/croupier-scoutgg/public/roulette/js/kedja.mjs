// Kedjan medan Astrid pratar (läppsynken, Emil 2 nov): vilka klipp som visas och när, lagd av servern och sidan på samma
// sätt (samma seed), så att arbetarens munlappar görs för exakt de kroppsrutor som syns (som blackjackens idle-chain.js).
//   laggKedja({ idle, forst, till, kast, seed })
//     idle   idle-klippens filnamn (idle_<handling>_f<rutor>_…)
//     forst  klippet som spelas nu: { fil, startAt } (serverns tid, ms)
//     till   kedjan räcker minst hit
//     kast   rundans kast om det kommer under svaret: { at, fil } (kastklippets filnamn, 90 rutor)
//     seed   svarets id
//   → [{ fil, startAt, endAt }]   (ett lugnt klipp som bryts av kastet slutar vid kastet)
// Reglerna är vila.mjs och spel.mjs: ett lugnt klipp (väntar/lugn) bryts vid kastet, annat spelar klart och kastet väntar;
// före kastet väljs klipp som slutar senast vid kastet (eller lugna), efter kastet bara lugna.
//   kartaAv(kedja, t0, n)  → arbetarens karta [[tagning, förstaRuta, antal], …] för n rutor från t0 (24 fps)
export const FPS = 24;
export const LUGN = new Set(["vantar", "lugn"]);
const VIKT = { vantar: 4, lugn: 4, stol: 3 };
export const handling = (fil) => (/(?:idle|reak)_(.+?)_f\d+/.exec(fil) ?? [, "vantar"])[1];
export const rutor = (fil) => +(/_f(\d+)_/.exec(fil)?.[1] ?? (/^kast_/.test(fil) ? 90 : 73));
export const langd = (fil) => (rutor(fil) * 1000) / FPS;
export const tagning = (fil) => fil.replace(/^.*\//, "").replace(/\.mp4$/, "");   // arbetarens tagning = filnamnet utan .mp4

export function slumpAv(seed) {                                      // samma följd på servern och i sidan
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function valj(kand, slump) {
  const v = kand.map((f) => VIKT[handling(f)] ?? 2), s = v.reduce((a, b) => a + b, 0);
  let r = slump() * s;
  for (let i = 0; i < kand.length; i++) if ((r -= v[i]) < 0) return kand[i];
  return kand[kand.length - 1];
}

export function laggKedja({ idle, forst, till, kast = null, seed = "" }) {
  const slump = slumpAv(seed), ut = [], lugna = idle.filter((f) => LUGN.has(handling(f)));
  const KORTAST = Math.min(...idle.map(langd));
  let t = forst.startAt + langd(forst.fil), senaste = forst.fil, kastat = !kast;
  ut.push({ fil: forst.fil, startAt: forst.startAt, endAt: t });
  const kastNu = (start) => { ut.push({ fil: kast.fil, startAt: start, endAt: start + langd(kast.fil) }); t = start + langd(kast.fil); kastat = true; };
  // det pågående klippet vid kastet: lugnt bryts, annat spelar klart
  if (kast && kast.at < t) {
    if (LUGN.has(handling(forst.fil)) && kast.at > forst.startAt) { ut[0].endAt = kast.at; kastNu(kast.at); }
    else kastNu(t);
  }
  let n = 0;
  while (t < till && n++ < 200) {
    let kand;
    if (!kastat) {
      const kvar = kast.at - t;
      kand = idle.filter((f) => f !== senaste && (langd(f) <= kvar + 1 || LUGN.has(handling(f))));
      if (kvar < KORTAST) kand = lugna.filter((f) => f !== senaste);
    } else kand = (kast ? lugna : idle).filter((f) => f !== senaste);
    if (!kand.length) kand = kast && kastat ? lugna : idle;
    const f = valj(kand, slump), slut = t + langd(f);
    if (!kastat && slut > kast.at) {                                 // ett lugnt klipp som bryts av kastet
      ut.push({ fil: f, startAt: t, endAt: kast.at }); kastNu(kast.at);
    } else { ut.push({ fil: f, startAt: t, endAt: slut }); t = slut; }
    senaste = f;
  }
  if (!kastat && kast && kast.at <= t) kastNu(Math.max(kast.at, t));
  return ut;
}

/** Klippet och rutan som syns vid tiden t (serverns ms), eller null utanför kedjan. */
export function rutaVid(kedja, t) {
  for (const k of kedja) if (t >= k.startAt && t < k.endAt) return [tagning(k.fil), Math.min(rutor(k.fil) - 1, Math.floor(((t - k.startAt) * FPS) / 1000))];
  return null;
}

/** Arbetarens karta: n rutor från t0, ihoppackade som [tagning, förstaRuta, antal]; utanför kedjan vilobilden. */
export function kartaAv(kedja, t0, n) {
  const ut = [];
  for (let k = 0; k < n; k++) {
    const [tg, r] = rutaVid(kedja, t0 + (k * 1000) / FPS + 1) ?? ["vila", 0];
    const s = ut[ut.length - 1];
    if (s && s[0] === tg && s[1] + s[2] === r) s[2]++;
    else ut.push([tg, r, 1]);
  }
  return ut;
}
