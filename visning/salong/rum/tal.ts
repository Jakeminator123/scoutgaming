// Räkningen som alla delar i salongen använder. Källa: casino 83a6bc8, studion/entre/tal.mjs.

/** Salongens enda ljusfärg. Samma som --color-accent i visning/utseende/stil.css. */
export const LIME = 0xd6ff3a;

export const klamp = (x: number, lagst = 0, hogst = 1): number => Math.min(hogst, Math.max(lagst, x));
export const mellan = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 till 1 med mjuk början och mjukt slut. */
export const mjuk = (t: number): number => {
  const x = klamp(t);
  return x * x * (3 - 2 * x);
};
/** Andelen av vägen från a till b, aldrig utanför 0 till 1. */
export const andel = (x: number, a: number, b: number): number => klamp((x - a) / (b - a));
/** Snabb början och ett långt, lugnt slut. Kurvan för allt som landar. */
export const ut = (t: number): number => 1 - (1 - klamp(t)) ** 3;
/** Närmar sig målet lika fort oavsett hur tätt bilderna kommer. `trogt` är hur många gånger per sekund avståndet krymper med e. */
export const folj = (nu: number, mal: number, trogt: number, dt: number): number => mellan(nu, mal, 1 - Math.exp(-dt * trogt));
