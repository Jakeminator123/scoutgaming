// Vad som händer bakom knappen Kopiera länken, utan React.
import { graStudio as ord } from '../../../texter/gra-studio.ts';

/** falt är länken som ska stå i ett fält, när den inte gick att kopiera. */
export type Kopieringssvar = { lank: string; besked: string; falt: string | null };

/** Urklippet kan saknas helt, som på en sida utan https, eller säga nej. Båda ger länken i ett fält, och inget kastas. */
export async function kopieraLanken(lank: string, webblasaren: { clipboard?: Pick<Clipboard, 'writeText'> }): Promise<Kopieringssvar> {
  try {
    // Saknas urklippet kastar raden också.
    await webblasaren.clipboard!.writeText(lank);
    return { lank, besked: ord.kopierad, falt: null };
  } catch {
    return { lank, besked: ord.gickInte, falt: lank };
  }
}
