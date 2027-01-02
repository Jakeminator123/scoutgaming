// Värden håller i 3D-rummet: hämtar det när en sida ber om en plats, ritar det och låter kameran följa rullningen. Den ligger i appens
// layout och överlever sidbytena, så kameran flyger från startsidan till lobbyn i stället för att börja om. Ingen React här.
import type { Dukning, Fonster, Salong, Sikte } from '@scout/visning-salong';
import type { Punkt, Trycksort } from '@scout/visning-salong/typer';
import { type Vy, vyFor, type Vynamn } from '@scout/visning-salong/vyer';
import { lageVid, narmast, type Lage, type Strack } from './rullning.ts';

/** `av`: ingen sida vill ha rummet. `saknas`: webbläsaren kan inte rita i 3D. Sidan fungerar ändå. */
export type Rumslage = 'av' | 'hamtar' | 'redo' | 'saknas';

/** En plats i rummet som en del av sidan står på. Motivet passas in i elementet med `data-fonster`, om platsen har ett. */
export type Plats = {
  readonly element: HTMLElement;
  /** En vy vid namn, eller en som räknas för varje bild, som filmens. */
  readonly vy: Vynamn | (() => Vy);
  /** Det som ska stå på bordet, och vem som ska stå bakom det. Det som saknas är som på förra platsen. */
  readonly tryck?: Trycksort | undefined;
  /** Ett bord i innehall/bord/filtar.ts. */
  readonly bord?: string | undefined;
  /** En av platshållarna i visning/salong/dealer. */
  readonly dealer?: string | undefined;
  /** Dealrarna som kan komma fram här, med mellanslag emellan. De byggs i förväg. */
  readonly snart?: string | undefined;
  /** Hur mycket hologram dealern är här, 0 till 1. */
  readonly holo?: number | undefined;
  /** Vilka slöjor som ligger mellan rummet och texten, se rummet.css. */
  readonly sloja?: string | undefined;
  /** Sidan handlar om rummet: man spelar i det, eller ser filmen. Annars slipper en dator som räknar grafiken på processorn bygga det, för bygget låser sidan i flera sekunder. Den visar ett ritat bord. */
  readonly spelas?: boolean | undefined;
  /** Kameran står helt stilla här: den andas inte och följer inte pekaren. För ett bord som man spelar vid. */
  readonly still?: boolean | undefined;
  /** Körs när kameran kommer hit, och svaret körs när den lämnar platsen. */
  readonly framme?: ((salong: Salong) => (() => void) | void) | undefined;
};

export type Vard = {
  /** Rutan i layouten som rummet ritas i. */
  fast(ruta: HTMLElement): () => void;
  /** Svaret tar bort platsen igen. */
  anmal(plats: Plats): () => void;
  /** Något på sidan har flyttats. */
  matOm(): void;
  /** Något i rummet har ändrats. Ett rum som står still ritas då om. */
  vack(): void;
  lage(): Rumslage;
  /** Rummet, när det syns. */
  salong(): Salong | null;
  prenumerera(sag: () => void): () => void;
  /** Elementet följer en punkt i rummet. null gömmer det. */
  folj(element: HTMLElement, punkt: () => Punkt | null): () => void;
  /** Körs före varje bild, med tiden i sekunder sedan den förra. */
  varjeBild(gor: (dt: number, salong: Salong) => void): () => void;
  /** Rummet rör sig inte av sig självt: besökaren har bett om mindre rörelse, eller så orkar inte datorn. */
  stilla(): boolean;
  /** Datorn har inget grafikkort. Falskt tills det är prövat. */
  utanGrafikkort(): boolean;
};

const mjuk = (t: number): number => t * t * (3 - 2 * t);
/** Rummet räknar högst så här långt åt gången, så att inget kort hoppar över en rörelse. */
const LANGSTA_STEG = 1 / 15;
/** En bild som dröjer räknas högst så här lång. Efter en paus fortsätter allt där det var. */
const LANGSTA_PAUS = 0.5;
/** Så länge har kameran stått still innan nästa dealer byggs, i millisekunder. */
const FORBERED_EFTER = 900;
/** Så länge ritas ett stillastående rum efter en ändring, i millisekunder. Och minst så här många bilder, hur långsam datorn än är. */
const VAKET = 1600;
/** Där varje bild är dyr räcker det kortare. Det som är på väg håller ändå rummet vaket tills det är framme. */
const VAKET_TROTT = 300;
const MINST = 2;
/** Grafik som räknas på processorn. Där visas stillbilder. */
const PROGRAMVARA = /swiftshader|llvmpipe|software|basic render/i;

