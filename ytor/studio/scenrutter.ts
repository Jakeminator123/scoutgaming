// Kontraktet mellan rutterna för scener och webbläsaren. Bara typer. Scenens namn står i kroppen och i ett svar till den som får
// se scenen, aldrig i en adress eller ett fel.
import type { Scenutkast, Sparadscen } from '@scout/innehall-scener/format';

/** Kroppen till POST /studio/api/scener. Webbläsaren gör id:t, ett uuid i gemener. Samma fråga igen ger samma scen. */
export type NyScenfraga = { id: string; namn: string; utkast: Scenutkast };

/** Kroppen till PUT /studio/api/scener/[scen]. `revision` är den sparning som valen bygger på. */
export type Sparfraga = { namn: string; utkast: Scenutkast; revision: number };

/** 200 från de två ovan och från GET /studio/api/scener/[scen]/sparad. */
export type Scensvar = { scen: Sparadscen };

/** 409 när någon annan har sparat något annat. Inget är skrivet, och `scen` är det sparade. Varje annat nej bär bara `kod` och `begaran`. */
export type Krocksvar = { kod: 'krock'; scen: Sparadscen; begaran: string };

/** Kroppen till POST /studio/api/scener/[scen]/lage, och svaret. */
export type Lagesfraga = { undanlagd: boolean };
