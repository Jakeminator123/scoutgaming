// Öppnar bordet: kopplar ihop anslutningen, bordsläget, trycken och kön, och säger till när läget dröjer.
import { FELKODER } from '@scout/spel-blackjack/kontrakt/kommandon';
import { type Anslutningsval, skapaAnslutning } from './anslutning.ts';
import { type Bordsvaljare, type Bordsvisning, type Scenkalla, skapaBordslage } from './bordslage.ts';
import { skapaKommandoklient } from './kommandon.ts';
import { type Kommandolage, skapaSpelaren } from './spela.ts';
import type { Tryck } from './tryck.ts';
import { skapaVantan } from './vanta.ts';

/** sen: 30 s utan läge, från att bordet öppnades eller från avbrottet. Visa Ladda om. Försöken fortsätter, och ett sent läge tar bort sen. */
export type Oppning = Bordsvisning & { readonly sen: boolean; readonly kommando: Kommandolage };
/** las ger samma objekt tills läget, sen eller kommando ändras, så att useSyncExternalStore ritar om också när bara en av dem ändras. */
export type Bordet = Omit<Bordsvaljare, 'las' | 'valjRuta'> & {
  las(): Oppning;
  readonly sen: boolean;
  /** Läget och serverns presentation, åt den som ritar en scen. Bara läsning: inget här når tillbaka till bordet. */
  readonly scenen: Scenkalla;
  /** Ett tryck som inte går just nu gör ingenting. Då är bordet inte anslutet, ett annat tryck på väg, eller knappen stängd. */
  tryck(t: Tryck): void;
  /** Skickar det osäkra trycket igen, med samma nummer och samma byte. Går också utan anslutning. */
  forsokIgen(): void;
  ateranslut(): void;
  stang(): void;
};
/** hamta och nyttId är webbläsarens fetch och crypto.randomUUID. */
export type Oppningsval = Anslutningsval & Pick<Parameters<typeof skapaKommandoklient>[0], 'hamta' | 'nyttId'> & { tidsgransMs?: number };

/** Ansluter direkt. Lyssnarna hör också när sen eller kommando ändras. stang går att anropa flera gånger. */
export function oppnaBordet({ tidsgransMs = 30_000, hamta, nyttId, ...val }: Oppningsval): Bordet {
  const { lokalt, tid, bordId } = val;
  const bordslage = skapaBordslage({ lokalt, tid });
  const lyssnare = new Set<{ gor: () => void }>();
  let sen = false;
  let kalla: Bordsvisning | undefined;
  let bild: Oppning | undefined;

  /** Byter objekt bara när bordsläget, sen eller kommando har ändrats. */
  function las(): Oppning {
    const visning = bordslage.las(), { kommando } = spelaren;
    if (!bild || kalla !== visning || bild.sen !== sen || bild.kommando !== kommando) {
      kalla = visning;
      bild = { ...visning, sen, kommando };
    }
    return bild;
  }

  function saga(): void {
    for (const { gor } of lyssnare) {
      try {
        gor();
      } catch {
        // En lyssnare som kastar får inte stoppa de andra.
      }
    }
  }
  const nyKlient = () => skapaKommandoklient({ bordId, hamta, nyttId, tid, felkoder: FELKODER });
  const spelaren = skapaSpelaren({ klient: nyKlient(), vidAndring: saga, vidJa: bordslage.harHant });
  // Kön har en egen klient, så den låser aldrig en knapp. Bordsläget säger till vid varje läge, varje status och när pausen är slut.
  const kon = skapaVantan({ nyKlient, bord: bordslage.laget, nu: bordslage.nu, tid });
  bordslage.lyssna(kon.uppdatera);
  function sattSen(ny: boolean): void {
    if (sen === ny) return;
    sen = ny;
    saga();
  }
  /** Finns medan bordet väntar på ett läge, också när tiden har gått ut. Ett anslutet bord som är tyst har ingen. */
  let vakt: { timer: unknown } | null = null;
  /** Ett avbrott till flyttar inte fram tiden: den räknas från att bordet slutade vara färskt. */
  function vakta(): void {
    vakt ??= { timer: tid.satt(() => sattSen(true), tidsgransMs) };
  }
  function slappVakten(): void {
    if (vakt) tid.rensa(vakt.timer);
    vakt = null;
  }
  function sluta(): void {
    slappVakten();
    sattSen(false);
  }
  vakta();
  const anslutning = skapaAnslutning({
    ...val,
    vidRam(ram) {
      // Läget först. Knapparna öppnas aldrig över ett läge som är äldre än svaret.
      bordslage.nyRam(ram);
      spelaren.nyttLage(ram.lage);
      sluta();
      // Scenen sist, när bordet är klart med ramen.
      bordslage.sagaScenen();
    },
    vidStatus(status) {
      // Före lyssnarna, för en av dem kan stänga bordet.
      if (status.lage === 'ansluter_igen') vakta();
      bordslage.nyStatus(status);
      // Ett nej har en egen text. Att ladda om hjälper inte.
      if (status.lage !== 'slut') return;
      spelaren.stoppa();
      kon.stoppa();
      sluta();
    },
  });
  anslutning.starta();

  return {
    get sen() { return sen; },
    las,
    scenen: bordslage.scenen,
    tryck(t) {
      if (spelaren.kommando.lage !== 'ledig') return;
      const vad = bordslage.tolka(t);
      if (vad === null) return;
      if (vad !== 'val') return void spelaren.skicka(t, vad);
      spelaren.glomNejet();
      if (t.slag === 'ruta') bordslage.valjRuta(t.ruta);
    },
    forsokIgen: spelaren.forsokIgen,
    lyssna(gor) {
      const plats = { gor };
      lyssnare.add(plats);
      const slapp = bordslage.lyssna(gor);
      return () => {
        lyssnare.delete(plats);
        slapp();
      };
    },
    ateranslut() { anslutning.ateranslut(); },
    stang() {
      lyssnare.clear();
      anslutning.stoppa();
      spelaren.stoppa();
      kon.stoppa();
      bordslage.stoppa();
      slappVakten();
    },
  };
}
