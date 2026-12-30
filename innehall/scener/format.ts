// Scenens format: allt som ska synas på bordet, och bara det. Bara typer.
//
// Scenen går ut till spelaren. Därför bär den aldrig person, underlag, rättighet, källa eller licens.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';

/**
 * Exakt ett slag. `stillbild` har ingen dealer som rör sig.
 *
 * Dockan pekas ut med id och version. `riggversion` sätts av den som gjorde dockan: formatet känner inte till någon viss
 * docka eller rigg, så en ny rigg är ett nytt värde och inget nytt format. Den skrivs som ett id och bär aldrig ett namn på en
 * person. `fil` är adressen till dockan.
 */
export type Scendealer =
  | { readonly slag: 'docka'; readonly docka: string; readonly version: number; readonly riggversion: string; readonly fil: string }
  | { readonly slag: 'film'; readonly filmdealer: string; readonly version: number }
  | { readonly slag: 'stillbild' };

export type Bordsscen = {
  readonly sceneId: string;
  readonly version: number;
  readonly dealer: Scendealer;
  readonly bord: Bord;
  /** Versionen av bordets mått och av kortens platser som scenen är gjord för, skrivna som id. */
  readonly mattversion: string;
  readonly platsversion: string;
  readonly bakgrund: Bakgrundsvisning;
  /** Skon och slasken har samma form som bordet, annars ligger korten fel. */
  readonly sko: Tillbehor;
  readonly slask: Tillbehor;
  readonly stol: Tillbehor | null;
  /** Bilden som visas innan scenen är klar, eller när den inte kan ritas. Null tills den är tagen. */
  readonly stillbild: string | null;
};
