// Dealern i 3D vid spelarens bord: hämtar hennes filer, låter henne dela ut i takt med planen, och stänger scenen när något går sönder.
//
// Inget här når tillbaka till bordet, och inget kastas ut. Allt drivs av timrar på serverns tid, aldrig av att en bild ritas: i en
// flik som ingen ser kommer inga bilder. Korten ligger därför i tid också när dealern inte har rört sig.
//
// Dealern är en docka eller på film. Planen, tiderna och gränserna är desamma. Dockan hinner ikapp genom att ställas på rutan för
// nu. Filmen börjar i stället på nästa hela klipp, och står still på sin sista bild när inget händer.
import type { KortId } from '@scout/innehall-bord/format';
import type { Scenklipp } from '@scout/innehall-filmklipp/format';
import { type Bakning, lasBakning } from '@scout/innehall-rigg/bakfil';
import type { Spelscen } from '@scout/innehall-scener/format';
import type { Bordskort } from '@scout/visning-klippvaljare';
import type { Docka, Filmdealer, Filmrorelse, Uppspelare } from '@scout/visning-scen3d';
import { medTidsgrans, type Tidtagare } from './avbryt.ts';
import type { Scenkalla } from './bordslage.ts';
import { filmleden, filmrader, filmrorelsen } from './filmplanen.ts';
import { VILAN } from './moment.ts';
import { dockleden, RUTOR_PER_SEKUND, type Scenplan, scenplanen, vilan } from './scenplanen.ts';

/** platt: scenen är stängd och kommer inte tillbaka. hamtar: bordet är platt så länge. dealer: scenen syns. */
export type Scenlage = 'platt' | 'hamtar' | 'dealer';
/** Det som filmdealern behöver utifrån: filmerna ur minnet, en timer och klockan som planen går på. */
export type Filmdelar = { hamta(adress: string): Promise<Blob>; efter(ms: number, gor: () => void): () => void; nu(): number };
export type Scenyta = Pick<Uppspelare, 'klar' | 'lagg' | 'docka' | 'bytTillbehor' | 'vidPlatser' | 'stang'> & { filmdealer(delar: Filmdelar): Filmdealer };
export type Scenspelarval = {
  kalla: Scenkalla; scen: Spelscen;
  /** Filmdealerns klipp. Tom för en docka. */
  klipp: readonly Scenklipp[];
  telefon: boolean;
  /** Den som tittar vill ha mindre rörelse: dealern står still och korten läggs direkt. */
  lugn: boolean;
  tid: Tidtagare;
  /** Den lata inläsningen av 3D-koden. `fel` går att köra när som helst efteråt. */
  oppna(fel: (orsak: string) => void): Promise<Scenyta>;
  hamta(adress: string, avbryt: AbortSignal): Promise<Uint8Array>;
  synlig(): boolean;
  /** Läget eller korten i scenen har ändrats. */
  vidLage(lage: Scenlage): void;
};

/** Så länge får scenen vänta på sin första bild, i ms. */
const FORSTA_BILDEN_MS = 30_000;
/** Så länge får en rörelse hämtas, och så många åt gången. */
const RORELSEN_MS = 10_000, SAMTIDIGT = 4;
/** Så många gånger prövas en rörelse som inte kom fram. Nästa plan som behöver den frågar igen. */
const FORSOK = 3;
/** Så länge väntar en plan på rörelser som är på väg, i ms. Aldrig förbi dess första kort. */
const PLANENS_VANTAN_MS = 1_500;
/** En film är större än en rörelse. Planen väntar på den så länge det är minst så här långt kvar till första kortet, i ms. */
const FILMENS_FORSPRANG_MS = 3_000;
/** Så många filmer ligger kvar i minnet. */
const FILMER = 24;
/** Så många rutor får dealern ligga efter när ett kort ska ligga. */
const EFTER = 10;
/** Hinner en långsam dator inte till slutet frågar spelaren igen så här ofta, i ms. */
const IGEN_MS = 250;
/** En webbläsares timer klarar högst 24 dygn, och tiden till nästa sak kan vara längre. */
const LANGSTA_VANTAN_MS = 60_000;

/** En film som är hämtad. */
type Hamtad = { readonly film: Blob; readonly rorelse: Filmrorelse };

