// Trycket på filten: texter, ringar och ramar för de tre spelen. Alla tre ligger i samma bild, blackjack i rött, baccarat i grönt och
// trekort i blått, så att ett byte bara är en övertoning. Värdet är hur väl trycket täcker tyget; färgen kommer ur bordet.
// Källa: casino 83a6bc8, studion/entre/scen.mjs (ritaTryck).
import type { Kortlage } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { CanvasTexture } from 'three';
import type { Niva, Tryckplats, Trycksort } from '../typer.ts';
import { BACCARAT, TREKORT } from './platser.ts';

const { filt } = MATT;
/** Filtens rektangel: bilden täcker den precis, med dealerns kant överst. */
export const TRYCKRUTA = { vanster: filt.mitt[0] - filt.bredd / 2, bort: filt.bakkant, bredd: filt.bredd, djup: filt.djup };

/** Kameran ser filten snett, så allt blir ungefär hälften så högt på skärmen. Bokstäverna ritas därför högre än de är. */
const TOJNING = 1.32;
/** Versalernas höjd som del av teckenstorleken i Space Grotesk. */
const VERSAL = 0.7;
const TYPSNITT = '"Space Grotesk Variable", "Arial Narrow", "Roboto Condensed", sans-serif';
/** Textbågarnas mitt ligger bakom dealern, så att de är flackare än bordets kant. */
const BAGMITT = { x: filt.mitt[0], z: -2.02 };
/** Ringen för insatsen ligger innanför MATT.ringar.friRadie, så inget kort täcker linjen. */
const RINGRADIE = 0.0313;
/** Ramen runt ett kort är så här mycket större än kortet. */
const KORTLUFT = 0.0032;

/** Kanalen för varje spel i bilden. `tomt` har ingen. */
export const KANAL: Readonly<Record<Exclude<Trycksort, 'tomt'>, 'x' | 'y' | 'z'>> = { blackjack: 'x', baccarat: 'y', trekort: 'z' };
const BLACK = { x: '#ff0000', y: '#00ff00', z: '#0000ff' } as const;

/** Formen på ett fält som kan lysa: halva bredden, halva djupet och hörnens radie. En ring är ett fält med bara hörn. */
export type Falt = { readonly mitt: readonly [number, number, number]; readonly halvBredd: number; readonly halvDjup: number; readonly horn: number };
const ringfalt = (mitt: Falt['mitt'], radie: number): Falt => ({ mitt, halvBredd: radie, halvDjup: radie, horn: radie });
const ramfalt = ({ mitt, bredd, djup }: { mitt: Falt['mitt']; bredd: number; djup: number }): Falt => ({
  mitt, halvBredd: bredd / 2, halvDjup: djup / 2, horn: 0.024,
});
/** Plats fyra är den mittersta ringen, där spelaren sitter. */
const PLATS_FYRA = MATT.ringar.mitt[3]!;
export const FALT: Readonly<Record<Tryckplats, Falt>> = {
  plats: ringfalt(PLATS_FYRA, RINGRADIE),
  spelare: ramfalt(BACCARAT.falt.spelare),
  lika: ramfalt(BACCARAT.falt.lika),
  bank: ramfalt(BACCARAT.falt.bank),
  ante: ringfalt(TREKORT.falt.ante.mitt, TREKORT.ringradie),
  spela: ringfalt(TREKORT.falt.spela.mitt, TREKORT.ringradie),
};

/** Där markerna ska ligga: alltid mitt i fältet. */
export const markplats = (plats: Tryckplats): Falt['mitt'] => FALT[plats].mitt;
/** Den tunna ringen som visar var markerna ska ligga i baccarats fält. Den är precis större än en marker. */
const MARKRING = MATT.marker.radie + 0.0014;

