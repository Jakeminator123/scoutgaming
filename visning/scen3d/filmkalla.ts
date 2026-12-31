// Filmhuvudet med ett videoelement. Filmen hämtas hel och spelas ur minnet, så att servern inte behöver svara på delar av en fil.
import { type Filmhuvud, type Filmklipp, webb } from './typer.ts';

/** Så långt in i rutan ställs filmen, i andel av rutan. I mitten av den hann webbläsaren förbi den första rutan i casinos mätning. */
const IN_I_RUTAN = 0.1;
/** Så länge får en film hämtas och ställas fram innan den räknas som borta, i ms. */
const LANGST = 15_000;
/**
 * Så länge får en hämtning vara utan svar innan nästa som frågar börjar en till, i ms. Kortare än LANGST, så att den som gav
 * upp och försöker igen aldrig väntar på samma hämtning.
 */
const HANGER = 10_000;
/** Så länge väntar en sökning på att rutan ritas, i ms. Alla webbläsare säger inte till när filmen står stilla. */
const RITAS = 250;
/** Bilden som det gröna mäts i. */
const MATBILD = { bredd: 160, hojd: 90 };

/** Det huvudet använder av ett videoelement. */
type Video = {
  muted: boolean;
  playsInline: boolean;
  preload: 'auto';
  src: string;
  currentTime: number;
  readonly seeking: boolean;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(namn: 'src'): void;
  addEventListener(namn: string, svara: () => void, val: { signal: AbortSignal }): void;
  requestVideoFrameCallback?(svara: (nu: number, om: { readonly mediaTime: number }) => void): number;
  cancelVideoFrameCallback?(nr: number): void;
};
type Matduk = {
  width: number;
  height: number;
  getContext(
    slag: '2d',
    val: { willReadFrequently: true },
  ): {
    drawImage(bild: unknown, x: number, y: number, bredd: number, hojd: number): void;
    getImageData(x: number, y: number, bredd: number, hojd: number): { readonly data: ArrayLike<number> };
  } | null;
};
const skapaDel = <Del>(namn: 'video' | 'canvas'): Del => webb.document.createElement(namn as 'canvas') as unknown as Del;

/** Bildens punkter i RGBA, förminskad till 160 gånger 90. För matGront och matMask. */
export function lasPunkter(bild: unknown): ArrayLike<number> {
  const { bredd, hojd } = MATBILD;
  const duk = skapaDel<Matduk>('canvas');
  duk.width = bredd;
  duk.height = hojd;
  const pensel = duk.getContext('2d', { willReadFrequently: true });
  if (!pensel) throw new Error('Webbläsaren kan inte läsa bilden.');
  pensel.drawImage(bild, 0, 0, bredd, hojd);
  return pensel.getImageData(0, 0, bredd, hojd).data;
}

/** `avbryt` bryts när det sista huvudet som delar hämtningen släpps. En hämtning som inte läser den får gå klart. */
type Hamta = (adress: string, avbryt: AbortSignal) => Promise<Blob>;

async function hamtaFilm(adress: string, avbryt: AbortSignal): Promise<Blob> {
  const svar = await fetch(adress, { signal: avbryt });
  if (!svar.ok) throw new Error('Filmen gick inte att hämta.');
  return svar.blob();
}

/** En film i lagret. Alla som väntar delar `film`. */
type Lagrad = { readonly film: Promise<string>; begar(): void };

/**
 * Varje `begar` börjar en hämtning om det behövs: den första gången, och när den senaste hänger. Den som svarar först gäller,
 * så en långsam film kommer ändå fram. Bara den senaste kan neka filmen, och efter svaret gör de andra ingenting.
 */
function lagra(hamta: () => Promise<Blob>): Lagrad {
  let begar = (): void => {};
  const film = new Promise<string>((klart, neka) => {
    let svarat = false;
    let hanger = true;
    let senaste = 0;
    begar = () => {
      if (svarat || !hanger) return;
      const svar = hamta();
      const denna = ++senaste;
      hanger = false;
      const klocka = setTimeout(() => (hanger = true), HANGER);
      svar
        .then((fil) => {
          if (svarat) return;
          klart(URL.createObjectURL(fil));
          svarat = true;
        })
        .catch((fel: unknown) => {
          if (svarat || denna !== senaste) return;
          neka(fel);
          svarat = true;
        })
        .finally(() => clearTimeout(klocka));
    };
  });
  return { film, begar };
}

/** Hämtade filmer, som adresser i minnet. De delas av huvudena som hämtar på samma sätt, och släpps med det sista av dem. */
const lagren = new Map<Hamta, { huvuden: number; readonly filmer: Map<string, Lagrad>; readonly avbryt: AbortController }>();

