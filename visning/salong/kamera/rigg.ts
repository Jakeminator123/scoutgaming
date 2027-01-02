// Kameran: passar in ett motiv i sidans fönster, flyger mjukt mellan två vyer och följer pekaren lite, så att rummet får djup.
// Källa: casino 83a6bc8, studion/entre/scen.mjs (kamera) och film.mjs (utsnitt).
import { type PerspectiveCamera, Vector3 } from 'three';
import { folj, klamp, mellan } from '../rum/tal.ts';
import type { Vy } from './vyer.ts';

/** Den del av skärmen där motivet ska synas, i CSS-punkter från skärmens övre vänstra hörn. */
export type Fonster = { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };

/** En vy och fönstret den ska synas i. Utan fönster fyller den skärmen. */
export type Sikte = { readonly vy: Vy; readonly fonster: Fonster | null };

export type Rigg = {
  storlek(bredd: number, hojd: number): void;
  /** Dit kameran ska. Med `b` och `t` siktar den på en punkt mellan a och b, t från 0 till 1. */
  sikta(a: Sikte, b?: Sikte, t?: number): void;
  /** Pekarens läge, -1 till 1 åt varje håll. */
  pekare(x: number, y: number): void;
  /** Hur mycket kameran rör sig av sig själv och efter pekaren, 0 till 1. 0 för den som har bett om mindre rörelse. */
  liv: number;
  /** Hur fort kameran kommer ifatt. Högre är snabbare. */
  trogt: number;
  /** Nästa bild tas direkt på målet, utan flygning. */
  hoppa(): void;
  /** Om kameran fortfarande är på väg. */
  gar(): boolean;
  tick(dt: number): void;
};

/** `tan` är halva synfältets tangens. Den, och inte vinkeln, är rak mellan två bilder i olika storlek. */
type Lage = { readonly fran: Vector3; readonly mot: Vector3; tan: number; dx: number; dy: number };
const nyttLage = (): Lage => ({ fran: new Vector3(), mot: new Vector3(), tan: 0.36, dx: 0, dy: 0 });

/** Pekarens räckvidd i meter vid 1,6 meters avstånd. */
const SIDLED = 0.075;
const HOJDLED = 0.04;
const AVSTAND = 1.6;

export function skapaRigg(kamera: PerspectiveCamera): Rigg {
  let bredd = 1;
  let hojd = 1;
  let direkt = true;
  let klocka = 0;
  const nu = nyttLage();
  const mal = nyttLage();
  const halva = nyttLage();
  const pek = { x: 0, y: 0, malX: 0, malY: 0 };
  const fram = new Vector3();
  const sida = new Vector3();
  const upp = new Vector3();
  const UPP = new Vector3(0, 1, 0);

  function las({ vy, fonster }: Sikte, ut: Lage): void {
    ut.fran.fromArray(vy.fran);
    ut.mot.fromArray(vy.mot);
    const avstand = ut.fran.distanceTo(ut.mot);
    if (!fonster) {
      // Minst motivets bredd ska alltid rymmas, också på en smal skärm.
      ut.tan = Math.max(Math.tan((vy.synfalt * Math.PI) / 360), ((vy.bredd / 2 / avstand) * hojd) / bredd);
      ut.dx = ut.dy = 0;
      return;
    }
    const perMeter = Math.max(1, Math.min(fonster.bredd / vy.bredd, fonster.hojd / (vy.upp + vy.ned)));
    ut.tan = hojd / (2 * avstand * perMeter);
    const x = fonster.x + fonster.bredd / 2;
    const y = fonster.y + fonster.hojd / 2 + ((vy.upp - vy.ned) / 2) * perMeter;
    ut.dx = x / bredd - 0.5;
    ut.dy = y / hojd - 0.5;
  }

  const rigg: Rigg = {
    liv: 1,
    trogt: 2.6,
    storlek(w, h) {
      // En ny storlek är ingen rörelse: bilden ska stå rätt genast.
      if (w !== bredd || h !== hojd) direkt = true;
      bredd = w;
      hojd = h;
    },
    sikta(a, b, t = 0) {
      las(a, mal);
      if (!b || t <= 0) return;
      las(b, halva);
      const langt = mal.fran.distanceTo(halva.fran);
      mal.fran.lerp(halva.fran, t);
      mal.mot.lerp(halva.mot, t);
      // En lång flygning går i en båge över borden i stället för rakt igenom dem.
      mal.fran.y += Math.sin(t * Math.PI) * Math.min(0.3, langt * 0.11);
      for (const n of ['tan', 'dx', 'dy'] as const) mal[n] = mellan(mal[n], halva[n], t);
    },
    pekare(x, y) {
      pek.malX = klamp(x, -1, 1);
      pek.malY = klamp(y, -1, 1);
    },
    hoppa() {
      direkt = true;
    },
    gar: () => nu.fran.distanceToSquared(mal.fran) > 1e-7 || Math.abs(nu.dx - mal.dx) + Math.abs(nu.dy - mal.dy) > 1e-4 || Math.abs(nu.tan - mal.tan) > 1e-4,
    tick(dt) {
      klocka += dt;
      const k = direkt ? 1 : 1 - Math.exp(-dt * rigg.trogt);
      direkt = false;
      nu.fran.lerp(mal.fran, k);
      nu.mot.lerp(mal.mot, k);
      for (const n of ['tan', 'dx', 'dy'] as const) nu[n] = mellan(nu[n], mal[n], k);
      pek.x = folj(pek.x, pek.malX * rigg.liv, 2.2, dt);
      pek.y = folj(pek.y, pek.malY * rigg.liv, 2.2, dt);

      fram.subVectors(nu.mot, nu.fran);
      const skala = fram.length() / AVSTAND;
      sida.crossVectors(fram, UPP).normalize();
      upp.crossVectors(sida, fram).normalize();
      // Andningen: knappt synlig, men utan den ser en stilla bild död ut.
      const andas = rigg.liv * 0.006;
      kamera.position
        .copy(nu.fran)
        .addScaledVector(sida, (pek.x * SIDLED + Math.sin(klocka * 0.43) * andas) * skala)
        .addScaledVector(upp, (-pek.y * HOJDLED + Math.sin(klocka * 0.31 + 1) * andas) * skala);
      kamera.lookAt(nu.mot);
      kamera.fov = (Math.atan(nu.tan) * 360) / Math.PI;
      kamera.aspect = bredd / hojd;
      kamera.setViewOffset(bredd, hojd, -nu.dx * bredd, -nu.dy * hojd, bredd, hojd);
    },
  };
  return rigg;
}