/** Ritar i meter på filten. `styrka` är hur väl det täcker, 0 till 1. Texten är centrerad, och `hojd` är versalernas höjd. */
function skapaPenna(pensel: CanvasRenderingContext2D, tathet: number) {
  const tillX = (x: number): number => (x - TRYCKRUTA.vanster) * tathet;
  const tillY = (z: number): number => (z - TRYCKRUTA.bort) * tathet;
  const stall = (styrka: number, linje = 0): void => {
    pensel.globalAlpha = styrka;
    pensel.lineWidth = linje * tathet;
  };
  const typ = (hojd: number, vikt: number): void => {
    pensel.font = `${vikt} ${(hojd / TOJNING / VERSAL) * tathet}px ${TYPSNITT}`;
  };
  /** Var varje tecken står längs raden, i bildpunkter från radens mitt. Paren knips ihop som typsnittet vill. */
  const teckna = (text: string, hojd: number, sparr: number, skriv: (tecken: string, x: number) => void): number => {
    const extra = sparr * hojd * tathet;
    const bredd = pensel.measureText(text).width + extra * (text.length - 1);
    for (let i = 0; i < text.length; i++) {
      const tecken = text[i]!;
      const slut = pensel.measureText(text.slice(0, i + 1)).width + extra * i;
      if (tecken !== ' ') skriv(tecken, slut - pensel.measureText(tecken).width / 2 - bredd / 2);
    }
    return bredd;
  };
  return {
    rad(text: string, x: number, z: number, hojd: number, { styrka = 1, sparr = 0.08, vikt = 700 } = {}): void {
      stall(styrka);
      typ(hojd, vikt);
      teckna(text, hojd, sparr, (tecken, dx) => {
        pensel.save();
        pensel.translate(tillX(x) + dx, tillY(z + hojd / 2));
        pensel.scale(1, TOJNING);
        pensel.fillText(tecken, 0, 0);
        pensel.restore();
      });
    },
    /** Ett namn och vad det betalar på samma rad, med paret centrerat på x. */
    par(namn: string, ger: string, x: number, z: number, hojd: number): void {
      const mellanrum = hojd * 0.62 * tathet;
      const bredder = [[namn, 700, 0.12], [ger, 500, 0.06]].map(([text, vikt, sparr]) => {
        typ(hojd, vikt as number);
        return pensel.measureText(text as string).width + (sparr as number) * hojd * tathet * ((text as string).length - 1);
      }) as [number, number];
      const vanster = -(bredder[0] + bredder[1] + mellanrum) / 2;
      this.rad(namn, x + (vanster + bredder[0] / 2) / tathet, z, hojd, { sparr: 0.12 });
      this.rad(ger, x + (vanster + bredder[0] + mellanrum + bredder[1] / 2) / tathet, z, hojd, { styrka: 0.62, sparr: 0.06, vikt: 500 });
    },
    /** En rad längs en båge runt `mitt`. Svarar med halva radens vinkel, så att en linje kan ta vid. */
    bage(text: string, mitt: { x: number; z: number }, radie: number, hojd: number, { styrka = 1, sparr = 0.12, vikt = 700 } = {}): number {
      stall(styrka);
      typ(hojd, vikt);
      const r = radie * tathet;
      const bredd = teckna(text, hojd, sparr, (tecken, dx) => {
        pensel.save();
        pensel.translate(tillX(mitt.x), tillY(mitt.z));
        pensel.rotate(-dx / r);
        pensel.translate(0, r + (hojd / 2) * tathet);
        pensel.scale(1, TOJNING);
        pensel.fillText(tecken, 0, 0);
        pensel.restore();
      });
      return bredd / r / 2;
    },
    /** En bit av en båge, räknad i vinkel från rakt fram mot spelaren. */
    baglinje(mitt: { x: number; z: number }, radie: number, fran: number, till: number, linje: number, styrka: number): void {
      stall(styrka, linje);
      pensel.beginPath();
      pensel.arc(tillX(mitt.x), tillY(mitt.z), radie * tathet, Math.PI / 2 + fran, Math.PI / 2 + till);
      pensel.stroke();
    },
    ring(x: number, z: number, radie: number, linje: number, styrka: number): void {
      stall(styrka, linje);
      pensel.beginPath();
      pensel.arc(tillX(x), tillY(z), radie * tathet, 0, Math.PI * 2);
      pensel.stroke();
    },
    ram(x: number, z: number, bredd: number, djup: number, horn: number, linje: number, styrka: number, vridning = 0): void {
      stall(styrka, linje);
      pensel.save();
      pensel.translate(tillX(x), tillY(z));
      pensel.rotate((-vridning * Math.PI) / 180);
      pensel.beginPath();
      pensel.roundRect((-bredd / 2) * tathet, (-djup / 2) * tathet, bredd * tathet, djup * tathet, horn * tathet);
      pensel.stroke();
      pensel.restore();
    },
  };
}
type Penna = ReturnType<typeof skapaPenna>;

/** Den tunna ramen där ett kort ska ligga. */
function ritaKortram(penna: Penna, { mitt, vridning }: Kortlage, styrka: number): void {
  const { bredd, hojd, horn } = MATT.kort;
  penna.ram(mitt[0], mitt[2], bredd + KORTLUFT * 2, hojd + KORTLUFT * 2, horn + KORTLUFT, 0.0011, styrka, vridning);
}

/**
 * Texten följer reglerna i övningsspelet, som scenen inte får läsa. Ändras utdelningen eller var dealern stannar ändras den här.
 */
