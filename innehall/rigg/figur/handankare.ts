// Fingrarnas justering i varje handpose, i millimeter.
// Speglad ur games (rorelser/rigg/standarden/handankare.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {skogrepp} from './skogrepp.ts';

export type Fingerjustering = Record<"Thumb"|"Index"|"Middle",readonly [number,number,number]>;
export type Handsida = "Left"|"Right";
export type Handankare = {
  ram:"filt"|"kort"|"sko";
  justeringMm:Partial<Record<Handsida,Fingerjustering>>;
};

const noll=():Fingerjustering=>({Thumb:[0,0,0],Index:[0,0,0],Middle:[0,0,0]});
const plats=():Handankare=>({ram:"kort",justeringMm:{Right:noll()}});

export const handankare={
  revision:1,
  toningSekunder:5/30,
  mal:{
    "A1":   {ram:"filt",justeringMm:{Left:noll(),Right:noll()}},
    "A1.2": {ram:"filt",justeringMm:{Left:noll(),Right:noll()}},
    "A2.3": {ram:"sko",justeringMm:{Left:skogrepp.justeringMm}},
    "A2M":  {ram:"kort",justeringMm:{Left:noll(),Right:noll()}},
    A3P1C1:plats(), A3P2C1:plats(), A3P3C1:plats(), A3P4C1:plats(),
    A3P5C1:plats(), A3P6C1:plats(), A3P7C1:plats(),
  } satisfies Record<string,Handankare>,
} as const;