/**
 * Rörelserna eller filmerna, några i taget. En som saknas, är trasig eller dröjer ger null, och fäller aldrig något. `las` hämtar och
 * packar upp en. Är fler än `hogst` kvar släpps den som är äst bland dem som inte `behovs`.
 */
function skapaHamtning<T>({ las, tid, stangning, vidSvar, hogst = Infinity, behovs = () => false }: {
  las(fil: string, avbryt: AbortSignal): Promise<T>; tid: Tidtagare; stangning: AbortSignal; vidSvar(): void; hogst?: number; behovs?(fil: string): boolean;
}) {
  const klara = new Map<string, T>(), missar = new Map<string, number>(), pagar = new Set<string>();
  let ko: readonly string[] = [];
  /** Den som väntar på nästa svar. */
  const vantande: (() => void)[] = [];
  async function hamtaEn(fil: string): Promise<void> {
    pagar.add(fil);
    const { signal, slapp } = medTidsgrans([stangning], RORELSEN_MS, tid);
    try {
      // Den som hämtar kan strunta i signalen. Då är det ändå slut här.
      const avbruten = new Promise<never>((_, nej) => { signal.addEventListener('abort', () => nej(signal.reason), { once: true }); });
      klara.set(fil, await Promise.race([las(fil, signal), avbruten]));
      for (const gammal of klara.keys()) {
        if (klara.size <= hogst) break;
        if (gammal !== fil && !behovs(gammal)) klara.delete(gammal);
      }
    } catch {
      missar.set(fil, (missar.get(fil) ?? 0) + 1);
    }
    slapp();
    pagar.delete(fil);
    if (stangning.aborted) return;
    nasta();
    for (const klar of vantande.splice(0)) klar();
    vidSvar();
  }
  function nasta(): void {
    while (pagar.size < SAMTIDIGT && ko.length > 0) {
      const [fil, ...resten] = ko;
      ko = resten;
      void hamtaEn(fil!);
    }
  }
  const vantar = (filer: readonly string[]): boolean => filer.some((fil) => pagar.has(fil) || ko.includes(fil));
  const den = (fil: string): T | null => klara.get(fil) ?? null;
  /** Ställer filerna först i kön, eller sist när ingen väntar på dem. */
  function begar(filer: readonly string[], sist = false): void {
    const nya = [...new Set(filer)].filter((fil) => !klara.has(fil) && !pagar.has(fil) && (missar.get(fil) ?? 0) < FORSOK);
    ko = sist ? [...new Set([...ko, ...nya])] : [...nya, ...ko.filter((fil) => !nya.includes(fil))];
    nasta();
  }
  return {
    begar, vantar, den,
    async hamtad(fil: string): Promise<T | null> {
      begar([fil]);
      while (vantar([fil])) await new Promise<void>((klar) => { vantande.push(klar); });
      return den(fil);
    },
  };
}

const samma = (a: readonly Bordskort[], b: readonly Bordskort[]): boolean =>
  a.length === b.length && a.every(({ id, motiv }, i) => id === b[i]!.id && motiv?.r === b[i]!.motiv?.r && motiv?.s === b[i]!.motiv?.s);

/**
 * Börjar hämta direkt. `ligger` är korten i scenen, och tom när den inte syns. Kör `synsIgen` när fliken visas igen. `las` byts
 * bara i proven, där uppackningen annars går på datorns egen tid.
 */