function ritaBlackjack(penna: Penna): void {
  penna.bage('BLACKJACK BETALAR 3 TILL 2', BAGMITT, 0.846, 0.03, { sparr: 0.14 });
  const halv = penna.bage('Dealern stannar på 17', BAGMITT, 0.892, 0.0165, { styrka: 0.62, sparr: 0.1, vikt: 500 });
  for (const sida of [-1, 1]) penna.baglinje(BAGMITT, 0.889, sida > 0 ? halv + 0.018 : -0.37, sida > 0 ? 0.37 : -halv - 0.018, 0.0011, 0.42);
  for (const [x, , z] of MATT.ringar.mitt) {
    const fyra = x === PLATS_FYRA[0];
    penna.ring(x, z, RINGRADIE, fyra ? 0.0042 : 0.0022, fyra ? 1 : 0.5);
    if (fyra) penna.ring(x, z, RINGRADIE + 0.0058, 0.0009, 0.55);
  }
  ritaKortram(penna, kortplats('DC1'), 0.42);
  ritaKortram(penna, kortplats('DC2'), 0.42);
}

function ritaBaccarat(penna: Penna): void {
  for (const [namn, kort] of [['SPELARE', BACCARAT.spelare], ['BANK', BACCARAT.bank]] as const) {
    penna.rad(namn, (kort[0].mitt[0] + kort[1].mitt[0]) / 2, -1.343, 0.021, { sparr: 0.2 });
    for (const lage of kort) ritaKortram(penna, lage, 0.42);
  }
  for (const [plats, namn, ger] of [['spelare', 'SPELARE', '1:1'], ['lika', 'LIKA', '8:1'], ['bank', 'BANK', '0,95:1']] as const) {
    const { mitt, halvBredd, halvDjup, horn } = FALT[plats];
    penna.ram(mitt[0], mitt[2], halvBredd * 2, halvDjup * 2, horn, 0.0026, 0.95);
    penna.ring(mitt[0], mitt[2], MARKRING, 0.0011, 0.42);
    // En stapel växer bort från kameran i bild och skymmer det som står bakom den, så texten står framför.
    penna.par(namn, ger, mitt[0], mitt[2] + 0.033, 0.0152);
  }
  const mitt = { x: filt.mitt[0], z: filt.mitt[2] };
  penna.bage('ÖVNINGSBORD', mitt, filt.radie - 0.047, 0.0095, { styrka: 0.55, sparr: 0.75, vikt: 500 });
}

function ritaTrekort(penna: Penna): void {
  penna.bage('TREKORTSPOKER', BAGMITT, 0.797, 0.03, { sparr: 0.2 });
  const halv = penna.bage('Dealern spelar med dam eller högre', BAGMITT, 0.841, 0.0155, { styrka: 0.62, sparr: 0.08, vikt: 500 });
  for (const sida of [-1, 1]) penna.baglinje(BAGMITT, 0.838, sida > 0 ? halv + 0.018 : -0.37, sida > 0 ? 0.37 : -halv - 0.018, 0.0011, 0.42);
  for (const lage of [...TREKORT.dealer, ...TREKORT.spelare]) ritaKortram(penna, lage, 0.42);
  for (const [plats, namn] of [['ante', 'ANTE'], ['spela', 'SPELA']] as const) {
    const [x, , z] = FALT[plats].mitt;
    penna.ring(x, z, TREKORT.ringradie, 0.0034, 1);
    penna.ring(x, z, TREKORT.ringradie - 0.0058, 0.0009, 0.5);
    penna.rad(namn, x, z + TREKORT.ringradie + 0.0155, 0.0125, { sparr: 0.14 });
  }
}

export function ritaTryck(niva: Niva): CanvasTexture {
  const duk = document.createElement('canvas');
  duk.width = niva === 'latt' ? 2048 : 3072;
  const tathet = duk.width / TRYCKRUTA.bredd;
  duk.height = Math.round(TRYCKRUTA.djup * tathet);
  const pensel = duk.getContext('2d', { alpha: false });
  if (!pensel) throw new Error('Webbläsaren kan inte rita trycket på bordet.');
  pensel.fillStyle = '#000';
  pensel.fillRect(0, 0, duk.width, duk.height);
  // Varje spel läggs till i sin egen kanal, utan att röra de andra.
  pensel.globalCompositeOperation = 'lighter';
  pensel.textAlign = 'center';
  pensel.textBaseline = 'alphabetic';
  const penna = skapaPenna(pensel, tathet);
  for (const [sort, rita] of [['blackjack', ritaBlackjack], ['baccarat', ritaBaccarat], ['trekort', ritaTrekort]] as const) {
    pensel.fillStyle = pensel.strokeStyle = BLACK[KANAL[sort]];
    rita(penna);
  }
  const bild = new CanvasTexture(duk);
  bild.anisotropy = 16;
  return bild;
}