function ritasPaProcessorn(duk: HTMLCanvasElement): boolean {
  const gl = duk.getContext('webgl2');
  const namn = gl?.getExtension('WEBGL_debug_renderer_info');
  return Boolean(gl && namn && PROGRAMVARA.test(String(gl.getParameter(namn.UNMASKED_RENDERER_WEBGL))));
}

/** Svaret utan att hämta 3D-koden, med en duk som slängs direkt. */
function provaGrafiken(): boolean {
  const duk = document.createElement('canvas');
  const program = ritasPaProcessorn(duk);
  duk.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  return program;
}

/** Medan en sida byts mot en annan ritas inget, så den första bilden kommer när den nya sidan står där. Sedan glider den på plats. */
async function sidbytetKlart(): Promise<void> {
  await new Promise(requestAnimationFrame);
  const glider = document.getAnimations().filter(({ effect }) => effect instanceof KeyframeEffect && effect.pseudoElement?.startsWith('::view-transition'));
  await Promise.allSettled(glider.map(({ finished }) => finished));
}

function skapaVard(): Vard {
  const platser: Plats[] = [];
  const lyssnare = new Set<() => void>();
  const foljare = new Map<HTMLElement, () => Punkt | null>();
  const perBild = new Set<(dt: number, salong: Salong) => void>();
  let ruta: HTMLElement | null = null;
  let duk: HTMLCanvasElement | null = null;
  let rum: Salong | null = null;
  let modul: typeof import('@scout/visning-salong') | null = null;
  let lage: Rumslage = 'av';
  let takt: ReturnType<typeof import('@scout/visning-salong').skapaTakt> | null = null;
  let hamtning: AbortController | null = null;
  let dukat: Dukning | null = null;
  let strack: Strack[] = [];
  let sikten: Sikte[] = [];
  let skarm = { bredd: 1, hojd: 1 };
  let har: Plats | null = null;
  let lamna: (() => void) | void;
  let bild = 0;
  let forra = 0;
  let sedanRitad = 0;
  let vaketTill = 0;
  let attRita = 0;
  let matt = false;
  let lugn = false;
  let omtag = 0;
  let processorn: boolean | null = null;
  /** Rummet saknas för att sidan klarar sig utan det. Nästa sida kan vilja ha det. */
  let avstatt = false;
  let forbereds: ReturnType<typeof setTimeout> | undefined;

  const sag = (ny: Rumslage): void => {
    if (ruta) ruta.dataset.rum = ny;
    if (ny === lage) return;
    lage = ny;
    for (const gor of lyssnare) gor();
  };
  const stilla = (): boolean => lugn || (takt?.trott ?? false);
  const vack = (): void => {
    vaketTill = performance.now() + (takt?.trott ? VAKET_TROTT : VAKET);
    attRita = MINST;
  };

  /** Läser sidans mått en gång, när något har ändrats. I rullningen läses bara hur långt man har rullat. */
  function mat(): void {
    if (!ruta) return;
    skarm = { bredd: ruta.clientWidth || innerWidth, hojd: ruta.clientHeight || innerHeight };
    const smal = skarm.bredd < skarm.hojd;
    platser.sort((a, b) => (a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    strack = [];
    sikten = [];
    for (const { element, vy } of platser) {
      const del = element.getBoundingClientRect();
      strack.push({ topp: del.top + scrollY, hojd: del.height });
      const f = element.querySelector('[data-fonster]')?.getBoundingClientRect();
      // Fönstret räknas som när platsen står överst på skärmen, så kameran är redan rätt när man kommer fram.
      const fonster: Fonster | null = f ? { x: f.left, y: f.top - del.top, bredd: Math.max(1, f.width), hojd: Math.max(1, f.height) } : null;
      sikten.push({ vy: typeof vy === 'function' ? vy() : vyFor(vy, smal), fonster });
    }
    matt = true;
  }

  /** Det som ska stå på bordet vid platsen. Det som platsen inte säger är som det var. */
  function dukning(plats: Plats | undefined, forra: Dukning, { BORDEN, STILAR }: typeof import('@scout/visning-salong')): Dukning {
    return {
      tryck: plats?.tryck ?? forra.tryck,
      bord: BORDEN.find((ett) => ett.id === plats?.bord) ?? forra.bord,
      dealer: STILAR.find((en) => en.id === plats?.dealer) ?? forra.dealer,
    };
  }

  /** Dealern längre ned på sidan byggs medan kameran står vid ett bord, så att bytet går fort. Filmen överst får rulla ostört. */
  function forbered(nr: number): void {
    const namn = [...(platser[nr]?.snart?.split(' ') ?? []), ...(nr > 0 ? platser.slice(nr + 1).map(({ dealer }) => dealer) : [])];
    for (const stil of modul?.STILAR ?? []) if (namn.includes(stil.id)) void rum?.forbered(stil);
  }

  function framme(nr: number, direkt: boolean): void {
    const plats = platser[nr] ?? null;
    if (!rum || plats === har) return;
    clearTimeout(forbereds);
    forbereds = setTimeout(forbered, FORBERED_EFTER, nr);
    lamna?.();
    lamna = undefined;
    har = plats;
    if (ruta) ruta.dataset.sloja = plats?.sloja ?? '';
    if (!plats) return;
    vack();
    rum.holo = plats.holo ?? 0;
    if (modul && dukat) rum.duka((dukat = dukning(plats, dukat, modul)), direkt);
    lamna = plats.framme?.(rum);
  }

  /** Numret på platsen som syns mest. */
  const mest = (): number => narmast(lageVid(strack, scrollY, skarm.hojd));

  const siktet = (nr: number): Sikte => {
    const { vy } = platser[nr]!;
    return typeof vy === 'function' ? { vy: vy(), fonster: sikten[nr]!.fonster } : sikten[nr]!;
  };

  function sikta(salong: Salong): Lage {
    const nu = lageVid(strack, scrollY, skarm.hojd);
    // Den som vill ha mindre rörelse får ett klipp i stället för en flygning.
    const t = lugn ? Math.round(nu.t) : mjuk(nu.t);
    salong.rigg.sikta(siktet(nu.fran), t > 0 ? siktet(nu.till) : undefined, t);
    return nu;
  }

  function foljMed(salong: Salong): void {
    for (const [element, punkt] of foljare) {
      const p = punkt();
      const pa = p && salong.plats(p);
      element.style.visibility = pa ? 'visible' : 'hidden';
      if (pa) element.style.translate = `${pa.x.toFixed(1)}px ${pa.y.toFixed(1)}px`;
    }
  }

  function rita(nu: number): void {
    bild = requestAnimationFrame(rita);
    const dt = (nu - forra) / 1000;
    forra = nu;
    if (!rum || !takt || !platser.length) return;
    sedanRitad += dt;
    if (stilla() && nu > vaketTill && attRita <= 0 && !rum.vaken) return;
    if (!matt) mat();
    if (takt.bild(dt)) rum.storlek(skarm.bredd, skarm.hojd, takt.tathet);

    const rullning = sikta(rum);
    framme(narmast(rullning), false);
    // Hjulet står för sig självt till höger i rummet, och ritas bara när kameran är på väg dit eller därifrån.
    rum.hjul.synlig([rullning.fran, rullning.till].some((nr) => sikten[nr]!.vy.mot[0] > 1));
    rum.rigg.liv = stilla() || platser[narmast(rullning)]?.still ? 0 : 1;
    const gatt = lugn ? LANGSTA_PAUS : Math.min(LANGSTA_PAUS, sedanRitad);
    for (const gor of perBild) gor(gatt, rum);
    for (let kvar = gatt; kvar > 1e-4; kvar -= LANGSTA_STEG) rum.tick(Math.min(kvar, LANGSTA_STEG));
    if (lugn) {
      rum.rigg.hoppa();
      rum.rigg.tick(0);
    }
    rum.rita();
    foljMed(rum);
    sedanRitad = 0;
    attRita -= 1;
  }

  /** Ritar bara när någon plats syns och fliken är framme. */
  function rulla(): void {
    cancelAnimationFrame(bild);
    if (ruta) ruta.toggleAttribute('data-syns', platser.length > 0);
    if (!rum || !platser.length || document.hidden) return;
    forra = performance.now();
    vack();
    bild = requestAnimationFrame(rita);
  }

  function riv(): void {
    cancelAnimationFrame(bild);
    clearTimeout(forbereds);
    hamtning?.abort();
    hamtning = null;
    lamna?.();
    lamna = undefined;
    har = null;
    rum?.stang();
    rum = null;
    duk?.remove();
    duk = null;
  }

  /** Prövar datorn en gång. Sidbytet får veta svaret innan rummet börjar byggas. */
  function saknarGrafikkort(prova: () => boolean): boolean {
    if (processorn !== null) return processorn;
    processorn = prova();
    if (processorn) for (const gor of lyssnare) gor();
    return processorn;
  }
  /** En dator som räknar grafiken på processorn har bara rummet där man spelar i det. */
  const arForTungt = (): boolean => !platser.some(({ spelas }) => spelas) && saknarGrafikkort(provaGrafiken);
  function avsta(): void {
    riv();
    avstatt = true;
    sag('saknas');
  }

  async function hamta(): Promise<void> {
    if (!ruta || (lage !== 'av' && !avstatt)) return;
    if (arForTungt()) return avsta();
    avstatt = false;
    sag('hamtar');
    hamtning = new AbortController();
    const { signal } = hamtning;
    try {
      // Bygget låser sidan en stund. Mitt i ett sidbyte hade det hackat, eller på en svag dator avbrutits av webbläsaren.
      modul = await import('@scout/visning-salong');
      await sidbytetKlart();
      signal.throwIfAborted();
      // Sidan kan ha bytts medan koden hämtades.
      if (arForTungt()) return avsta();
      duk = document.createElement('canvas');
      ruta.prepend(duk);
      const dennaDuk = duk;
      const program = saknarGrafikkort(() => ritasPaProcessorn(dennaDuk));
      const latt = program || Math.min(innerWidth, innerHeight) < 700;
      // Skärmens grafik kan försvinna, till exempel när datorn har sovit. Då byggs rummet om, ett par gånger.
      duk.addEventListener('webglcontextlost', (h) => {
        h.preventDefault();
        if (signal.aborted) return;
        riv();
        sag(omtag++ < 2 ? 'av' : 'saknas');
        void hamta();
      });
      // Bara dealern som syns först byggs nu, så rummet dukas för den plats som sidan står på.
      mat();
      dukat = dukning(platser[platser.length ? mest() : 0], { tryck: 'blackjack', bord: modul.BORDEN[0], dealer: modul.STILAR[0] }, modul);
      const nytt = await modul.skapaSalong(duk, { niva: latt ? 'latt' : 'full', dukning: dukat, signal });
      rum = nytt;
      takt = modul.skapaTakt(Math.min(devicePixelRatio || 1, latt ? 1.75 : 2), program);
      mat();
      nytt.storlek(skarm.bredd, skarm.hojd, takt.tathet);
      if (platser.length) framme(mest(), true);
      nytt.rigg.hoppa();
      rulla();
      // Den första bilden ska vara ritad innan rummet tonar in.
      requestAnimationFrame(() => requestAnimationFrame(() => void (signal.aborted || sag('redo'))));
    } catch {
      if (signal.aborted) return;
      riv();
      sag('saknas');
    }
  }

  return {
    fast(nyRuta) {
      ruta = nyRuta;
      const slut = new AbortController();
      const { signal } = slut;
      const mindreRorelse = matchMedia('(prefers-reduced-motion: reduce)');
      lugn = mindreRorelse.matches;
      mindreRorelse.addEventListener('change', (h) => {
        lugn = h.matches;
        vack();
      }, { signal });
      const nyaMatt = new ResizeObserver(() => {
        mat();
        vack();
        if (rum && takt) rum.storlek(skarm.bredd, skarm.hojd, takt.tathet);
      });
      nyaMatt.observe(ruta);
      nyaMatt.observe(document.body);
      addEventListener('scroll', vack, { signal, passive: true });
      addEventListener('pointerdown', vack, { signal, passive: true });
      addEventListener('pointermove', (h) => {
        if (h.pointerType !== 'touch') rum?.rigg.pekare((h.clientX / innerWidth) * 2 - 1, (h.clientY / innerHeight) * 2 - 1);
      }, { signal, passive: true });
      document.documentElement.addEventListener('pointerleave', () => rum?.rigg.pekare(0, 0), { signal });
      document.addEventListener('visibilitychange', rulla, { signal });
      rulla();
      if (platser.length) void hamta();
      return () => {
        slut.abort();
        nyaMatt.disconnect();
        riv();
        avstatt = false;
        sag('av');
        ruta = null;
      };
    },
    anmal(plats) {
      platser.push(plats);
      matt = false;
      if (processorn && lage !== 'av' && arForTungt()) avsta();
      rulla();
      void hamta();
      return () => {
        platser.splice(platser.indexOf(plats), 1);
        matt = false;
        if (har === plats) {
          lamna?.();
          lamna = undefined;
          har = null;
        }
        // Nästa sida anmäler sina platser i samma andetag. Kommer ingen tonar rummet bort.
        queueMicrotask(rulla);
      };
    },
    matOm() {
      matt = false;
      vack();
    },
    vack,
    lage: () => lage,
    salong: () => (lage === 'redo' ? rum : null),
    prenumerera(gor) {
      lyssnare.add(gor);
      return () => void lyssnare.delete(gor);
    },
    folj(element, punkt) {
      foljare.set(element, punkt);
      vack();
      return () => void foljare.delete(element);
    },
    varjeBild(gor) {
      perBild.add(gor);
      vack();
      return () => void perBild.delete(gor);
    },
    stilla,
    utanGrafikkort: () => processorn ?? false,
  };
}

/** Det finns ett enda rum. På servern gör värden ingenting. */
export const varden = skapaVard();
