// Öppnar bordet: kopplar ihop anslutningen med bordsläget och säger till när det första läget dröjer.
import { type Anslutningsval, skapaAnslutning } from './anslutning.ts';
import { type Bordsvaljare, type Bordsvisning, skapaBordslage } from './bordslage.ts';

/** sen: 30 s utan ett enda läge, visa Ladda om. Försöken fortsätter, och ett sent läge öppnar bordet och tar bort sen. */
export type Oppning = Bordsvisning & { readonly sen: boolean };
/** las ger samma objekt tills läget eller sen ändras, så att useSyncExternalStore ritar om också när bara sen ändras. */
export type Bordet = Omit<Bordsvaljare, 'las'> & { las(): Oppning; readonly sen: boolean; ateranslut(): void; stang(): void };

/** Ansluter direkt. Lyssnarna hör också när sen ändras. stang går att anropa flera gånger. */
export function oppnaBordet({ tidsgransMs = 30_000, ...val }: Anslutningsval & { tidsgransMs?: number }): Bordet {
  const { lokalt, tid } = val;
  const bordslage = skapaBordslage({ lokalt, tid });
  const lyssnare = new Set<{ gor: () => void }>();
  let sen = false;
  let kalla: Bordsvisning | undefined;
  let bild: Oppning | undefined;

  /** Byter objekt bara när bordsläget eller sen har ändrats. */
  function las(): Oppning {
    const visning = bordslage.las();
    if (!bild || kalla !== visning || bild.sen !== sen) {
      kalla = visning;
      bild = { ...visning, sen };
    }
    return bild;
  }

  function sattSen(ny: boolean): void {
    if (sen === ny) return;
    sen = ny;
    for (const { gor } of lyssnare) {
      try {
        gor();
      } catch {
        // En lyssnare som kastar får inte stoppa de andra.
      }
    }
  }
  const vakt = tid.satt(() => sattSen(true), tidsgransMs);
  function sluta(): void {
    tid.rensa(vakt);
    sattSen(false);
  }
  const anslutning = skapaAnslutning({
    ...val,
    vidRam(ram) {
      bordslage.nyRam(ram);
      sluta();
    },
    vidStatus(status) {
      bordslage.nyStatus(status);
      // Ett nej har en egen text. Att ladda om hjälper inte.
      if (status.lage === 'slut') sluta();
    },
  });
  anslutning.starta();

  return {
    get sen() { return sen; },
    las,
    valjRuta: bordslage.valjRuta,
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
      bordslage.stoppa();
      tid.rensa(vakt);
    },
  };
}
