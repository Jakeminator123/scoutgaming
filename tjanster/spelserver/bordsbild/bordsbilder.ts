// När en bordsbild ska byggas: bordet läses om när något är sparat där, och en gång till när det nya har visats färdigt.
//
// Inget här hålls in av någon. Den som säger till får svaret direkt, läsningarna går i bakgrunden och en i taget för hela
// servern, och ett fel blir en rad i loggen. Rundan, utfallet och saldot vet inte att filen finns.
import { GLOMSKAN_SYNS_MS, type Glomska, type Glomskerad } from '@scout/grund-spelbord';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { KLOCKTOLERANS_MS, type Bordet } from '@scout/tjanster-sprites/kontrakt';
import { felkod, skapaGlesLogg } from '../logg.ts';
import type { Klocka, Logga, Spritesval } from '../typer.ts';
import { innehallet, skedet } from './bilden.ts';
import { type Sandval, skapaSandning, type Utfall } from './sandning.ts';
import { skapaSpelarna } from './spelarna.ts';

/** Läsningarna. De avbryts när tjänsten stängs, och stängningen väntar in den som pågår. */
export type Bildportar = Readonly<{
  sprites: Spritesval;
  klocka: Klocka;
  logga: Logga;
  /** De som är med vid bordet, med eller utan plats. */
  medlemmar: (bordId: string) => Promise<readonly string[]>;
  /** Spelarens synliga läge, samma urval som kanalen skickar. */
  lage: (bordId: string, spelareId: string) => Promise<Bordslage>;
  presentation: (bordId: string) => Promise<Presentation | null>;
  /** Bordets bolag, och dealern i den utlagda versionen. null: scenen har ingen. */
  dealern: (bordId: string, spelversion: number) => Promise<{ bolagId: string; dealerId: string | null }>;
  /** Glömskorna som någon server har skrivit i kön de senaste minuterna. */
  glomda: () => Promise<readonly Glomskerad[]>;
}>;
/**
 * Sprites tar bort den glömda ur varje bild som inte är skickad mer än toleransen efter glömskan. En ny bild går därför när den
 * tiden har gått, med en gång till för att klockorna får skilja lika mycket.
 */
export const NY_BILD_EFTER_MS = 2 * KLOCKTOLERANS_MS + 500;
/** Förvalen står efter varje fält. Bara prov anger egna. */
export type Bildtider = Readonly<{
  /** 5 000 mellan två nya bilder efter okant_bord, och efter en läsning som föll. */
  igenMs: number;
  /** 60 000 mellan två försök att läsa dealern, och mellan två rader med samma orsak i loggen. */
  sallanMs: number;
  hamta?: Sandval['hamta'];
  anropMs?: number;
}>;
const TIDER: Bildtider = { igenMs: 5_000, sallanMs: 60_000 };

export type Bordsbilder = Readonly<{
  /** Spelarens namn, när den ansluter eller skickar ett kommando. */
  heter(aktor: { readonly kontoId: string; readonly namn: string }): void;
  /** Något är sparat vid bordet. */
  andrat(bordId: string): void;
  /** Varvet är klart och har levererat presentationen. Bara ett bord som väntar på den läses om. */
  observerat(bordId: string): void;
  /** Glömskan är skriven i kön: historiken börjar om och en bild som väntar kastas, innan anropet är tillbaka. Sedan byggs en ny. */
  glom(glomska: Glomskerad): void;
  /** Sprites har glömt, och behöver snart en bild som är nyare än glömskan. */
  glomd(glomska: Glomska): void;
  /** Gör det som en annan server har skrivit i kön. */
  synka(): Promise<void>;
  stang(): Promise<void>;
}>;

type Bord = {
  readonly id: string;
  /** Sparat sedan den senaste läsningen började. */
  smutsigt: boolean;
  laser: boolean;
  /** Läget och presentationen hörde inte ihop, eller läsningen föll. Nästa varv försöker igen, tidigast då. */
  vantarTill: number | null;
  timer: NodeJS.Timeout | undefined;
  /** De som satt där i den senaste bilden. En av dem får visa bordet när alla har rest sig. */
  sittande: readonly string[];
  dealern: { spelversion: number; bolagId: string; dealerId: string | null } | null;
  dealernTidigast: number;
  /** Skälet till att bordet inte får någon bild är loggat. */
  sagt: boolean;
  igenTidigast: number;
};

