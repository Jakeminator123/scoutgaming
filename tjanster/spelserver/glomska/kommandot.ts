// Formen på glömskans kommando, som går samma väg som bordets andra: POST /api/shared-room/<bord>/command.
import { SakertFel } from '@scout/grund-databas';

/** dealern: dealern vid bordet där spelaren sitter. helt: alla dealers i alla bolag, och bordet i adressen används inte. */
export type Glomskeval = 'dealern' | 'helt';
/**
 * tagen: begäran är skriven och skickas tills Sprites har glömt. nyss: samma begäran togs nyss, och inget nytt är skrivet.
 * avstangd: Sprites är inte på här, och inget är skrivet.
 */
export type Glomskesvar =
  | Readonly<{ op: 'glom'; utfall: 'tagen' | 'avstangd' }>
  | Readonly<{ op: 'glom'; utfall: 'nyss'; igenOmMs: number }>;

export const arGlomska = (kropp: Readonly<Record<string, unknown>>): boolean => kropp['op'] === 'glom';

/** Spelaren är den som kakan säger, och dealern är bordets. Begäran får inte ens nämna dem, så varje annat fält nekas. */
export function tolkaGlomska(kropp: unknown): Glomskeval {
  const { op, vad, ...mer } = Object(kropp) as Record<string, unknown>;
  if (op !== 'glom' || (vad !== 'dealern' && vad !== 'helt') || Object.keys(mer).length > 0) throw new SakertFel('felformad', 400);
  return vad;
}
