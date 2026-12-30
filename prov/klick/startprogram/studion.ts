// Studion på den egna datorn: miljön som den får. Bygget och processen står i ytan.ts.
import process from 'node:process';
import type { Webb } from './typer.ts';
import { byggYtan, grundmiljo, startaYtan } from './ytan.ts';

/** Hela studions miljö. Utan val är det byggets. Webbens databasadress och ingressens hemlighet hör aldrig hit. */
export function studiomiljo(
  val?: { adress: string; databas: string; cafil: string },
  fran: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...grundmiljo(fran),
    ...(val && { PUBLIK_ADRESS: val.adress, STUDIO_DATABAS_URL: val.databas, NODE_EXTRA_CA_CERTS: val.cafil }),
  };
}

export const byggStudion = (): Promise<void> => byggYtan('studio', studiomiljo());

/** adress är den som besökaren ser, aldrig studions egen port. */
export const startaStudion = ({ ca, ...val }: { adress: string; databas: string; ca: string }): Promise<Webb> =>
  startaYtan('studio', { adress: val.adress, ca, miljo: (cafil) => studiomiljo({ ...val, cafil }) });
