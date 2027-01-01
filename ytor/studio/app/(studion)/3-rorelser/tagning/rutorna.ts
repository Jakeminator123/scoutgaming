// Bilden för en ruta i filmen, och hur mycket bilden hoppar vid ett streck. Utan React.
//
// Takten som är sparad är avrundad: 29,97 bilder i sekunden står som 30, och efter en halv minut är det en hel ruta fel. Därför räknas
// tiden för en ruta ur filmen själv, och varje ruta bekräftas med tiden som webbläsaren säger att den har. Går det inte blir det
// inget tal alls, aldrig ett gissat.
import type { Stillbild } from '@scout/innehall-filmklipp/lagring';
import { hoppMellan } from '@scout/innehall-filmklipp/matning';
import type { Streck } from '@scout/innehall-filmklipp/strecken';

/** Rutorna på var sin sida om ett streck. Null när filmen inte har någon ruta där. */
export type Par = Pick<Streck, 'fore' | 'efter'>;
export type Film = { readonly adress: string; readonly rutor: number; readonly takt: number; readonly bild: { readonly bredd: number; readonly hojd: number } };
/** `rgb` är bilden 160 punkter bred, som gränserna för hoppet är mätta på. */
export type Rutbild = { readonly adress: string; readonly rgb: Uint8Array };

// Tiden för en ruta ------------------------------------------------------------------------------------------------------

/** I sekunder: när den första rutan börjar, och hur länge en ruta visas. */
export type Filmmatt = { readonly forsta: number; readonly perRuta: number };

/** Så långt in i rutan ställs filmen, i andel av rutan. Mitt i rutan kan webbläsaren avrunda till nästa. */
const IN_I_RUTAN = 0.1;
/** Så långt från rutans början får webbläsarens tid vara, i rutor. Mer än så betyder att räkningen inte stämmer med filmen. */
const HOGST_FEL = 0.25;

/** Räknat ur den första och den sista rutans tid. Null när takten är en annan än den sparade: då är det inte den sista rutan. */
export function filmmatt(forsta: number, sista: number, { rutor, takt }: Pick<Film, 'rutor' | 'takt'>): Filmmatt | null {
  if (rutor < 2) return { forsta, perRuta: 1 / takt };
  const perRuta = (sista - forsta) / (rutor - 1);
  // Den sparade takten är avrundad till ett heltal.
  return perRuta > 0 && Math.abs(1 / perRuta - takt) <= 0.51 ? { forsta, perRuta } : null;
}

/** Dit filmen ska sökas för att rutan ska visas. */
export const tidFor = ({ forsta, perRuta }: Filmmatt, ruta: number): number => forsta + (ruta + IN_I_RUTAN) * perRuta;

/** Rutans nummer, ur tiden som webbläsaren säger att den börjar. Null när tiden ligger mellan två rutor. */
export function rutanVid({ forsta, perRuta }: Filmmatt, tid: number): number | null {
  const ruta = (tid - forsta) / perRuta;
  return Math.abs(ruta - Math.round(ruta)) <= HOGST_FEL ? Math.round(ruta) : null;
}

// Filmen i webbläsaren ---------------------------------------------------------------------------------------------------

/** Det som används av ett videoelement. */
export type Video = Pick<HTMLVideoElement, 'src' | 'muted' | 'playsInline' | 'currentTime' | 'duration' | 'seeking' | 'error' | 'play' | 'pause' | 'load' | 'removeAttribute'> & {
  preload: string;
  addEventListener(namn: 'seeked' | 'error', svara: () => void): void;
  /** Saknas i äldre webbläsare. */
  requestVideoFrameCallback?(svara: (nu: number, om: { readonly mediaTime: number }) => void): number;
};

/** Så länge väntas på en ruta, i ms. */
const LANGST = 10_000;

/** Det slutgiltiga nejet: filmen är framme, men rutorna ligger inte där de ska. */
type Matning = Filmmatt | 'stammer-inte';

