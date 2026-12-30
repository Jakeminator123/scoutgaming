// Svaret på frågan om en sko var blandad före första kortet och aldrig ändrad. Bara typer.
// Kärnan har redan en typ som heter Skobevis: det är själva beviset, och här ligger det i proof.

export type Skoredovisning = {
  status: 'open' | 'verified' | 'incomplete' | 'failed'; skoId: string; commitment: string;
  oppnad: number; stangd: number | null;
  /** Finns bara när status är verified. */
  proof?: unknown;
  /** Vilken spelversion varje runda ur skon spelades med. */
  sparning:
    | { status: 'verified'; references: readonly { roomId: string; shoeId: string; roundId: string; configVersion: number }[] }
    | { status: 'unavailable' | 'failed'; reason: string };
};
