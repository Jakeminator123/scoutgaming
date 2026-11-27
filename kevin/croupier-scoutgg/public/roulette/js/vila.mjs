// Vilan mellan rundorna: idle-klipp i följd (gröna, pixellåsta, alla börjar och slutar i samma vilopose, startbilden s3).
// Emil 2 nov: elva klipp på 3,75–5,9 s, flödet domineras av klipp där hon nästan inget gör (väntar, lugn), sedan små
// stolsvridningar och gester (håret, kavajen, kollar runt, sätter sig tillrätta). Aldrig samma klipp två gånger i rad, och
// ett klipp som nyss spelats väljs sällan (vikt), så att alla går runt.
// Klippen byts bara vid klippets slut (samma pose), så det syns ingen skarv. koa(["vantar"]) gör att ett av dem spelas härnäst.
// Reaktionerna (skratt, fniss, smickrad, arg, lyssnar) spelas aldrig av sig själva: reagera("skratt") spelar den som nästa
// klipp, när det pågående slutar (samma pose). Finns inga klipp används stillbilden. I inspelningsläget styrs klippen av
// den egna klockan (ruta = tid · 24).
//   klippnamn: idle_<handling>_f<rutor>_s<seed>_gron.mp4 / reak_<namn>_f<rutor>_s<seed>_gron.mp4 → handlingen styr vikten
import { videoKalla } from "./dealer.mjs";

const VIKT = { vantar: 4, lugn: 4, stol: 3 };              // övriga handlingar (gester) väger 2
const LUGN = new Set(["vantar", "lugn"]);                   // kan brytas för kastet (posen ändras knappt)
export const handling = (fil) => (/(?:idle|reak)_(.+?)_f\d+/.exec(fil) ?? [, "vantar"])[1];
const langd = (fil) => (+(/_f(\d+)_/.exec(fil)?.[1] ?? 73) * 1000) / 24;   // klippets längd i ms ur namnet (f<rutor>, 24 fps)
// Variationen (Emil 2 nov): ett klipp som nyss spelats väger nästan inget, ett som inte spelats på länge väger mer, så att
// alla klipp går runt i stället för att samma få upprepas. sedan: antal spelade klipp sedan det här spelades (undefined = aldrig).
const farskhet = (sedan) => (sedan === undefined ? 1.6 : sedan < 2 ? 0.05 : sedan < 4 ? 0.3 : sedan < 7 ? 0.8 : 1.3);
/** Farten som tar klippet ikapp kedjan (efter = s som klippet ligger efter): 1 inom 10 ms, annars i proportion (±6 %). */
export const farTill = (efter) => (Math.abs(efter) <= 0.01 ? 1 : Math.round(Math.min(1.06, Math.max(0.94, 1 + efter * 1.5)) * 100) / 100);
export const vikt = (fil, sedan) => (VIKT[handling(fil)] ?? 2) * farskhet(sedan);
/** Ett klipp ur kand, viktat efter handling och hur länge sedan det spelades. */
export function valjUr(kand, sedan, slump = Math.random) {
  const v = kand.map((f) => vikt(f, sedan(f))), sum = v.reduce((a, b) => a + b, 0);
  let r = slump() * sum;
  for (let i = 0; i < kand.length; i++) if ((r -= v[i]) < 0) return kand[i];
  return kand[kand.length - 1];
}

