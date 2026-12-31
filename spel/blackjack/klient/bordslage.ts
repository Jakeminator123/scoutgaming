// Senaste läget, vald ruta och när bordet ska ritas om. Läget tas emot direkt: inget här väntar på en bild eller en lyssnare.
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Anslutningsstatus, Lagesram } from './anslutning.ts';
import type { Tidtagare } from './avbryt.ts';
import { type Bordsbild, bordsvy, nastaAndring, type Underlag, type Val } from './bordsvy.ts';
import { skapaKlocka } from './klocka.ts';
import type { Avsikt } from './kommandon.ts';
import { behallRundan } from './regler.ts';
import { avsiktFor, konsolen, type Tryck } from './tryck.ts';
import { vantarPaPlats } from './vanta.ts';

/** bild är null tills det första läget har kommit. Den ligger kvar när anslutningen bryts. */
export type Bordsvisning = Readonly<{ bild: Bordsbild | null; anslutning: Anslutningsstatus }>;
/** las och lyssna passar Reacts useSyncExternalStore: las ger samma objekt tills något ändras. */
export type Bordsvaljare = { las(): Bordsvisning; lyssna(gor: () => void): () => void; valjRuta(ruta: number | null): void };

/**
 * En ram så som den som ritar en scen får den. lage är läget med den behållna rundan. presentation är serverns egen, av alla
 * slag: i slaget window ligger idle, dealerns insamling av korten, som bordets egen plan aldrig bär. ny och forsta är ramens
 * egna, se Lagesram. En scen som börjar läsa sent räknar sin första ram som forsta: korten läggs direkt på plats, och ingen
 * rörelse spelas i efterhand.
 */
export type Scenram = Readonly<{ lage: Bordslage; presentation: Presentation | null; ny: boolean; forsta: boolean }>;
/**
 * Bara läsning. las ger samma objekt tills nästa ram, och null före den första och efter att bordet har stängts. Ramen är
 * scenens egen kopia. nu är serverns tid ur bordets klocka. lyssna säger till en gång per ram, efter bordets egna lyssnare.
 * Läs ramen där: nästa ram ersätter den, och ny sägs bara en gång.
 */
export type Scenkalla = { las(): Scenram | null; nu(): number; lyssna(gor: () => void): () => void };

/** En längre väntan delas upp. En webbläsares timer klarar högst 24 dygn, och en paus kan vara längre. */
const LANGSTA_VANTAN_MS = 60_000;

/**
 * Behålls rundan behålls också planen den följde, för avräkningen har en egen presentation utan kort. Annars gäller bara en
 * presentation av slaget plan, och bara medan rundan pågår.
 */
export function taEmot(forra: Underlag | null, { lage: nytt, presentation }: Lagesram): Underlag {
  const lage = behallRundan(forra?.lage ?? null, nytt);
  if (forra && lage !== nytt) return { lage, plan: forra.plan };
  return { lage, plan: lage.phase === 'round' && presentation?.kind === 'plan' ? presentation : null };
}