export function skapaScenspelare(val: Scenspelarval, las: typeof lasBakning = lasBakning): { lage(): Scenlage; ligger(): readonly KortId[]; synsIgen(): void; stang(): void } {
  const { kalla, scen, klipp, lugn, tid } = val;
  const stangning = new AbortController();
  const gemensamt = { tid, stangning: stangning.signal, vidSvar: () => skydda(stega) };
  const bakningar = skapaHamtning({ ...gemensamt, las: async (fil, avbryt) => las(await val.hamta(fil, avbryt)) });
  const filmer = skapaHamtning({ ...gemensamt, las: hamtaFilmen, hogst: FILMER, behovs: (fil) => planensFiler().includes(fil) });
  const pafilm = scen.dealer.slag === 'film';
  const rorelser = pafilm ? filmer : bakningar;
  const rader = pafilm ? filmrader(klipp) : scen.rorelser;
  let lage: Scenlage = 'hamtar';
  let yta: Scenyta | null = null;
  /** Den av de två som scenen har, när hennes första bild är framme. */
  let docka: Docka | null = null, film: Filmdealer | null = null;
  let plan: Scenplan | null = null;
  /** Planens led, eller null när valet inte gick att göra. Då läggs korten direkt på sin tid. */
  let steg: ReturnType<Scenplan['leden']> | null = null;
  /** Planen som dealern gör, rutan då alla dess kort ligger, och om hon är klar med den och vilar. */
  let gor: { readonly nyckel: string; readonly ligger: number; vilar: boolean } | null = null;
  let lagda: readonly Bordskort[] = [];
  /** Filmen går, eller har gått, sedan korten senast lades direkt. */
  let filmad = false;
  let timer: { readonly id: unknown } | null = null;

  /** Ett fel stänger scenen och når aldrig den som anropade. */
  function skydda(gorNagot: () => void): void {
    try {
      gorNagot();
    } catch {
      fall();
    }
  }
  function saga(): void {
    try {
      val.vidLage(lage);
    } catch {
      // Bildens lyssnare får aldrig stoppa scenen.
    }
  }
  function rensa(): void {
    if (timer) tid.rensa(timer.id);
    timer = null;
  }
  function stangScenen(): void {
    stangning.abort();
    rensa();
    tid.rensa(vakt);
    slapp();
    lagda = [];
    // Filmdealern först: hon har egna timrar.
    for (const del of [film, yta]) {
      try {
        del?.stang();
      } catch {
        // Grafiken kan redan vara borta.
      }
    }
    [yta, docka, film] = [null, null, null];
  }
  function fall(): void {
    if (stangning.signal.aborted) return;
    lage = 'platt';
    stangScenen();
    saga();
  }

  const planensFiler = (): readonly string[] => (steg?.steg ?? []).flatMap(({ klipp }) => klipp?.fil ?? []);
  function vidRam(): void {
    const ram = kalla.las();
    if (!ram) return;
    const ny = scenplanen(ram, plan);
    // Efter en ny anslutning kan serverns tid ha flyttats, så dealern ställs om också i samma plan.
    if (ram.forsta) gor = null;
    if (ny.nyckel !== plan?.nyckel) {
      try {
        steg = ny.leden(rader);
      } catch {
        steg = null;
      }
      if (!lugn) rorelser.begar(planensFiler());
    }
    plan = ny;
    // Bordet väntar medan lyssnaren kör. Det tunga görs i en egen timer.
    if (docka || film) senare(0);
  }
  function senare(ms: number): void {
    rensa();
    timer = { id: tid.satt(() => { timer = null; skydda(stega); }, Math.min(LANGSTA_VANTAN_MS, Math.max(1, Math.ceil(ms)))) };
  }

  const sista = (): number => docka!.rutor() - 1;
  const framme = (): boolean => docka!.ruta() >= sista();
  function stall(ruta: number): void {
    docka!.stall(ruta);
    docka!.fortsatt();
  }
  /** Korten på plats, och dealern i vila. */
  function laggDirekt(kort: readonly Bordskort[]): void {
    if (gor === null && !filmad && samma(kort, lagda)) return;
    gor = null;
    if (film) {
      // Ett klipp som går ställs på sin sista bild, och den står kvar.
      filmad = false;
      return film.spela([], { bord: { kort }, paTid: true });
    }
    if (!framme()) docka!.stall(sista());
    yta!.lagg({ kort });
  }
  /**
   * Leden från början, ställda på rutan för nu. Så hinner den som kommer mitt i planen ikapp, utan att se det som har hänt. Ger
   * rutan då alla kort ligger.
   */
  function borja({ bord, steg: leden }: NonNullable<typeof steg>, ruta: number): number {
    let gjorda = dockleden(leden, bakningar.den);
    try {
      docka!.spela(gjorda.led, { bord });
    } catch {
      // Två rörelser som inte möts, eller en för en annan docka. Korten kommer ändå.
      gjorda = dockleden(leden, () => null);
      docka!.spela(gjorda.led, { bord });
    }
    if (ruta >= 1) stall(ruta);
    return gjorda.ligger;
  }
  /** Filmens led från och med nu. Klockan lägger korten, så ett klipp som inte går att spela tar bara bort handen. */
  function borjaFilmen(stegen: NonNullable<typeof steg>, sedan: number): void {
    const { bord, led } = filmleden(stegen, (fil) => filmer.den(fil)?.rorelse ?? null, sedan);
    filmad = true;
    try {
      film!.spela(led, { bord, paTid: true });
    } catch {
      const utan = filmleden(stegen, () => null, sedan);
      film!.spela(utan.led, { bord: utan.bord, paTid: true });
    }
  }
  /** Ett varv i vilan, med korten som de ligger. Går det inte att spela står hon still. */
  function vila(nu: number): void {
    const nuLage = kalla.las()?.lage;
    const rad = nuLage && vilan(rader, nuLage, nu);
    if (rad) bakningar.begar([rad.fil]);
    const bakning = rad && bakningar.den(rad.fil);
    if (!bakning) return;
    try {
      docka!.spela([{ bakning, lagger: null }]);
    } catch {
      // Den förra vilan syns.
    }
  }

  /** Allt som ska ha hänt vid det här laget. Går att köra när som helst, och ställer själv nästa tid. */
  function stega(): void {
    if ((!docka && !film) || !plan) return;
    const nu = kalla.nu(), kort = plan.kort(nu);
    let nasta = plan.tider.find((en) => en > nu) ?? Infinity;
    if (lugn || !val.synlig()) laggDirekt(kort);
    else {
      if (!steg || steg.steg.length === 0) {
        if (gor?.nyckel !== plan.nyckel || !samma(kort, lagda)) laggDirekt(kort);
        gor ??= { nyckel: plan.nyckel, ligger: 0, vilar: false };
      } else if (gor?.nyckel !== plan.nyckel) {
        const langst = film && nasta < Infinity ? Math.max(plan.borjan + PLANENS_VANTAN_MS, nasta - FILMENS_FORSPRANG_MS) : plan.borjan + PLANENS_VANTAN_MS;
        const senast = Math.min(langst, nasta);
        if (nu < senast && rorelser.vantar(planensFiler())) {
          if (!samma(kort, lagda)) laggDirekt(kort);
          nasta = senast;
        } else if (film) {
          borjaFilmen(steg, nu - plan.borjan);
          gor = { nyckel: plan.nyckel, ligger: 0, vilar: false };
        } else {
          const ligger = borja(steg, plan.ruta(nu));
          gor = { nyckel: plan.nyckel, ligger, vilar: false };
        }
      } else if (docka && !gor.vilar && !framme()) {
        // Vid planens slut ligger allt, vad hon än har hunnit. Handen tillbaka till vilan får ta sin tid: ingen väntar på den.
        if (plan.slut !== null && nu >= plan.slut && docka.ruta() < gor.ligger) stall(Math.max(gor.ligger, plan.ruta(nu)));
        else if (docka.ruta() < plan.ruta(nu) - EFTER) stall(plan.ruta(nu));
      }
      // Filmen har sina egna timrar för korten, och ingen vila som rör sig.
      if (docka && gor?.nyckel === plan.nyckel) {
        if (framme()) {
          gor.vilar = true;
          vila(nu);
        }
        const kvar = ((sista() - docka.ruta()) * 1000) / RUTOR_PER_SEKUND;
        if (kvar > 0) nasta = Math.min(nasta, nu + Math.max(IGEN_MS, kvar));
      }
    }
    const nya = !samma(kort, lagda);
    lagda = kort;
    if (nya && lage === 'dealer') saga();
    if (nasta < Infinity) senare(nasta - nu);
  }

  /** Vilorna, förvalet först. Alla slutar i samma ställning. */
  const vilorna = (): readonly string[] => rader.filter(({ handling, till }) => handling === 'vila' && till.namn === VILAN)
    .toSorted((a, b) => Number(b.val === 'forval') - Number(a.val === 'forval')).map(({ fil }) => fil);
  /** Den första vilan som går att läsa. */
  async function grundvilan(): Promise<Bakning> {
    for (const fil of vilorna()) {
      const bakning = await bakningar.hamtad(fil);
      if (bakning) return bakning;
    }
    throw new Error('Dealern har ingen vila, och utan den syns hon inte.');
  }
  /** Filmen och dess kortspår. Spåret först: är det trasigt behövs inte filmen. */
  async function hamtaFilmen(fil: string, avbryt: AbortSignal): Promise<Hamtad> {
    const klippet = klipp.find((ett) => ett.film === fil);
    const rorelse = klippet && filmrorelsen(klippet, klippet.spar === null ? null : JSON.parse(new TextDecoder().decode(await val.hamta(klippet.spar, avbryt))));
    if (!rorelse) throw new Error('Klippet har inget kortspår som går att läsa.');
    const innehall = await val.hamta(fil, avbryt);
    if (innehall.length === 0) throw new Error('Filmen är tom.');
    return { film: new Blob([innehall as Uint8Array<ArrayBuffer>], { type: /\.webm($|\?)/.test(fil) ? 'video/webm' : 'video/mp4' }), rorelse };
  }
  /** Hennes första bild: vilan om hon har en, annars början på det första klipp som går att visa. */
  async function forstaBilden(dealern: Filmdealer, forst: Promise<Hamtad | null>): Promise<void> {
    for (const [nr, fil] of bildordningen().entries()) {
      const hamtad = await (nr === 0 ? forst : filmer.hamtad(fil));
      if (stangning.signal.aborted) return;
      try {
        if (hamtad) return await dealern.visa(hamtad.rorelse);
      } catch {
        // Nästa klipp.
      }
    }
    throw new Error('Inget av filmdealerns klipp går att visa.');
  }
  const bildordningen = (): readonly string[] => [...new Set([...vilorna(), ...rader.map(({ fil }) => fil)])];
  async function oppna(): Promise<Scenyta | null> {
    const oppnad = await val.oppna(fall);
    if (stangning.signal.aborted) {
      oppnad.stang();
      return null;
    }
    yta = oppnad;
    await oppnad.klar;
    if (stangning.signal.aborted) return null;
    oppnad.bytTillbehor({ sko: scen.sko, slask: scen.slask });
    return oppnad;
  }
  async function starta(): Promise<void> {
    const { dealer, filer: { bord, dockaTelefon } } = scen;
    // Den som anropade ska ha fått sin spelare innan vidLage körs.
    await Promise.resolve();
    if (dealer.slag === 'stillbild' || (pafilm && rader.length === 0) || bord === null) return fall();
    try {
      if (dealer.slag === 'film') {
        const forst = filmer.hamtad(bildordningen()[0]!);
        vidRam();
        const oppnad = await oppna();
        if (!oppnad) return;
        const dealern = oppnad.filmdealer({
          async hamta(adress) {
            const hamtad = filmer.den(adress);
            if (!hamtad) throw new Error('Filmen är inte hämtad.');
            return hamtad.film;
          },
          efter(ms, gor) {
            const id = tid.satt(() => skydda(gor), ms);
            return () => tid.rensa(id);
          },
          nu: () => kalla.nu(),
        });
        await forstaBilden(dealern, forst);
        if (stangning.signal.aborted) return dealern.stang();
        film = dealern;
      } else {
        const vilans = grundvilan();
        // Felet tas emot nedan. Fram till dess får det inte bli ett fel som ingen fångar.
        vilans.catch(() => {});
        vidRam();
        const oppnad = await oppna();
        if (!oppnad) return;
        const framstalld = await oppnad.docka({ fil: (val.telefon ? dockaTelefon : null) ?? dealer.fil, vila: await vilans });
        if (stangning.signal.aborted) return;
        docka = framstalld;
      }
      stega();
      if (stangning.signal.aborted) return;
      lage = 'dealer';
      tid.rensa(vakt);
      saga();
      if (!lugn) rorelser.begar(rader.map(({ fil }) => fil).slice(0, pafilm ? FILMER : Infinity), true);
    } catch {
      fall();
    }
  }

  const slapp = kalla.lyssna(() => skydda(vidRam));
  const vakt = tid.satt(fall, FORSTA_BILDEN_MS);
  void starta();
  return {
    lage: () => lage,
    ligger: () => (lage === 'dealer' ? lagda.map(({ id }) => id) : []),
    synsIgen() {
      gor = null;
      if (docka || film) skydda(stega);
    },
    stang() {
      if (!stangning.signal.aborted) stangScenen();
    },
  };
}