export function skapaVila(H, { filer, bas, adress, stillbild, inspelning, slump = Math.random, skarm = [33, 201, 68], reaktioner = {} }) {
  // Emil 27 nov (sökspiralen, croupier-consult/natsim): när en sökning senast gjordes, när den pågående började, och vad en
  // sökning kostar här (s tills klippet spelar igen; glidande medel, börjar på 0,45)
  let sokVid = -1e9, sokStart = null, sokKost = 0.45;
  const fps = 24;
  let cur = null, nasta = null, ko = null, start = 0, senaste = null;
  const ladda = (fil) => {
    const k = videoKalla(H, adress?.(fil) ?? new URL(fil, bas).href, { hojd: 1088, beskarTopp: 4, skarm });   // förladdad blob om den finns
    k.fil = fil; k.handling = handling(fil);
    k.klar = k.klar.then(() => {                        // höjden ur klippet (1088 grönt, 1080 förhandsvisning)
      k.hojd = k.video.videoHeight; k.beskarTopp = Math.max(0, (k.hojd - 1080) >> 1);
      k.rutor = Math.round(k.video.duration * fps); if (!k.slappt) k.tex.needsUpdate = true; k.redo = true;
    }, (e) => { k.fel = true; if (!k.slappt) console.error("idle-klippet laddas inte:", fil, k.video.error?.code, k.video.error?.message ?? e.message); });
    k.video.addEventListener("seeked", () => { if (!k.slappt) k.tex.needsUpdate = true; });
    return k;
  };
  const slapp = (k) => { if (!k) return; k.slappt = true; k.video.pause(); k.video.removeAttribute("src"); k.video.load(); k.tex.dispose(); };
  let bara = null;                                       // t.ex. bara lugna klipp medan rundan pågår
  let reak = null;                                       // en begärd reaktion (fil), spelas härnäst utom under rundan
  // Kastets tid (det delade bordet, Emil 2 nov): klippen väljs så att ett slutar inom ±1 s från kastet, eller så att det som
  // pågår då är lugnt (väntar/lugn bryts med en kort övertoning). En gest eller stolsvridning får aldrig dra över mer än 1 s.
  let malT = null;
  // Emil 3 nov (munnen kom en sekund in i chattsvaren): medan en spelare väntar på hennes svar spelas bara lugna klipp, så
  // att sidan kan klippa över till svarets kedja (lugn till lugn) i samma stund som den kommer, i stället för att låta en
  // gest som valts under väntan spela klart medan rösten redan hörs
  let lugnTill = 0;
  const TOL = 1000, KORTAST = Math.min(...filer.map(langd), 1e9);
  const nastaStart = () => (cur ? start + langd(cur.fil) : performance.now());
  function passar(f, kvar) {                             // kvar: ms från klippets start till kastet
    const d = langd(f);
    if (kvar === null || kvar - d >= KORTAST - TOL) return true;   // det finns tid för fler klipp efter det här
    return Math.abs(kvar - d) <= TOL || LUGN.has(handling(f));     // slutar vid kastet, eller lugnt (bryts vid kastet)
  }
  // Läppsynken (Emil 2 nov): medan Astrid pratar följer vilan serverns kedja (js/kedja.mjs), så att munlapparna hör till
  // de kroppsrutor som visas. kedja: [{fil, start, slut}] i performance.now()-tid; kastklippen i den spelar spel.mjs.
  let kedja = null;
  function urKedjan(tid) {
    if (!kedja) return null;
    if (tid > kedja[kedja.length - 1].slut + 400) { kedja = null; return null; }
    return kedja.find((k) => tid >= k.start - 400 && tid < k.slut - 400 && !/^kast_/.test(k.fil))?.fil ?? null;
  }
  // kedjans post för klippet som spelas vid tiden nu (samma fil, nu inom posten)
  const kedjePost = (fil, nu) => kedja?.find((k) => k.fil === fil && nu >= k.start - 600 && nu < k.slut + 200) ?? null;
  function valj(tid = nastaStart()) {
    const fk = urKedjan(tid);
    if (fk) return fk;
    // en kedja börjar snart (hennes replik till bordet): ett lugnt klipp, som klipps över till kedjan när den börjar
    if (kedja && tid < kedja[0].start && !bara) {
      const k = filer.filter((f) => f !== senaste && LUGN.has(handling(f)));
      if (k.length) return valjUr(k, (f) => (spelade.has(f) ? antalSpelade - spelade.get(f) : undefined), slump);
    }
    if (performance.now() < lugnTill && !bara) {
      const k = filer.filter((f) => f !== senaste && LUGN.has(handling(f)));
      if (k.length) return valjUr(k, (f) => (spelade.has(f) ? antalSpelade - spelade.get(f) : undefined), slump);
    }
    if (reak && !bara) { const f = reak; reak = null; return f; }
    let kand = filer.filter((f) => f !== senaste && (!bara || bara.includes(handling(f))));
    if (ko) { const k = kand.filter((f) => ko.includes(handling(f))); ko = null; if (k.length) kand = k; }
    if (malT !== null && !bara) {
      const kvar = malT - nastaStart();
      if (kvar > -TOL) {
        const exakt = kand.filter((f) => Math.abs(kvar - langd(f)) <= TOL), ok = kand.filter((f) => passar(f, kvar));
        if (exakt.length && kvar < 2 * KORTAST - TOL) kand = exakt;           // sista klippet före kastet: det som slutar där
        else if (ok.length) kand = ok;
      }
    }
    if (!kand.length) kand = filer;
    return valjUr(kand, (f) => (spelade.has(f) ? antalSpelade - spelade.get(f) : undefined), slump);
  }
  const spelade = new Map(); let antalSpelade = 0;     // fil -> numret på senaste uppspelningen (variationen)
  const forbered = (tid) => { slapp(nasta); senaste = valj(tid); nasta = ladda(senaste); };
  // spelar klippet? Webbläsaren kan avvisa eller stoppa play() (sparläge, avkodaren, en annan flik); då försöker vi igen
  let forsokt = 0;
  // AbortError = vår egen paus (kastet) avbröt play() innan klippet startat: inget fel
  const spela = (k) => k.video.play().catch((e) => { if (e.name !== "AbortError") console.error("idle-klippet startar inte:", k.fil, e.name, e.message); });
  const vakta = (nu) => {
    if (inspelning || !cur || cur.video.ended || nu - forsokt < 700) return;
    if (cur.video.paused) { forsokt = nu; spela(cur); }
  };

  return {
    finns: filer.length > 0,
    get kalla() { return cur ?? stillbild; },
    get handling() { return cur?.handling ?? "stilla"; },
    // ett lugnt klipp (andas/blinka) från ruta 0: vid start och efter kastet. Det laddas redan när kastet börjar (pausa).
    borja(nu) {
      if (!filer.length) return false;
      this.pausad = false;
      const fk = nasta?.tvingad ? null : urKedjan(nu + 350);   // pratar hon: kedjans klipp efter kastet (utom ett tvingat)
      if (fk) { if (nasta?.fil !== fk || nasta.fel) forbered(nu + 350); }
      else if (!nasta || nasta.fel || !LUGN.has(nasta.handling)) { ko = [...LUGN]; forbered(); }
      if (nasta.redo) { this.byt(nu); return true; }
      return nasta.klar.then(() => {
        if (nasta?.redo) { this.byt(nu); return true; }
        if (cur) { cur.video.currentTime = 0; spela(cur); }            // nästa klipp gick inte att ladda: nuvarande om från början
        forbered(); return false;
      });
    },
    byt(nu) {                                            // nästa (laddade) klipp tar över; posen är densamma vid skarven
      const ny = nasta;
      slapp(cur); cur = ny; nasta = null; start = nu;
      if (!bara) spelade.set(cur.fil, ++antalSpelade);   // under snurret (bara lugna, kameran mest på hjulet) räknas inte
      // pratar hon: klippet börjar där kedjan säger (kommer det sent spolas det fram, som blackjackens kedja)
      const e = kedjePost(cur.fil, nu), fore = e ? Math.max(0, (nu - e.start) / 1000) : 0;
      if (e) start = e.start;
      if (!inspelning) { cur.video.playbackRate = 1; cur.video.currentTime = fore > 0.08 ? Math.min(fore, cur.video.duration - 0.05) : 0; spela(cur); }
      forbered();
      return cur;
    },
    // varje bildruta: true när ett klipp just bytts (anroparen visar då this.kalla), annars false
    uppdatera(nu) {
      if (!cur) { if (this.pausad === false && nasta?.redo) { this.byt(nu); return true; } return false; }   // startade utan klipp
      if (this.pausad) return false;
      // pratar hon: klippet är slut när kedjan säger det (en avkodare som stannat får inte hålla kvar kroppen)
      const ep = !inspelning && kedja && !cur.tvingad ? kedja.filter((k) => k.fil === cur.fil && k.start - 600 <= nu).at(-1) : null;
      const kedjanSlut = Boolean(ep) && nu > ep.slut + 250 && nasta?.redo;
      const slut = inspelning ? nu - start >= cur.rutor * 1000 / fps : kedjanSlut || cur.video.ended || cur.video.currentTime >= cur.video.duration - 0.004;
      if (slut && nasta?.redo) { this.byt(inspelning ? start + cur.rutor * 1000 / fps : nu); return true; }
      if (slut && !inspelning) {                         // nästa är inte klar (eller trasig): samma klipp en gång till, aldrig stilla
        if (!nasta || nasta.fel) forbered();
        cur.video.currentTime = 0; spela(cur); start = nu;
        return false;
      }
      // kedjan har börjat men det lugna klippet som spelas hör inte till den: klipp över till kedjans klipp (en gest spelar klart)
      const fkNu = !inspelning && !cur.tvingad && urKedjan(nu);       // (ett tvingat klipp, No more bets, spelar klart)
      if (fkNu && !kedjePost(cur.fil, nu) && LUGN.has(cur.handling)) {
        if (nasta?.fil === fkNu && nasta.redo) { this.byt(nu); return true; }
        if (nasta?.fil !== fkNu) forbered(nu);
      }
      // pratar hon och har klippet halkat efter kedjan (en långsam avkodare): ikapp, så att kroppsrutan är den munlappen gjordes för
      const e = !inspelning && !cur.tvingad && kedjePost(cur.fil, nu);
      const pnu = performance.now();
      if (sokStart !== null && !cur.video.seeking) { sokKost = Math.min(1, Math.max(0.1, 0.7 * sokKost + 0.3 * (pnu - sokStart) / 1000)); sokStart = null; }
      if (e && !cur.video.seeking) {
        const bor = (nu - e.start) / 1000, efter = bor - cur.video.currentTime;
        // Emil 27 nov (4G, svag dator): en sökning djupt in i ett klipp tar 0,35-0,55 s (avkodaren börjar från en nyckelbild), och
        // efteråt låg klippet åter mer än 0,3 s efter: en ny sökning, om och om igen, bilden stod still i ryck i flera sekunder.
        // Upp till 1,2 s efter: ikapp med farten (högst 1,25x i ett lugnt klipp, syns inte); längre: en sökning dit kedjan är
        // när sökningen är klar (+ uppmätt kostnad), högst en per 1,5 s.
        if (efter > 0.3 && bor < cur.video.duration - 0.1) {
          if (efter <= 1.2 && LUGN.has(cur.handling)) { const f = Math.round(Math.min(1.25, 1 + efter * 0.5) * 100) / 100; if (cur.video.playbackRate !== f) cur.video.playbackRate = f; }
          else if (pnu - sokVid > 1500) { sokVid = sokStart = pnu; cur.video.currentTime = Math.min(cur.video.duration - 0.1, bor + sokKost); }
        }
        // före (Emil 3 nov: småpratet fick fel rutor): sidan spelade redan samma lugna klipp som kedjan börjar med, men längre
        // in; ett lugnt klipp spolas tillbaka till kedjans ruta (hon står nästan still i det, det syns inte)
        else if (-efter > 0.3 && bor >= 0 && LUGN.has(cur.handling) && pnu - sokVid > 1500) { sokVid = sokStart = pnu; cur.video.currentTime = bor; }
        // Emil 5 nov (en Astrid för alla): ett klipp startar 50-150 ms efter bytet (avkodaren), och munnen följer bildrutan
        // medan rösten följer klockan: under 0,3 s glider klippet ikapp i stället, 6 % fortare eller långsammare (syns inte)
        // 11 nov (betatestaren: "her mouth moves about 40 ms behind the voice"): dödbandet på ±40 ms lät klippet stanna just
        // där, 40 ms efter rösten. Nu farten i proportion till avvikelsen (högst ±6 %, i steg om 1 %) ned till 10 ms, så att
        // kroppen och munnen hamnar på rösten.
        else { const f = farTill(efter); if (cur.video.playbackRate !== f) cur.video.playbackRate = f; }
      } else if (cur.video.playbackRate !== 1) cur.video.playbackRate = 1;
      vakta(nu);
      return false;
    },
    // ruta i inspelningsläget
    ruta(nu) { return cur ? Math.min(cur.rutor - 1, Math.max(0, Math.floor((nu - start) * fps / 1000))) : 0; },
    kvarMs(nu) { return cur ? (inspelning ? start + cur.rutor * 1000 / fps - nu : (cur.video.duration - cur.video.currentTime) * 1000) : 0; },
    kanBrytas() { return !cur || LUGN.has(cur.handling); },
    koa(h) { ko = h; if (nasta && !h.includes(nasta.handling)) forbered(); },
    // reaktionen som nästa klipp (när det pågående slutar); false om den inte finns eller rundan pågår
    reagera(namn) {
      const f = reaktioner[namn]; if (!f || bara) return false;
      reak = f; if (nasta?.fil !== f) forbered();
      return true;
    },
    get reaktioner() { return Object.keys(reaktioner); },
    // när kastet ska börja (performance.now()-tid), eller null; nästa klipp väljs om när tiden flyttas mer än 1,5 s
    kastVid(t) {
      if (t === malT || (t !== null && malT !== null && Math.abs(t - malT) < 1500)) return;
      malT = t;
      if (nasta && !nasta.redo) return;                  // det som laddas nu får vara; nästa val ser den nya tiden
      if (nasta && !passar(nasta.fil, malT === null ? null : malT - nastaStart()) && !bara) forbered();
    },
    get kastTid() { return malT; },
    // läppsynkens kedja (performance.now()-tider): nästa klipp blir kedjans; null släpper den
    folj(k) {
      kedja = k?.length ? k : null;
      if (!kedja || !cur) return;
      const ns = nastaStart(), fk = urKedjan(ns);
      if (fk && nasta?.fil !== fk) forbered();
      // Emil 3 nov (välkomsten fick ingen mun): nästa klipp valdes när det pågående började, innan repliken var känd; en gest
      // som skulle dra in över kedjans början byts mot ett lugnt (det klipps över till kedjan när den börjar)
      else if (!fk && !bara && nasta && ns < kedja[0].start && !LUGN.has(nasta.handling) && ns + langd(nasta.fil) > kedja[0].start - 400) forbered();
    },
    get foljer() { return Boolean(kedja); },
    // nästa klipp blir just det här (utropet "No more bets" efter kastet, Emil 3 nov)
    // (det går före en replik vars kedja säger annat: No more bets prioriteras, Emil 3 nov)
    // Emil 5 nov: alltid nyladdat, som innan bordets kedja fanns. Kedjan har utropets klipp som nästa, så det låg förladdat och
    // pausat under hela kastet, och ett sådant klipp hackade när det startade: videon 0,34 s efter rösten, munnen sen
    nastaBlir(fil) {
      if (!filer.includes(fil) || (nasta?.fil === fil && nasta.tvingad && !nasta.fel)) return;
      slapp(nasta); senaste = fil; nasta = ladda(fil); nasta.tvingad = true;
    },
    // ett chattsvar väntas (ms, 0 släpper): bara lugna klipp tills dess, och ett köat gestklipp byts mot ett lugnt
    vantaSvar(ms) {
      lugnTill = ms > 0 ? performance.now() + ms : 0;
      if (ms > 0 && nasta && !LUGN.has(nasta.handling) && !urKedjan(nastaStart())) forbered();
    },
    get baraLugna() { return Boolean(bara); },
    get fil() { return cur?.fil ?? null; },
    get startTid() { return cur ? start : null; },
    // under rundan (kastet till vinsten) bara andas och blinka, så att hon inte ler eller nickar före resultatet
    lugn(pa) { bara = pa ? [...LUGN] : null; if (pa && nasta && !LUGN.has(nasta.handling)) forbered(); },
    pausa() { this.pausad = true; cur?.video.pause(); this.koa([...LUGN]); },
    vacka() { if (cur && !this.pausad && !inspelning && cur.video.paused) spela(cur); },   // vid klick: en riktig användargest
    status() { const v = cur?.video; return v ? { fil: cur.fil, t: +v.currentTime.toFixed(2), paus: v.paused, slut: v.ended, rs: v.readyState, ns: v.networkState, fel: v.error?.code ?? null, nasta: nasta ? (nasta.redo ? "redo" : nasta.fel ? "fel" : "laddar") : null, pausad: !!this.pausad } : null; },
    get cur() { return cur; },
  };
}
