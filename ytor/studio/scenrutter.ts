// Kontraktet mellan rutterna för scener och webbläsaren. Typer och bildens mått. Scenens namn står i kroppen och i ett svar till den som får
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

/** Kroppen till POST /studio/api/scener/[scen]/forkontroll. `revision` är sparningen som sidan visar. */
export type Forkontrollsfraga = { revision: number };

/**
 * Kroppen till POST /studio/api/scener/[scen]/lagg-ut. `nyckel` är ett uuid, och samma vid ett nytt försök. `bolag` är de valdas id:n.
 * `aterkallade` är `aterkallad` ur förkontrollen för de av dem som hade en tid. Säger servern något annat är svaret 422 `ogiltigt`.
 */
export type Laggutfraga = { nyckel: string; revision: number; bolag: string[]; aterkallade: Readonly<Record<string, string>> };

/**
 * Ett bolag som en ruta i steg 5. `har` är ett bolag som redan har scenen, och `avstangt` ett som inte går att välja. `aterkallad` är
 * när scenen togs bort från bolaget, och null när bolaget har den eller aldrig har haft den.
 */
export type Bolagsrad = { id: string; namn: string; scout: boolean; lage: 'valbart' | 'har' | 'avstangt'; aterkallad: string | null };
/** Ett spel som byter till den nya utläggningen vid nästa runda. */
export type Spelrad = { bolag: string; namn: string; bordetByts: boolean };

/**
 * 200 från förkontrollen. Inget är skrivet. `brister` stoppar och `anmarkningar` stoppar inte. `andrad` är falskt när valen redan är
 * utlagda, och `nyttNamn` sant när scenen byter namn. Vid brister säger de två inget.
 */
export type Forkontrollsvar = {
  scen: Sparadscen; brister: string[]; anmarkningar: string[]; andrad: boolean; nyttNamn: boolean; bolag: Bolagsrad[]; spel: Spelrad[];
};
/** 200 från Lägg ut, läget efter trycket. Samma tryck igen ger samma kvitto. `scoutspel` är namnet på det nya spelet. */
export type Kvittosvar = { namn: string; utlaggning: number; ny: boolean; bolag: string[]; spel: Spelrad[]; scoutspel: string | null };
/** 422 när scenen inte går att lägga ut. Varje brist är en mening. */
export type Bristsvar = { kod: 'ofullstandig'; brister: string[]; begaran: string };

/**
 * Scenens bild i punkter, och det mesta den får väga i byte: 1 MB med de 20 som servern lägger till, se lagg-ut/stillbild.ts. Servern
 * läser måtten ur innehållet.
 */
export const STILLBILD = { bredd: 1280, hojd: 720, storst: 999_980 } as const;
/**
 * Kroppen till POST /studio/api/scener/[scen]/stillbild, före Lägg ut. `bild` är en JPEG i STILLBILD:s mått som base64, utan
 * `data:` före. `revision` är sparningen som bilden visar.
 */
export type Stillbildsfraga = { revision: number; bild: string };
/** 200 också när sparningen redan har en bild. Då gäller den första. Varje nej betyder bara att scenen läggs ut utan egen bild. */
export type Stillbildssvar = { sparad: true };