export function skapaBordsbilder(portar: Bildportar, tider: Partial<Bildtider> = {}): Bordsbilder {
  const { sprites, klocka, logga, medlemmar, lage: lasLage, presentation: lasPresentation, dealern: lasDealern, glomda } = portar;
  const { igenMs, sallanMs, hamta, anropMs } = { ...TIDER, ...tider };
  const spelarna = skapaSpelarna(sprites.referenshemlighet);
  const borden = new Map<string, Bord>();
  let ko: Promise<void> = Promise.resolve();
  let stangd = false;
  const skriv = skapaGlesLogg('bordsbild', { logga, klocka, sallanMs });

  const sandning = skapaSandning({
    sprites, klocka, ...(hamta ? { hamta } : {}), ...(anropMs === undefined ? {} : { anropMs }),
    vidUtfall({ bord, bolag }, { orsak, ...falt }: Utfall, tidMs) {
      if (orsak === 'klart') return;
      skriv(orsak, { bordId: bord, bolagId: bolag, ...falt, tidMs });
      const ett = borden.get(bord);
      if (orsak !== 'okant_bord' || !ett || klocka.nu() < ett.igenTidigast) return;
      ett.igenTidigast = klocka.nu() + igenMs;
      andrat(bord);
    },
  });

  // Glömskan ------------------------------------------------------------------------------------------------------------

  /** Då kön senast var läst. Från början är minnet tomt, och inget i det kan vara glömt. */
  let synkad = klocka.nu();
  const nyaBilder = new Set<NodeJS.Timeout>();

  function nyBild(glomska: Glomska): void {
    for (const bordId of spelarna.bordenFor(glomska)) {
      sandning.kasta(bordId);
      andrat(bordId);
    }
  }
  function glom(glomska: Glomskerad): void {
    if (spelarna.glom(glomska)) nyBild(glomska);
  }
  async function synka(): Promise<void> {
    const borjan = klocka.nu();
    const rader = await glomda();
    // En rad lämnar kön en stund efter att den är klar. Har servern inte kunnat läsa den på länge vet den inte vad den har missat.
    if (borjan - synkad > GLOMSKAN_SYNS_MS / 2) spelarna.glomAlla();
    rader.forEach(glom);
    synkad = borjan;
  }

  // Läsningen -----------------------------------------------------------------------------------------------------------

  /** Dealern läses en gång per version. null: bordet får ingen bild, och ett påhittat id skickas aldrig. */
  async function bordetMedDealer(bord: Bord, spelversion: number): Promise<Bordet | null> {
    if (bord.dealern?.spelversion !== spelversion) {
      if (klocka.nu() < bord.dealernTidigast) return null;
      try {
        bord.dealern = { spelversion, ...(await lasDealern(bord.id, spelversion)) };
        bord.dealernTidigast = 0;
      } catch (fel) {
        if (stangd) return null;
        bord.dealernTidigast = klocka.nu() + sallanMs;
        sagEnGang(bord, { orsak: 'dealern_gar_inte_att_lasa', kod: felkod(fel) });
        return null;
      }
    }
    const { bolagId: bolag, dealerId: dealer } = bord.dealern!;
    if (dealer !== null) return { bolag, bord: bord.id, dealer };
    sagEnGang(bord, { orsak: 'dealern_saknas', bolagId: bolag });
    return null;
  }
  function sagEnGang(bord: Bord, falt: Readonly<Record<string, string>>): void {
    if (bord.sagt) return;
    bord.sagt = true;
    logga({ slag: 'bordsbild', bordId: bord.id, ...falt, antal: 1 });
  }

  /** Falskt: något saknas än, och nästa varv ska försöka igen. */
  async function las(bord: Bord): Promise<boolean> {
    const revision = spelarna.revision();
    const [tittare = bord.sittande[0]] = await medlemmar(bord.id);
    if (tittare === undefined) return true;
    const forsta = await lasLage(bord.id, tittare);
    const sittande = [...new Set(forsta.owners.filter((vem) => vem !== null))];
    const lagen: Bordslage[] = [];
    for (const vem of sittande) lagen.push(vem === tittare ? forsta : await lasLage(bord.id, vem));
    const presentation = await lasPresentation(bord.id);
    // Tiden som bilden bär. En glömska som skrivs efter den gör bilden för gammal för att sparas hos Sprites.
    const last = klocka.nu();
    // Ett läge som sparades under läsningen hör till nästa bild.
    if (lagen.some(({ version }) => version !== forsta.version)) return false;
    const skede = skedet(forsta, presentation, last);
    if (!skede) return false;
    if (skede.igen !== null) lasOmVid(bord, skede.igen);
    if (skede.fas === null) return true;
    // Ett tomt bord som ingen har fått en bild av är inget att berätta om.
    if (sittande.length === 0 && bord.sittande.length === 0) return true;

    const bordet = await bordetMedDealer(bord, forsta.configVersion);
    if (!bordet) return true;
    // Sist, så att varje glömska från före den här bilden är gjord. Går kön inte att läsa skickas ingen bild.
    await synka();
    if (spelarna.revision() !== revision) {
      // Lägena kan vara äldre än glömskan, och ett gammalt kvitto hade gjort nästa till en ny hand. Eller så är tiden för gammal, så
      // att Sprites tar bort spelaren ur bilden. Bordet läses om, en gång per ökning.
      bord.smutsigt = true;
      return true;
    }
    spelarna.sitter(bordet, sittande);
    bord.sittande = sittande;
    sandning.skicka(bordet, innehallet(skede.fas, skede.synligFran, forsta, lagen, ({ owners, me }) => ({
      spelare: spelarna.referens(me.id), namn: spelarna.namn(me.id, owners.indexOf(me.id)),
      historik: spelarna.historik(bordet, me.id, me.lastSettlement),
    })), last);
    return true;
  }

  function lasOmVid(bord: Bord, vid: number): void {
    clearTimeout(bord.timer);
    bord.timer = setTimeout(() => andrat(bord.id), Math.max(1, vid - klocka.nu()));
    bord.timer.unref();
  }

  /** En läsning i taget för hela servern, så att bilderna aldrig tar mer än en av poolens anslutningar från spelet. */
  function kolas(bord: Bord): void {
    if (stangd || bord.laser) return;
    bord.laser = true;
    ko = ko.then(async () => {
      if (stangd) return;
      bord.smutsigt = false;
      bord.vantarTill = null;
      try {
        if (!(await las(bord))) bord.vantarTill = 0;
      } catch (fel) {
        if (stangd) return;
        bord.vantarTill = klocka.nu() + igenMs;
        skriv('lasning', { bordId: bord.id, kod: felkod(fel) });
      }
    }).finally(() => {
      bord.laser = false;
      if (bord.smutsigt) kolas(bord);
    });
  }

  function andrat(bordId: string): void {
    const bord: Bord = borden.get(bordId) ?? {
      id: bordId, smutsigt: false, laser: false, vantarTill: null, timer: undefined, sittande: [], dealern: null, dealernTidigast: 0,
      sagt: false, igenTidigast: 0,
    };
    borden.set(bordId, bord);
    bord.smutsigt = true;
    kolas(bord);
  }

  return Object.freeze({
    heter: ({ kontoId, namn }) => spelarna.heter(kontoId, namn),
    andrat,
    observerat(bordId) {
      const bord = borden.get(bordId);
      if (bord && bord.vantarTill !== null && klocka.nu() >= bord.vantarTill) kolas(bord);
    },
    glom,
    glomd(glomska) {
      const timer = setTimeout(() => {
        nyaBilder.delete(timer);
        // En läsning som pågår kan ha läst bordet för tidigt, också vid ett bord där ingen bild har gått än. Den görs om.
        spelarna.hojRevisionen();
        nyBild(glomska);
      }, NY_BILD_EFTER_MS);
      timer.unref();
      nyaBilder.add(timer);
    },
    synka,
    async stang() {
      stangd = true;
      nyaBilder.forEach(clearTimeout);
      for (const { timer } of borden.values()) clearTimeout(timer);
      await sandning.stang();
      await ko;
    },
  });
}
