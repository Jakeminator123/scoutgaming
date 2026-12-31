// Bryggan mellan två öppna anslutningar: spelservern på ena sidan och webbläsaren på den andra.
// Den tolkar inte ramarna och skickar aldrig om ett meddelande. Den första stängningen gäller.
import { isUtf8 } from 'node:buffer';
import { WebSocket } from 'ws';

type Anslutning = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send' | 'ping' | 'pong' | 'close' | 'terminate' | 'on'>;

export const TAK = {
  /** Vercel kapar funktionen vid 600 sekunder, utan stängningsram. Bryggan hinner säga till före det. */
  livstidMs: 590_000,
  /** Ett tyst bord skickar inget på flera minuter, och ett lager emellan kan stänga en tyst anslutning. */
  pingMs: 25_000,
  /** Pingar från webbläsaren på pingMs. En sida kan inte skicka ping, så bara ett lager emellan gör det. */
  maxPingar: 25,
  /** Byte som får vänta åt vardera hållet. */
  maxBuffrat: 262_144,
  /** Ramar som får vänta på att webbläsaren kopplas in. */
  maxMeddelanden: 256,
  kopplaMs: 10_000,
  stangMs: 2_000,
} as const;

export type Brygga = {
  /** Klar när båda sidor är stängda. */
  readonly klar: Promise<void>;
  /** Kopplar in webbläsaren och ger klar. */
  koppla(webblasaren: Anslutning): Promise<void>;
  /** Stänger båda sidor med 1011. */
  avbryt(): void;
};

const EGET_SKAL = 'Transport closed';

/** Koderna som får stå i en stängningsram. 1004, 1005 och 1006 är reserverade. */
const farSkickas = (kod: unknown): kod is number =>
  typeof kod === 'number' &&
  Number.isInteger(kod) &&
  ((kod >= 1000 && kod <= 1014 && ![1004, 1005, 1006].includes(kod)) || (kod >= 3000 && kod <= 4999));

/** Det som skickas vidare: en giltig kod, och ett skäl på högst 123 byte giltig UTF-8. */
function stangning(kod: unknown, skal: unknown = EGET_SKAL): { kod: number; skal: string } {
  if (!farSkickas(kod)) return { kod: 1011, skal: EGET_SKAL };
  const giltigt =
    typeof skal === 'string'
      ? skal.isWellFormed() && Buffer.byteLength(skal) <= 123
      : Buffer.isBuffer(skal) && skal.length <= 123 && isUtf8(skal);
  return { kod, skal: giltigt ? String(skal) : EGET_SKAL };
}

