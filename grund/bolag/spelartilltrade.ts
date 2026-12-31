// Regeln för vem som får spela ett spel. Läser ingenting: den som frågar hämtar underlaget genom ägarnas dörrar.
import type { Bolag } from './typer.ts';

type Nej = 'fel_bolag' | 'bolag_stangt' | 'fel_valuta' | 'spel_stangt' | 'spelare_stangd';
export type Tilltrade = { ok: true } | { ok: false; kod: Nej };

const nej = (kod: Nej): Tilltrade => ({ ok: false, kod });

/**
 * Koderna prövas i den ordning de står i Tilltrade. Ett annat bolags spelare får då aldrig veta om spelet är stängt.
 * Bara 'active' och 'live' är öppna, så ett läge som kommer till senare är ett nej tills någon har tagit ställning.
 */
export function provaSpelartilltrade({ spel, spelare, spelbolag, spelarbolag }: {
  spel: { bolagId: string; lage: 'draft' | 'live' | 'paused' | 'removed'; valuta: string };
  spelare: { bolagId: string; valuta: string; status: string };
  spelbolag: Pick<Bolag, 'id' | 'lage'>;
  spelarbolag: Pick<Bolag, 'id' | 'lage' | 'hus'>;
}): Tilltrade {
  // Raderna ska höra ihop. Annars prövas lägena på något annat bolag än spelets och spelarens.
  if (spelbolag.id !== spel.bolagId || spelarbolag.id !== spelare.bolagId) return nej('fel_bolag');
  // Scouts spelare får spela hos alla bolag, och alla andra bara hos sitt eget.
  if (spelare.bolagId !== spel.bolagId && !spelarbolag.hus) return nej('fel_bolag');
  // Båda: spelarens konto stängs inte av när bolaget gör det, så det här är det enda skyddet.
  if (spelbolag.lage !== 'active' || spelarbolag.lage !== 'active') return nej('bolag_stangt');
  if (spelare.valuta !== spel.valuta) return nej('fel_valuta');
  if (spel.lage !== 'live') return nej('spel_stangt');
  if (spelare.status !== 'active') return nej('spelare_stangd');
  return { ok: true };
}