/**
 * Ställer fram och spelar filmen på rutan när. Ett svar är sant först när webbläsaren har sagt att just den rutan visas. En ny
 * fråga, eller `stanna`, gör att den förra svarar nej. Mätningen av filmen avbryts aldrig av det, för nästa fråga behöver den.
 */
export function filmhuvud(video: Video, film: Pick<Film, 'adress' | 'rutor' | 'takt'>, langst = LANGST) {
  /** Tiden för rutan som visas. Webbläsaren säger inte till när en ruta som redan visas söks en gång till. */
  let visad: number | null = null;
  /** Tiden för filmens första ruta. */
  let forsta: number | null = null;
  /** Byts när filmen hämtas på nytt, så att en ruta ur den förra hämtningen inte räknas. */
  let hamtning = 0;
  let omgang = 0;
  let stangd = false;
  let prova = (): void => {};
  let matning: Matning | null = null;
  let pagar: Promise<Matning | null> | null = null;

  const folj = (min: number): void => {
    video.requestVideoFrameCallback?.((_, { mediaTime }) => {
      if (stangd || min !== hamtning) return;
      visad = mediaTime;
      folj(min);
      prova();
    });
  };
  const nyFraga = (): number => {
    omgang++;
    prova();
    return omgang;
  };
  /** Med `min` slutar den vänta när en ny fråga kommer. Bara en i taget väntar: frågorna väntar på mätningen först. */
  const vanta = (klart: () => boolean, min?: number): Promise<boolean> => new Promise((svara) => {
    let klocka: ReturnType<typeof setTimeout>;
    const slut = (svar: boolean): void => {
      clearTimeout(klocka);
      prova = () => {};
      svara(svar);
    };
    const stall = (): void => {
      // En flik som inte syns ritar inga rutor. Då räknas ingen tid.
      klocka = setTimeout(() => (globalThis.document?.hidden ? stall() : slut(false)), langst);
    };
    stall();
    prova = () => {
      if (stangd || video.error || (min !== undefined && min !== omgang)) slut(false);
      else if (klart()) slut(true);
    };
    prova();
  });
  const sok = (tid: number, klart: () => boolean, min?: number): Promise<boolean> => {
    video.currentTime = tid;
    return vanta(() => !video.seeking && klart(), min);
  };
  const visas = (matt: Filmmatt): number | null => (visad === null ? null : rutanVid(matt, visad));

  const stallFram = async (matt: Filmmatt, ruta: number, min?: number): Promise<boolean> => {
    if (!video.seeking && visas(matt) === ruta) return true;
    return sok(tidFor(matt, ruta), () => visas(matt) === ruta, min);
  };
  const hamta = (): void => {
    if (hamtning === 0) {
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.addEventListener('seeked', () => prova());
      video.addEventListener('error', () => prova());
    }
    [visad, forsta] = [null, null];
    folj(++hamtning);
    video.src = film.adress;
  };
  /** Null när filmen inte kom fram. Är den bara sen fortsätter samma hämtning. */
  const mat = async (): Promise<Matning | null> => {
    if (!video.requestVideoFrameCallback) return 'stammer-inte';
    if (hamtning === 0 || video.error) hamta();
    // Den första rutan visas av sig själv.
    if (!(await vanta(() => visad !== null))) return null;
    const borjan = (forsta ??= visad!);
    /** Filmen har sökt klart och visar en annan ruta än den gjorde. Då är det räkningen som inte stämmer. */
    const nejet = (fore: number): Matning | null => (!stangd && !video.error && !video.seeking && visad !== fore ? 'stammer-inte' : null);
    const ur = (): Filmmatt | null => filmmatt(borjan, visad!, film);
    if (ur() === null && !(await sok(video.duration, () => ur() !== null))) return nejet(borjan);
    const [matt, sista] = [ur()!, visad!];
    // Är antalet rutor fel med en enda hamnar rutan i mitten mellan två.
    return (await stallFram(matt, Math.floor(film.rutor / 2))) ? matt : nejet(sista);
  };
  /** Filmen hämtas och mäts första gången någon frågar. Bara ett slutgiltigt svar sparas, och inte längre än hämtningen håller. */
  const matt = async (): Promise<Filmmatt | null> => {
    if (video.error) matning = null;
    const svar = matning ?? (await (pagar ??= (async () => {
      try {
        return (matning = await mat());
      } finally {
        pagar = null;
      }
    })()));
    return svar === 'stammer-inte' ? null : svar;
  };
  /** Sant när filmen inte kom fram. Det kan gå nästa gång, till skillnad från en film som inte går att mäta. */
  const brots = (): boolean => matning === null || video.error !== null;

  return {
    brots,
    /** Bröts hämtningen görs den om en gång. */
    async stall(ruta: number): Promise<boolean> {
      const min = nyFraga();
      const galler = (): boolean => min === omgang && !stangd;
      const forsok = async (): Promise<boolean> => {
        const matten = await matt();
        return matten !== null && galler() && stallFram(matten, ruta, min);
      };
      return (await forsok()) || (galler() && brots() && (await forsok()));
    },
    /** Spelar från rutan som står framme och stannar när `ruta` har visats så länge som en ruta ska. */
    async spelaTill(ruta: number): Promise<boolean> {
      const min = nyFraga();
      const matten = await matt();
      if (matten === null || min !== omgang || stangd) return false;
      const framme = vanta(() => (visas(matten) ?? -1) >= ruta, min);
      // Avbryts av pause(). Kommer filmen aldrig igång tar tiden slut.
      video.play().catch(() => {});
      const gick = await framme;
      if (min !== omgang) return false;
      video.pause();
      if (gick) await new Promise((klar) => setTimeout(klar, matten.perRuta * 1000));
      return gick && min === omgang && !stangd;
    },
    /** Stannar filmen där den är. */
    stanna(): void {
      nyFraga();
      video.pause();
    },
    /** Släpper filmen. Huvudet går inte att använda mer. */
    stang(): void {
      stangd = true;
      prova();
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
  };
}
export type Filmhuvud = ReturnType<typeof filmhuvud>;

// Bilderna på var sin sida om strecket ------------------------------------------------------------------------------------

const VISAD_BREDD = 400;
const MATBREDD = 160;

function rita(kalla: CanvasImageSource, { bredd, hojd }: Film['bild'], nyBredd: number): { readonly duk: HTMLCanvasElement; readonly pensel: CanvasRenderingContext2D } {
  const duk = document.createElement('canvas');
  duk.width = nyBredd;
  duk.height = Math.max(1, Math.round((nyBredd * hojd) / bredd));
  const pensel = duk.getContext('2d', { willReadFrequently: true });
  if (!pensel) throw new Error('Webbläsaren kan inte läsa bilden.');
  // Annars hoppar den över punkter när bilden blir mycket mindre, och talet blir för högt.
  pensel.imageSmoothingQuality = 'high';
  pensel.drawImage(kalla, 0, 0, duk.width, duk.height);
  return { duk, pensel };
}

/** Punkterna som hoppet räknas på, i rött, grönt och blått. */
function punkterna(kalla: CanvasImageSource, bild: Film['bild']): Uint8Array {
  const { duk, pensel } = rita(kalla, bild, MATBREDD);
  const { data } = pensel.getImageData(0, 0, duk.width, duk.height);
  const rgb = new Uint8Array((data.length / 4) * 3);
  for (let i = 0, j = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) rgb[j++] = data[i + k]!;
  return rgb;
}

/** Null när bilden inte går att hämta. */
export async function lasStillbild(adress: string, bild: Film['bild']): Promise<Rutbild | null> {
  try {
    const still = new Image();
    still.src = adress;
    await still.decode();
    return { adress, rgb: punkterna(still, bild) };
  } catch {
    return null;
  }
}

/** Så många rutor ur filmen minns sidan, så att ett streck går att flytta fram och tillbaka utan att vänta. */
const MINNS = 60;

/** Läser rutor ur filmen, en i taget. Filmen hämtas först när någon frågar. Null när rutan inte gick att bekräfta. */
export function skapaFilmlasare(film: Film) {
  const lasta = new Map<number, Rutbild>();
  let oppen: { readonly video: HTMLVideoElement; readonly huvud: Filmhuvud } | null = null;
  let ko: Promise<unknown> = Promise.resolve();
  /** Så många gånger filmen inte har kommit fram. */
  let brutna = 0;

  const las = async (ruta: number, avbrott: AbortSignal, fore: number): Promise<Rutbild | null> => {
    if (avbrott.aborted) return null;
    const redan = lasta.get(ruta);
    if (redan) return redan;
    // Kom filmen inte fram för rutan före i kön får de andra sitt nej på en gång. Annars väntar var och en lika länge.
    if (fore !== brutna) return null;
    if (!oppen) {
      const video = document.createElement('video');
      oppen = { video, huvud: filmhuvud(video, film) };
    }
    const { video, huvud } = oppen;
    if (!(await huvud.stall(ruta))) {
      if (huvud.brots()) brutna++;
      return null;
    }
    const ny = { adress: rita(video, film.bild, VISAD_BREDD).duk.toDataURL('image/jpeg', 0.85), rgb: punkterna(video, film.bild) };
    lasta.set(ruta, ny);
    if (lasta.size > MINNS) lasta.delete(lasta.keys().next().value!);
    return ny;
  };
  return {
    las(ruta: number, avbrott: AbortSignal): Promise<Rutbild | null> {
      const fore = brutna;
      const svar = ko.then(() => las(ruta, avbrott, fore)).catch(() => null);
      ko = svar;
      return svar;
    },
    /** Släpper filmen. Frågar någon igen öppnas den på nytt. */
    stang(): void {
      oppen?.huvud.stang();
      oppen = null;
    },
  };
}

/**
 * Stillbilderna för paret, när varje ruta i det har en. Annars null, och då kommer båda bilderna ur filmen. En stillbild ger ett
 * lite högre tal än filmen, så källorna blandas aldrig.
 */
export function stillbilderna({ fore, efter }: Par, bilder: readonly Stillbild[]): { readonly fore: string | null; readonly efter: string | null } | null {
  const filen = (ruta: number): string | undefined => bilder.find((en) => en.ruta === ruta)?.filId;
  const [a, b] = [fore === null ? null : filen(fore), efter === null ? null : filen(efter)];
  return a === undefined || b === undefined ? null : { fore: a, efter: b };
}

export type Kallor = {
  /** Stillbilden med filens id. */
  still(filId: string): Promise<Rutbild | null>;
  film(ruta: number, avbrott: AbortSignal): Promise<Rutbild | null>;
};
/** Adresserna till bilderna, och hoppet från 0 till 255. En bild som saknas är null, och utan båda blir det inget tal. */
export type Parbild = { readonly fore: string | null; readonly efter: string | null; readonly hopp: number | null };

export async function lasParet(par: Par, bilder: readonly Stillbild[], kallor: Kallor, avbrott: AbortSignal): Promise<Parbild> {
  const stilla = stillbilderna(par, bilder);
  const las = async (sida: 'fore' | 'efter'): Promise<Rutbild | null> => {
    const ruta = par[sida];
    if (ruta === null) return null;
    return stilla ? kallor.still(stilla[sida]!) : kallor.film(ruta, avbrott);
  };
  const [fore, efter] = await Promise.all([las('fore'), las('efter')]);
  return { fore: fore?.adress ?? null, efter: efter?.adress ?? null, hopp: fore && efter ? hoppMellan(fore.rgb, efter.rgb).bild : null };
}
