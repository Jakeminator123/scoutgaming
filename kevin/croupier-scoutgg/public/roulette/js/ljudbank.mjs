// Kulans stötljud (Emil 4 nov: "snurr- och studsljud som i exemplen"): en bank med korta ljud per stöttyp som spelas på
// exakt de stötar fysiken räknat fram (roulette-fysik.mjs stotar: 0 trä, 1 rotor, 2 fack, 3 avvisare, 4 över en fackkant).
// Med en bank.json (inspelade eller genererade ljud, se nedan) används de filerna; annars, och tills
// de laddats, syntetiska ljud: en kort kontaktpuls genom hjuldelens resonanser. Resonanserna är uppmätta i Emils
// referensvideor (insperation/2026-11-04_*.mp4, ljudanalys/): fackväggarna ringer kring 1,0 / 1,4 / 2,25 / 3,2 kHz.
// AudioBuffer är inte bundna till en kontext, så samma bank används live och i inspelningens OfflineAudioContext.
//   bank.json: { "stot": { "fack": ["fack-01.wav", ...], "rotor": [...], "avv": [...], "tra": [...], "over": [...] },
//                "rull": "rull-loop.wav",
//                "landning": { "klipp": "landning.wav", "korn": [{ t, slut, db }, ...] } }   (sökvägar relativa till bank.json)
// landning (Emil 4 nov, Evian-inspelningen): en riktig landning delad i korn, ett per klick (klicket, återstudsen och
// rummet fram till nästa). Spelet lägger kornen på fysikens tider och ändrar bara avstånden mellan dem.
export const TYPER = ["tra", "rotor", "fack", "avv", "over"];
const SR = 48000;

// [frekvens Hz, avklingning s, styrka] per hjuldel; kontaktpulsens bredd (s) och hur ljus själva knäppen är
const MODER = {
  fack: { moder: [[1020, 0.03, 0.7], [1436, 0.035, 1], [1870, 0.022, 0.5], [2250, 0.04, 0.9], [2500, 0.025, 0.4], [3205, 0.02, 0.45], [4254, 0.014, 0.3], [6100, 0.009, 0.25]], puls: 0.00025, knapp: 0.6 },
  avv: { moder: [[1100, 0.03, 0.45], [2650, 0.05, 0.8], [3900, 0.04, 0.7], [5600, 0.028, 0.5], [7800, 0.015, 0.3]], puls: 0.0002, knapp: 0.7 },
  // trä (rotorns lack, banan): en 6 g kula ger ett ljust kort "tock" kring 1–5 kHz, inte hjulkroppens låga toner (3 nov: lät som en duns)
  rotor: { moder: [[1100, 0.012, 0.6], [1436, 0.02, 0.35], [2250, 0.016, 0.5], [3100, 0.01, 0.5], [4500, 0.006, 0.35]], puls: 0.0003, knapp: 0.5 },
  tra: { moder: [[950, 0.01, 0.5], [1650, 0.012, 0.8], [2450, 0.009, 0.6], [3600, 0.006, 0.4], [5200, 0.004, 0.3]], puls: 0.00035, knapp: 0.5 },
};
MODER.over = { ...MODER.fack, puls: 0.0004, knapp: 0.3 };

function slumpkalla(fro) { let s = fro >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ett syntetiskt stötljud: halvsinuspuls (kontakten) + lite brus genom dämpade resonatorer, normerat till topp 0,9
function syntetisera(typ, variant) {
  const M = MODER[typ], r = slumpkalla(9973 * (TYPER.indexOf(typ) + 1) + variant * 131), n = Math.round(SR * 0.16);
  const e = new Float32Array(n), pn = Math.max(2, Math.round(M.puls * SR * (0.8 + 0.4 * r())));
  for (let i = 0; i < pn; i++) e[i] = Math.sin((Math.PI * i) / pn);
  for (let i = 0; i < Math.round(SR * 0.002); i++) e[i] += (r() - 0.5) * M.knapp * Math.exp(-i / (SR * 0.0004));   // knäppen
  const ut = new Float32Array(n);
  for (const [f0, tau0, g0] of M.moder) {
    const f = f0 * (1 + (r() - 0.5) * 0.06), tau = tau0 * (0.8 + 0.4 * r()), g = g0 * (0.75 + 0.5 * r());
    const rr = Math.exp(-1 / (tau * SR)), a1 = 2 * rr * Math.cos((2 * Math.PI * f) / SR), a2 = -rr * rr, k = g * (1 - rr) * 6;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = a1 * y1 + a2 * y2 + k * e[i]; y2 = y1; y1 = y; ut[i] += y; }
  }
  for (let i = 0; i < n; i++) ut[i] += e[i] * M.knapp * 0.35;                 // den direkta knäppen ovanpå ringningen
  let topp = 0; for (let i = 0; i < n; i++) topp = Math.max(topp, Math.abs(ut[i]));
  const fade = Math.round(SR * 0.01);
  for (let i = 0; i < fade; i++) ut[n - 1 - i] *= i / fade;
  const buf = new AudioBuffer({ length: n, sampleRate: SR, numberOfChannels: 1 });
  buf.getChannelData(0).set(ut.map((x) => (x / topp) * 0.9));
  return buf;
}

export function skapaBank({ url = null } = {}) {
  const syn = Object.fromEntries(TYPER.map((t) => [t, Array.from({ length: 8 }, (_, v) => syntetisera(t, v))]));
  const bank = { stot: { ...syn }, rull: null, landning: null, kalla: "syntes" };
  // filerna avkodas i en egen OfflineAudioContext (kräver ingen användargest)
  bank.klar = (async () => {
    try {
      if (!url) return bank;
      const r = await fetch(url, { cache: "no-cache" });
      if (!r.ok) return bank;
      const j = await r.json(), bas = new URL(url, location.href), dek = new OfflineAudioContext(1, SR, SR);
      const hamta = async (f) => dek.decodeAudioData(await (await fetch(new URL(f, bas))).arrayBuffer());
      for (const t of TYPER) if (j.stot?.[t]?.length) bank.stot[t] = await Promise.all(j.stot[t].map(hamta));
      if (j.rull) bank.rull = await hamta(j.rull);
      if (j.landning?.klipp) bank.landning = { buf: await hamta(j.landning.klipp), korn: j.landning.korn };
      bank.kalla = j.kalla ?? "filer";
    } catch (e) { console.warn("ljudbanken:", e.message); }
    return bank;
  })();
  return bank;
}

// hur hårt en stöt låter (0..1) ur typ och normalfart (enheter/s); typ -1 = äldre spel (styrka 0..1 redan)
const VREF = [0.8, 0.6, 1.5, 0.45, 2.6], NIVA = [0.3, 0.4, 0.85, 1, 0.22];
export function styrka(typ, v) {
  if (typ < 0) return { g: v, ljus: v };
  const s = Math.min(1, v / VREF[typ]);
  return { g: NIVA[typ] * Math.pow(s, 0.85), ljus: s };
}
