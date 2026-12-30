// Från en rad i utkorgen till presentationen som spelaren får. Bort i steg 8.
// Läser bara den sparade raden: aldrig bordets tillstånd, skon, kedjan eller en klocka. Samma rad ger alltid samma svar.
import type { Utkorgsrad } from '@scout/grund-spelbord/portar';
import { type Handelse, type Presentation, presentationEvents } from '../kontrakt/handelser.ts';
import type { Utkorgsinnehall } from './typer.ts';

function handelser({ kind, op, action, before, after }: Utkorgsinnehall['presentation']): readonly Handelse[] {
  switch (kind) {
    case 'plan':
      return presentationEvents(before, after, op ?? '', action ? { action } : {});
    // Avräkningen tömmer bordet. Dealern väntar på insatser först när nästa fönster har öppnats, och det är en egen rad.
    case 'collect':
      return [];
    case 'window':
      return presentationEvents(null, null, 'collect');
    default:
      throw new Error(`Okänt slag av presentation: ${String(kind)}`);
  }
}

/** null när raden inte bär en presentation av den här formen. Ett okänt slag kastar, och raden ligger då kvar i utkorgen. */
export function oversattPresentation(rad: Utkorgsrad): Presentation | null {
  const innehall = rad.payload as Utkorgsinnehall | null;
  if (innehall?.presentation?.contract !== 'blackjack-presentation/1') return null;
  const { presentation, startAt, endAt } = innehall;
  const { kind, windowId, configVersion } = presentation;
  return { roomId: rad.roomId, ver: rad.ver, kind, windowId, configVersion, startAt, endAt, events: handelser(presentation) };
}
