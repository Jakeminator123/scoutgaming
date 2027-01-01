// De sex valfria inställningarna: lagrets värd, var bordets 3D-fil, rummens bilder, dockan och filmerna ligger, och vilka rörelser
// som har ett spår. Utan dem säger sidan att de inte går att visa eller justera.
// Ren kod: proxy.ts läser den före varje sida.
import type { Miljo } from './miljo.ts';

/** En väg på en adress. Två snedstreck, eller ett omvänt, hade lett till en annan värd. */
const VAG = /^\/(?!\/)[\w./-]+$/;
/** Namnet på en rörelses fil, till exempel `ge-kort.p2.h1.k3.A2.3-A2.3`. */
const NAMN = /^[a-z][\w.-]*$/;
const VARD = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

const vag = (varde: string | undefined): string | null => (varde !== undefined && VAG.test(varde) ? varde : null);

/** Det publika lagrets värd, som säkerhetsregeln släpper fram för 3D och för scenernas bilder. En trasig räknas som ingen. */
export const lasLagret = ({ FILVARD }: Miljo = process.env): string | null => (FILVARD !== undefined && VARD.test(FILVARD) ? FILVARD : null);

/** En väg på den egna adressen, eller en https-adress på just lagrets värd. */
function filadress(varde: string | undefined, lagret: string | null): string | null {
  const start = `https://${lagret}`;
  return lagret !== null && varde?.startsWith(`${start}/`) && vag(varde.slice(start.length)) ? varde : vag(varde);
}

/**
 * `bord` är hela adressen till bordets fil. `rum` är början på adressen till rummens bilder, och rummets id läggs till. Den går
 * bara på den egna adressen: i lagret har varje bild en egen adress, och den kommer med listan ur databasen. `docka` är början på
 * adressen till dockan och rörelserna, också den bara på den egna adressen. Filens namn läggs till. `film` är adressen till
 * filmdealrarnas filer, utan snedstreck sist: en egen väg, annars lagrets värd. Ett snedstreck och filens väg i lagret läggs till.
 */
export function lasFiler(miljo: Miljo = process.env): { bord: string | null; rum: string | null; docka: string | null; film: string | null } {
  const lagret = lasLagret(miljo);
  return {
    bord: filadress(miljo.BORDSFIL, lagret),
    rum: vag(miljo.RUMSBILDER),
    docka: vag(miljo.DOCKFILER),
    film: vag(miljo.FILMFILER)?.replace(/\/$/, '') ?? (lagret && `https://${lagret}`),
  };
}

/** Namnen på rörelserna som har ett spår bredvid sin fil under `docka`, med blanksteg emellan. Bara de går att justera. */
export const lasSparen = ({ DOCKSPAR = '' }: Miljo = process.env): readonly string[] => DOCKSPAR.split(' ').filter((namn) => NAMN.test(namn));
