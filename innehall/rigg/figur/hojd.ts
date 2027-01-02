// Kroppslängd i centimeter.
// Speglad ur games (gemensamt/hojd.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

export const REFERENSHOJD_CM = 175.3;
export const BORDSKALIBRERING_CM = 173;
export function centimeter(v: unknown): number | null {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 300)
    throw Error("Ange en positiv längd på högst 300 cm eller lämna tomt.");
  return v;
}

export type Grundperson = {
  person: string;
  version: string;
  sha256: string;
  verkligCm: number | null;
};
