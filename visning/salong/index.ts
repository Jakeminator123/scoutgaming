// Salongen: ett enda 3D-rum bakom sidorna, med ett spelbord, en dealer och ett roulettehjul. Sidan säger var kameran ska stå och vad som
// ska ligga på bordet. Rummet känner inga spelregler, inga saldon och ingen React.
import type { Bord, Punkt } from '@scout/innehall-bord/format';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { type Ray, Raycaster, Vector2, Vector3 } from 'three';
import { skapaBord, skapaKort, skapaMarker } from './bord/index.ts';
import { skapaDealer, STILAR } from './dealer/index.ts';
import { type Film, skapaFilm } from './film/film.ts';
import { type Giv, skapaGiv } from './giv/giv.ts';
import { skapaHjul } from './hjul/index.ts';
import { type Rigg, skapaRigg } from './kamera/rigg.ts';
import { type Ljus, skapaGrund } from './rum/grund.ts';
import { folj } from './rum/tal.ts';
import type { Bordsdel, Dealer, Dealerstil, Hjuldel, Kortdel, Markdel, Niva, Trycksort } from './typer.ts';

export type { Fonster, Sikte } from './kamera/rigg.ts';
export { Avbruten, tyst } from './giv/giv.ts';
export { BRICKAN, INSATSPLATSER, MIN_HOG, SPELPLATSER } from './giv/platser.ts';
export { SMALA, VYER } from './kamera/vyer.ts';
export { skapaTakt } from './rum/takt.ts';
export { BORDEN, STILAR };
export type { Film, Giv };

/** Vad som står på bordet och vem som står bakom det. */
export type Dukning = { readonly tryck: Trycksort; readonly bord: Bord; readonly dealer: Dealerstil };

export type Salong = {
  readonly bord: Bordsdel;
  readonly kort: Kortdel;
  readonly marker: Markdel;
  readonly hjul: Hjuldel;
  readonly dealer: Dealer;
  readonly giv: Giv;
  readonly rigg: Rigg;
  readonly ljus: Ljus;
  /** Filmen på startsidan, med den som står vid bordet. Görs när någon ber om den. null medan en annan dealer är på väg in. */
  film(): Film | null;
  /** Dukar om. Syns bordet sveper en limelinje över det, och en ny dealer går genom ett hologram. `direkt` byter genast. */
  duka(ny: Dukning, direkt?: boolean): void;
  /** Bygger en dealer som snart ska fram, så att hologrammet vid bytet bara drar förbi. */
  forbered(dealer: Dealerstil): Promise<void>;
  /** Hur mycket hologram dealern ska vara, 0 till 1. Går dit mjukt. */
  holo: number;
  /** Något är på väg: ett kort, en marker, kameran, hjulet eller en ny dealer. Den som bara ritar när något ändras får inte somna då. */
  readonly vaken: boolean;
  /** Ytan i CSS-punkter, och bildpunkter per punkt. */
  storlek(bredd: number, hojd: number, tathet: number): void;
  /** Allt rör sig så här många sekunder framåt. */
  tick(dt: number): void;
  rita(): void;
  /** Var en punkt i rummet syns på skärmen, i CSS-punkter. null bakom kameran. */
  plats(punkt: Punkt): { readonly x: number; readonly y: number } | null;
  /** Strålen genom en punkt på skärmen, för att träffa hjulet och duken. Skrivs över vid nästa fråga. */
  strale(x: number, y: number): Ray;
  stang(): void;
};

/** Trycket, korten och markerna ritas med sidans typsnitt. Är det inte framme i tid duger reserven. */
const typsnittet = (): Promise<unknown> =>
  Promise.race([document.fonts.load('700 40px "Space Grotesk Variable"').catch(() => null), new Promise((klar) => void setTimeout(klar, 1500))]);

/** Låter sidan hinna med annat mellan två tunga delar. */
const andas = (): Promise<void> => new Promise((klar) => void setTimeout(klar));