export function skapaBordslage({ lokalt, tid }: { lokalt: () => number; tid: Tidtagare }):
  Bordsvaljare & {
    nyRam(ram: Lagesram): void; nyStatus(status: Anslutningsstatus): void; stoppa(): void;
    /** Vad trycket betyder just nu: ett kommando, ett val av ruta, eller null när det inte går att trycka på. Ändrar ingenting. */
    tolka(tryck: Tryck): Avsikt | 'val' | null;
    /** Servern har sagt ja till kommandot. Bara insatserna läses: efter Rensa går det att ångra, tills nästa insats. */
    harHant(avsikt: Avsikt): void;
    /** Det senaste läget och serverns tid just nu, för kön. */
    laget(): { lage: Bordslage | null; ansluten: boolean };
    nu(): number;
    readonly scenen: Scenkalla;
    /** Säger till scenens lyssnare. Anropas sist för varje ram, när bordet är klart med den. */
    sagaScenen(): void;
  } {
  const klocka = skapaKlocka(lokalt);
  const lyssnare = new Set<{ gor: () => void }>();
  const scenlyssnare = new Set<{ gor: () => void }>();
  let underlag: Underlag | null = null;
  let senaste: Lagesram | null = null;
  /** Kopian av den senaste ramen. Den görs först när någon läser. */
  let scenram: Scenram | null = null;
  let val: Val = { ruta: null };
  let visning: Bordsvisning = { bild: null, anslutning: { lage: 'ansluter' } };
  let timer: { id: unknown } | null = null;
  let stoppad = false;

  function rensa(): void {
    if (timer) tid.rensa(timer.id);
    timer = null;
  }
  /** nu är tiden som bilden räknades vid. En egen läsning här hade hoppat över det som hann bli synligt emellan. */
  function stallTimern(nu: number): void {
    rensa();
    if (!underlag) return;
    const nasta = nastaAndring(underlag, nu);
    if (nasta === null) return;
    const vantan = Math.max(1, Math.ceil(nasta - nu));
    timer = { id: tid.satt(() => {
      timer = null;
      // En delad väntan, eller en timer som gick för tidigt: inget har ändrats än.
      const nu = klocka.nu();
      if (nu < nasta) stallTimern(nu);
      else ritaOm();
    }, Math.min(vantan, LANGSTA_VANTAN_MS)) };
  }
  /** Den som har sett ett fullt bord får veta när en ruta blir ledig, tills han har en egen. */
  function minnsKon(lage: Bordslage, nu: number): void {
    const koat = lage.me.seats.length === 0 && (val.koat === true || vantarPaPlats(lage, nu));
    if (koat !== (val.koat ?? false)) val = { ...val, koat };
  }
  function ritaOm(anslutning: Anslutningsstatus = visning.anslutning): void {
    if (stoppad) return;
    const nu = klocka.nu();
    if (underlag) minnsKon(underlag.lage, nu);
    visning = { bild: underlag && bordsvy(underlag, nu, val), anslutning };
    // Timern ställs före lyssnarna, så att ingen av dem kan stoppa nästa omritning.
    stallTimern(nu);
    for (const { gor } of lyssnare) {
      try {
        gor();
      } catch {
        // En lyssnare som kastar får inte stoppa de andra, och aldrig läget.
      }
    }
  }

  return {
    las: () => visning,
    lyssna(gor) {
      const plats = { gor };
      lyssnare.add(plats);
      return () => void lyssnare.delete(plats);
    },
    valjRuta(ruta) {
      if (ruta === val.ruta) return;
      val = { ...val, ruta };
      ritaOm();
    },
    nyRam(ram) {
      if (stoppad) return;
      if (ram.forsta) klocka.borjaOm();
      klocka.stall(ram.lage.serverNow, ram.mottaget);
      underlag = taEmot(underlag, ram);
      senaste = ram;
      scenram = null;
      // En ledig ruta som aldrig fick en insats är inte vald längre när insatserna har stängt.
      if (val.ruta !== null && ram.lage.phase !== 'bets' && ram.lage.owners[val.ruta] !== ram.lage.me.id) val = { ...val, ruta: null };
      ritaOm();
    },
    nyStatus: (status) => ritaOm(status),
    tolka(tryck) {
      // Klockan läses om: knappen kan ha hunnit stänga sedan bilden ritades.
      if (stoppad || !underlag || visning.anslutning.lage !== 'ansluten') return null;
      const nu = klocka.nu(), { lage } = underlag;
      const avsikt = avsiktFor(tryck, lage, nu, val);
      return avsikt ?? (tryck.slag === 'ruta' && konsolen(lage, nu, val).rutor.includes(tryck.ruta) ? 'val' : null);
    },
    harHant(avsikt) {
      if (!('windowId' in avsikt)) return;
      val = { ...val, rensat: avsikt.op === 'clear' ? avsikt.windowId : null };
      ritaOm();
    },
    laget: () => ({ lage: underlag?.lage ?? null, ansluten: !stoppad && visning.anslutning.lage === 'ansluten' }),
    nu: klocka.nu,
    scenen: {
      las() {
        if (stoppad || !underlag || !senaste) return null;
        const { presentation, ny, forsta } = senaste;
        // En kopia: det som en scen skriver i sin ram når aldrig bordet.
        scenram ??= structuredClone({ lage: underlag.lage, presentation, ny, forsta });
        return scenram;
      },
      nu: klocka.nu,
      lyssna(gor) {
        const plats = { gor };
        scenlyssnare.add(plats);
        return () => void scenlyssnare.delete(plats);
      },
    },
    sagaScenen() {
      // En egen lista: den som anmäler sig på nytt i sitt svar hörs först vid nästa ram. Har någon stängt bordet hörs ingen mer.
      const anmalda = [...scenlyssnare];
      for (const plats of anmalda) {
        if (!scenlyssnare.has(plats)) continue;
        try {
          plats.gor();
        } catch {
          // En scen som kastar får inte stoppa de andra, och aldrig bordet.
        }
      }
    },
    stoppa() {
      stoppad = true;
      rensa();
      lyssnare.clear();
      scenlyssnare.clear();
    },
  };
}