export function skapaBrygga(spelservern: Anslutning, tak: Partial<Record<keyof typeof TAK, number>> = {}): Brygga {
  const { livstidMs, pingMs, maxPingar, maxBuffrat, maxMeddelanden, kopplaMs, stangMs } = { ...TAK, ...tak };
  const { promise: klar, resolve: losKlar } = Promise.withResolvers<void>();
  const ko: { data: Buffer; binar: boolean }[] = [];
  let koByte = 0;
  /** Webbläsarens pingar sedan klockan för ping gick senast. */
  let pingar = 0;
  /** Sidorna som har fått en ping och inte svarat än. */
  const utanSvar = new Set<Anslutning>();
  let webblasaren: Anslutning | undefined;
  /** Den första stängningen. */
  let slut: { kod: number; skal: string } | undefined;
  let stanger = false;
  let avbruten = false;
  let fardig = false;
  let stangTimer: NodeJS.Timeout | undefined;

  const tomKo = () => {
    ko.length = 0;
    koByte = 0;
  };
  const avsluta = () => {
    if (fardig) return;
    fardig = true;
    for (const timer of [kopplaTimer, livstidTimer, stangTimer]) clearTimeout(timer);
    clearInterval(pingTimer);
    tomKo();
    losKlar();
  };
  const stangSida = (sida: Anslutning | undefined) => {
    if (!sida || !slut || sida.readyState >= WebSocket.CLOSING) return;
    try {
      sida.close(slut.kod, slut.skal);
    } catch {
      sida.terminate();
    }
  };
  const stang = (kod: unknown = 1011, skal?: unknown) => {
    if (stanger) return;
    slut ??= stangning(kod, skal);
    stanger = true;
    // Sätts före close(), som kan ge händelsen close direkt och då avsluta bryggan.
    stangTimer = setTimeout(() => {
      for (const sida of [webblasaren, spelservern]) if (sida && sida.readyState !== WebSocket.CLOSED) sida.terminate();
      avsluta();
    }, stangMs);
    stangTimer.unref();
    stangSida(webblasaren);
    stangSida(spelservern);
  };
  /** Avslutar när båda sidor är stängda. En avbruten brygga väntar inte på någon webbläsare. */
  const provaSlut = () => {
    const webblasarenBorta = webblasaren ? webblasaren.readyState === WebSocket.CLOSED : avbruten;
    if (webblasarenBorta && spelservern.readyState === WebSocket.CLOSED) avsluta();
  };
  const skicka = (sida: Anslutning, data: Buffer, binar: boolean) => {
    // Stängningsramen kommer före händelsen close. Ramar däremellan släpps, så att händelsen får säga koden och skälet.
    if (sida.readyState >= WebSocket.CLOSING) return;
    if (sida.bufferedAmount + data.length > maxBuffrat) {
      stang(1013);
      return;
    }
    try {
      sida.send(data, { binary: binar }, (fel) => {
        if (fel) stang(1011);
      });
    } catch {
      stang(1011);
    }
  };
  const vaktaPing = (sida: Anslutning) => {
    // Läser motparten inte svaren på sina pingar växer de i minnet, så de räknas in i taket.
    sida.on('ping', () => {
      if (sida.bufferedAmount > maxBuffrat) stang(1013);
    });
    sida.on('pong', () => utanSvar.delete(sida));
  };

  const kopplaTimer = setTimeout(() => stang(1011), kopplaMs);
  const livstidTimer = setTimeout(() => stang(1001), livstidMs);
  const pingTimer = setInterval(() => {
    pingar = 0;
    for (const sida of [webblasaren, spelservern]) {
      if (sida?.readyState !== WebSocket.OPEN) continue;
      // Inget svar på en hel period: sidan är borta utan att ha stängt. Annars håller bryggan spelarens närvaro vid liv.
      if (utanSvar.has(sida)) {
        stang(1011);
        return;
      }
      utanSvar.add(sida);
      try {
        sida.ping();
      } catch {
        // Sidans egen händelse, error eller close, stänger bryggan.
      }
    }
  }, pingMs);
  for (const timer of [kopplaTimer, livstidTimer, pingTimer]) timer.unref();

  vaktaPing(spelservern);
  spelservern.on('message', (data, binar) => {
    if (slut) return;
    if (webblasaren) {
      skicka(webblasaren, data, binar);
      return;
    }
    // De första ramarna kan komma i samma läsning som spelserverns 101.
    if (koByte + data.length > maxBuffrat || ko.length >= maxMeddelanden) {
      stang(1013);
      return;
    }
    ko.push({ data, binar });
    koByte += data.length;
  });
  spelservern.on('error', () => stang(1011));
  spelservern.on('close', (kod, skal) => {
    // En spelserver som försvann utan stängningsram har startat om (1012). Det är inget internt fel.
    slut ??= kod === 1005 || kod === 1006 ? stangning(1012) : stangning(kod, skal);
    if (webblasaren) stang();
    provaSlut();
  });

  return {
    klar,
    avbryt() {
      avbruten = true;
      stang(1011);
      provaSlut();
    },
    koppla(ny) {
      if (webblasaren) throw new Error('Bryggan har redan en webbläsare.');
      webblasaren = ny;
      clearTimeout(kopplaTimer);
      vaktaPing(ny);
      // ws svarar själv på spelserverns ping men inte på webbläsarens. Varje svar kostar en skrivning, hur litet det än är.
      ny.on('ping', (data) => {
        if (++pingar > maxPingar) stang(1008);
        else ny.pong(data);
      });
      ny.on('error', () => stang(1011));
      ny.on('close', (kod, skal) => {
        stang(kod, skal);
        provaSlut();
      });
      ny.on('message', (data, binar) => skicka(spelservern, data, binar));
      if (fardig) ny.terminate();
      else if (stanger) stangSida(ny);
      else {
        for (const { data, binar } of ko) skicka(ny, data, binar);
        tomKo();
        if (slut) stang();
      }
      return klar;
    },
  };
}
