// Trycket på filten: bågtexten och en ring per plats. Bilden är vit på svart och styr hur genomskinligt trycket är, så ett nytt bord
// byter bara färg på materialet. Förlaga: casino 27cce132d, studion/entre/scen.mjs (ritaTryck).
import { MATT } from '@scout/innehall-bord/matt';
import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { type Pensel, type Scendel, type Typsnitt, webb } from './typer.ts';

/**
 * Texten följer reglerna i spel/blackjack/karna/runda.ts, som scenen inte får läsa. Ändras utdelningen eller var dealern
 * stannar ska texten ändras här. `styrka` är hur väl raden täcker filten.
 */
const RADER = [
  { text: 'BLACKJACK BETALAR 3 TILL 2', radie: 0.846, hojd: 0.0356, styrka: 0.92 },
  { text: 'Dealern stannar på 17', radie: 0.89, hojd: 0.024, styrka: 0.7 },
] as const;
/** Bågarnas mitt ligger bakom dealern. */
const BAGMITT = { x: MATT.filt.mitt[0], z: -2.02 };
/** Ringens radie ligger innanför MATT.ringar.friRadie, så inget kort täcker linjen. */
const RING = { radie: 0.0313, linje: 0.0036, styrka: 0.6 };
/** Så högt över filten ligger trycket. Lägre än ett korts tjocklek, så att ett kort alltid täcker det. */
const OVER = 0.0001;

/**
 * Tryckets typsnitt. Sidans stilfil lämnar ut det under samma namn, i visning/utseende/stil.css: ändra båda. Scenen får inte läsa
 * utseendet, så namnet står på två ställen.
 */
export const TRYCKTYPSNITT = 'Big Shoulders Variable';
const VIKT = 700;
/** På en sida utan stilfilen, och när typsnittet inte kommer, ritas trycket med det smala som datorn har. */
const RESERV = '"Arial Narrow", "Roboto Condensed", sans-serif';
/** Så länge väntar bordet som mest på typsnittet, i ms. Det är en fil på omkring 35 kB, som hämtas medan bordets 3D-fil läses. */
export const LANGSTA_VANTAN = 3000;

/** Node har ingen sida, och provens påhittade sida har inga typsnitt. */
const sidansTypsnitt = (): Typsnitt | undefined => ('document' in webb ? webb.document.fonts : undefined);

/**
 * Klart när tryckets typsnitt går att rita med. Trycket ritas en gång och byter aldrig typsnitt i bilden, så bordet väntar här.
 * Nekas aldrig: saknas typsnittet på sidan, går det inte att läsa eller dröjer det längre än `LANGSTA_VANTAN` ritas trycket med
 * reserven, och den står kvar under besöket. Avbryts `avbryt` är väntan slut genast, och den som väntar läser signalen själv.
 * Klockan går aldrig kvar.
 */
export async function vantaPaTypsnitt(typsnitten: Typsnitt | undefined = sidansTypsnitt(), avbryt?: AbortSignal): Promise<void> {
  if (!typsnitten || avbryt?.aborted) return;
  let sluta = (): void => {};
  const slut = new Promise<void>((klart) => void (sluta = () => klart()));
  const klocka = setTimeout(sluta, LANGSTA_VANTAN);
  avbryt?.addEventListener('abort', sluta);
  try {
    await Promise.race([typsnitten.load(`${VIKT} 16px "${TRYCKTYPSNITT}"`, RADER.map(({ text }) => text).join('')), slut]);
  } catch {
    // Typsnittet gick inte att läsa. Då ritar webbläsaren med reserven.
  } finally {
    clearTimeout(klocka);
    avbryt?.removeEventListener('abort', sluta);
  }
}

const BILDBREDD = 2048;
/** Bildpunkter per meter. Bilden täcker filtens bredd och djup, med dealerns kant överst. */
const TATHET = BILDBREDD / MATT.filt.bredd;
const VANSTER = MATT.filt.mitt[0] - MATT.filt.bredd / 2;
const tillX = (x: number): number => (x - VANSTER) * TATHET;
const tillY = (z: number): number => (z - MATT.filt.bakkant) * TATHET;

/** En rad längs en båge, bokstav för bokstav. Vinklarna räknas från x mot spelarna, så raden börjar vid den största. */
function skrivBage(pensel: Pensel, { text, radie, hojd, styrka }: (typeof RADER)[number]): void {
  const storlek = hojd * TATHET;
  const r = radie * TATHET;
  pensel.globalAlpha = styrka;
  pensel.font = `${VIKT} ${storlek}px "${TRYCKTYPSNITT}", ${RESERV}`;
  const tecken = Array.from(text, (bokstav) => ({ bokstav, vinkel: (pensel.measureText(bokstav).width + storlek * 0.1) / r }));
  let vinkel = Math.PI / 2 + tecken.reduce((summa, t) => summa + t.vinkel, 0) / 2;
  for (const { bokstav, vinkel: bredd } of tecken) {
    vinkel -= bredd / 2;
    pensel.save();
    pensel.translate(tillX(BAGMITT.x) + Math.cos(vinkel) * r, tillY(BAGMITT.z) + Math.sin(vinkel) * r);
    pensel.rotate(vinkel - Math.PI / 2);
    pensel.fillText(bokstav, 0, 0);
    pensel.restore();
    vinkel -= bredd / 2;
  }
}

function ritaBild(): CanvasTexture {
  const duk = webb.document.createElement('canvas');
  duk.width = BILDBREDD;
  duk.height = Math.round(MATT.filt.djup * TATHET);
  const pensel = duk.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte rita trycket på bordet.');
  pensel.fillStyle = '#000000';
  pensel.fillRect(0, 0, duk.width, duk.height);
  pensel.fillStyle = '#ffffff';
  pensel.strokeStyle = '#ffffff';
  pensel.textAlign = 'center';
  pensel.textBaseline = 'middle';
  for (const rad of RADER) skrivBage(pensel, rad);
  pensel.globalAlpha = RING.styrka;
  pensel.lineWidth = RING.linje * TATHET;
  for (const [x, , z] of MATT.ringar.mitt) {
    pensel.beginPath();
    pensel.arc(tillX(x), tillY(z), RING.radie * TATHET, 0, Math.PI * 2);
    pensel.stroke();
  }
  const bild = new CanvasTexture(duk as never);
  bild.anisotropy = 8;
  return bild;
}

export function skapaTryck(farg: string): Scendel & { readonly nat: Mesh; farga(farg: string): void } {
  const { filt } = MATT;
  const alphaMap = ritaBild();
  const material = new MeshStandardMaterial({
    color: farg, alphaMap, transparent: true, depthWrite: false, roughness: 0.95, envMapIntensity: 0.2,
    // I en liten bild avrundas hörnen så grovt att filten hamnar över trycket. En tjugondels bildpunkt räcker, och korten täcker det ändå.
    polygonOffset: true, polygonOffsetFactor: -0.05, polygonOffsetUnits: -1,
  });
  const nat = new Mesh(new PlaneGeometry(filt.bredd, filt.djup), material);
  nat.name = 'tryck';
  nat.rotation.x = -Math.PI / 2;
  nat.position.set(filt.mitt[0], OVER, (filt.bakkant + filt.framkant) / 2);
  nat.receiveShadow = true;
  return {
    nat,
    farga: (ny) => void material.color.set(ny),
    slapp() {
      nat.removeFromParent();
      nat.geometry.dispose();
      material.dispose();
      alphaMap.dispose();
    },
  };
}