function oppnaLager(hamta: Hamta): { film(adress: string): Promise<string>; slapp(): void } {
  const lager = lagren.get(hamta) ?? { huvuden: 0, filmer: new Map<string, Lagrad>(), avbryt: new AbortController() };
  lagren.set(hamta, lager);
  lager.huvuden++;
  return {
    film(adress) {
      let lagrad = lager.filmer.get(adress);
      if (!lagrad) {
        lagrad = lagra(() => hamta(adress, lager.avbryt.signal));
        lager.filmer.set(adress, lagrad);
        // En hämtning som gick fel ska gå att göra om.
        lagrad.film.catch(() => lager.filmer.delete(adress));
      }
      lagrad.begar();
      return lagrad.film;
    },
    slapp() {
      if (--lager.huvuden > 0) return;
      lagren.delete(hamta);
      // Det som inte är framme behövs inte längre. Ingen väntar på svaret: varje huvud har redan avbrutit sitt.
      lager.avbryt.abort();
      for (const { film } of lager.filmer.values()) film.then((adress) => URL.revokeObjectURL(adress), () => {});
    },
  };
}

/** Ett huvud som spelar film ur `adress`. Två huvuden med samma `hamta` delar det som hämtas. */
export function videohuvud(hamta: Hamta = hamtaFilm): Filmhuvud {
  const lager = oppnaLager(hamta);
  const video = skapaDel<Video>('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  let avbryt = new AbortController();
  let klippet: Filmklipp | null = null;
  let visad: number | null = null;
  let vidRuta = (): void => {};
  let slut = false;

  let fraga: number | undefined;
  const lyssna = (): void => {
    fraga = video.requestVideoFrameCallback?.((_, { mediaTime }) => {
      // mediaTime är rutans början. Under en sökning kan det vara rutan från före den.
      if (klippet && !video.seeking) visad = Math.round(mediaTime * klippet.bilderPerSekund);
      vidRuta();
      lyssna();
    });
  };
  lyssna();

  /** Löftet, men nekat så fort arbetet avbryts. */
  const medan = <Svar>(signal: AbortSignal, lofte: Promise<Svar>): Promise<Svar> =>
    new Promise((klart, neka) => {
      const stopp = (): void => neka(new Error('Filmen hann inte fram, eller behövs inte längre.'));
      if (signal.aborted) stopp();
      signal.addEventListener('abort', stopp, { once: true });
      lofte.then(klart, neka);
    });
  const handelse = (signal: AbortSignal, namn: string): Promise<void> =>
    medan(
      signal,
      new Promise((klart, neka) => {
        video.addEventListener(namn, klart, { signal });
        video.addEventListener('error', () => neka(new Error('Filmen går inte att läsa.')), { signal });
      }),
    );

  const stallFram = async (signal: AbortSignal, klipp: Filmklipp, ruta: number): Promise<void> => {
    const adress = await medan(signal, lager.film(klipp.adress));
    if (video.src !== adress) {
      const laddad = handelse(signal, 'loadeddata');
      video.src = adress;
      await laddad;
    }
    klippet = klipp;
    visad = null;
    const sokt = handelse(signal, 'seeked');
    video.currentTime = (ruta + IN_I_RUTAN) / klipp.bilderPerSekund;
    await sokt;
    if (video.requestVideoFrameCallback && visad !== ruta) {
      const ritad = new Promise<void>((klart) => {
        vidRuta = () => visad === ruta && klart();
        setTimeout(klart, RITAS);
      });
      await medan(signal, ritad);
    }
    visad = ruta;
  };

  return {
    bild: video,
    hamta(klipp) {
      // Går det fel märks det när filmen ska ställas fram.
      if (!slut) lager.film(klipp.adress).catch(() => {});
    },
    async ladda(klipp, ruta) {
      avbryt.abort();
      if (slut) throw new Error('Huvudet är stängt.');
      const denna = (avbryt = new AbortController());
      video.pause();
      const klocka = setTimeout(() => denna.abort(), LANGST);
      try {
        await stallFram(denna.signal, klipp, ruta);
      } catch (fel) {
        // Ett element som har fastnat på en fil börjar om med nästa.
        if (avbryt === denna && !slut) video.removeAttribute('src');
        throw fel;
      } finally {
        clearTimeout(klocka);
        denna.abort();
      }
    },
    spela() {
      // En start som nekas märks på att ingen ny ruta kommer.
      video.play().catch(() => {});
    },
    stanna: () => video.pause(),
    ruta() {
      if (!klippet || video.requestVideoFrameCallback) return visad;
      return video.seeking ? visad : Math.floor(video.currentTime * klippet.bilderPerSekund + 0.01);
    },
    slapp() {
      if (slut) return;
      slut = true;
      avbryt.abort();
      if (fraga !== undefined) video.cancelVideoFrameCallback?.(fraga);
      video.pause();
      video.removeAttribute('src');
      video.load();
      lager.slapp();
    },
  };
}
