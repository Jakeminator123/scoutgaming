// Vad som händer bakom knappen Kopiera, utan React.
import { lobbyrad } from '../texter/spelbolag/start.ts';

/** falt är texten som ska stå i ett fält, när den inte gick att kopiera. */
export type Kopieringssvar = { besked: string; falt: string | null };

/** Urklippet kan saknas helt, som på en sida utan https, eller säga nej. Båda ger texten i ett fält, och inget kastas. */
export async function kopieraTexten(text: string, webblasaren: { clipboard?: Pick<Clipboard, 'writeText'> }): Promise<Kopieringssvar> {
  try {
    // Saknas urklippet kastar raden också.
    await webblasaren.clipboard!.writeText(text);
    return { besked: lobbyrad.kopierad, falt: null };
  } catch {
    return { besked: lobbyrad.gickInte, falt: text };
  }
}