/** Bygger rummet. Kastar om webbläsaren saknar 3D, och avbryts med `signal`. */
export async function skapaSalong(duk: HTMLCanvasElement, val: { niva: Niva; dukning?: Partial<Dukning>; signal?: AbortSignal }): Promise<Salong> {
  const { niva, signal } = val;
  const grund = skapaGrund(duk, niva);
  const { scen, kamera, ritare, ljus } = grund;
  let stangd = false;
  const stangGrund = (): void => {
    if (stangd) return;
    stangd = true;
    grund.slapp();
  };
  try {
    let dukat: Dukning = { tryck: 'blackjack', bord: BORDEN[0], dealer: STILAR[0], ...val.dukning };
    await typsnittet();
    signal?.throwIfAborted();
    const bord = skapaBord({ niva });
    void bord.farga(dukat.bord);
    bord.tryck(dukat.tryck, true);
    await andas();
    const kort = skapaKort({ niva });
    const marker = skapaMarker({ niva });
    await andas();
    const hjul = skapaHjul({ niva });
    await andas();
    // Går det att vänta på grafikkortet gör vi det innan en ny dealer visas. Annars fryser bilden mitt i hologrammet.
    const varm = async (ny: Dealer): Promise<void> => {
      if (ritare.extensions.has('KHR_parallel_shader_compile')) await ritare.compileAsync(ny.grupp, kamera, scen);
    };
    const dealer = await skapaDealer({ niva, stil: dukat.dealer, varm, ...(signal && { signal }) });
    signal?.throwIfAborted();
    scen.add(bord.grupp, kort.grupp, marker.grupp, hjul.grupp, dealer.grupp);

    const giv = skapaGiv({ dealer, kort, marker });
    const rigg = skapaRigg(kamera);
    const sikte = new Raycaster();
    const pekaren = new Vector2();
    const v = new Vector3();
    let bredd = 1;
    let hojd = 1;
    let film: { readonly del: Film; readonly dealer: string } | null = null;
    /** Dealern som väntar bakom hologrammet, tills det täcker den förra. */
    let nyStil: Dealerstil | null = null;
    let byter = false;
    let tid = 0;

    /** Hologrammet står kvar tills den nya står där. Går den inte att hämta är det den förra som blir kvar. */
    const bytDealer = (): void => {
      if (byter || !nyStil) return;
      byter = true;
      const ny = nyStil;
      const klar = (): void => {
        byter = false;
        if (nyStil === ny) nyStil = null;
      };
      Promise.resolve(dealer.stil(ny)).then(klar, klar);
    };

    /** Så mycket hologram dealern är på väg mot. En ny dealer väntar bakom ett helt hologram. */
    const holomal = (): number => (nyStil ? 1 : salong.holo);

    const salong: Salong = {
      bord, kort, marker, hjul, dealer, giv, rigg, ljus,
      holo: 0,
      get vaken() {
        return giv.upptagen || rigg.gar() || nyStil !== null || dealer.sken.holo !== holomal() || [bord, kort, marker, hjul].some((del) => del.vaken);
      },
      film() {
        if (nyStil) return null;
        const { id } = dukat.dealer;
        if (film?.dealer !== id) {
          film?.del.slapp();
          film = { del: skapaFilm({ grund, dealer, bord }), dealer: id };
        }
        return film.del;
      },
      duka(ny, direkt = false) {
        if (ny.bord.id !== dukat.bord.id) void bord.farga(ny.bord, direkt ? 0 : 1.1);
        if (ny.tryck !== dukat.tryck) bord.tryck(ny.tryck, direkt);
        if (ny.dealer.id !== (nyStil ?? dukat.dealer).id) {
          nyStil = ny.dealer;
          if (direkt) bytDealer();
        }
        dukat = ny;
      },
      forbered: (kommande) => dealer.forbered(kommande),
      storlek(w, h, tathet) {
        bredd = w;
        hojd = h;
        rigg.storlek(w, h);
        grund.storlek(w, h, tathet);
      },
      tick(dt) {
        tid += dt;
        const { sken } = dealer;
        sken.tid = tid;
        const mal = holomal();
        sken.holo = Math.abs(sken.holo - mal) < 0.004 ? mal : folj(sken.holo, mal, nyStil ? 9 : 4, dt);
        if (nyStil && sken.holo > 0.97) bytDealer();
        giv.tick(dt);
        dealer.tick(dt);
        bord.tick(dt);
        kort.tick(dt);
        marker.tick(dt);
        hjul.tick(dt);
        rigg.tick(dt);
      },
      rita() {
        bord.kantglod(ljus.kantglod);
        grund.rita();
      },
      plats([x, y, z]) {
        v.set(x, y, z).applyMatrix4(kamera.matrixWorldInverse);
        if (v.z > -kamera.near) return null;
        v.applyMatrix4(kamera.projectionMatrix);
        return { x: ((v.x + 1) / 2) * bredd, y: ((1 - v.y) / 2) * hojd };
      },
      strale(x, y) {
        sikte.setFromCamera(pekaren.set((x / bredd) * 2 - 1, 1 - (y / hojd) * 2), kamera);
        return sikte.ray;
      },
      stang() {
        giv.avbryt();
        film?.del.slapp();
        for (const del of [bord, kort, marker, hjul, dealer]) del.slapp();
        stangGrund();
      },
    };
    await andas();
    // Programmen översätts innan första bilden, så att sidan inte fryser när rummet tonar in eller när hjulet kommer. Hjulets egen
    // lampa ändrar alla material, så det blir två omgångar.
    for (const medHjulet of [true, false]) {
      hjul.synlig(medHjulet);
      // Utan tillägget går det inte att vänta på materialen, och three skriver en varning i konsolen om man försöker.
      if (ritare.extensions.has('KHR_parallel_shader_compile')) await ritare.compileAsync(scen, kamera);
      else ritare.compile(scen, kamera);
      signal?.throwIfAborted();
    }
    return salong;
  } catch (fel) {
    stangGrund();
    throw fel;
  }
}
