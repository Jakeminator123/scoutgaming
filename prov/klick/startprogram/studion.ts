// Studion på den egna datorn: miljön som den får. Bygget och processen står i ytan.ts.
import { dirname } from 'node:path';
import process from 'node:process';
import { BORDSFIL, DOCKFILER, PUBLIKT, RUMSBILDER } from './filerna.ts';
import { LAGERVAG } from './fillagret.ts';
import type { Webb } from './typer.ts';
import { byggYtan, grundmiljo, startaYtan } from './ytan.ts';

/** Bara exakt ja, satt av den som själv startar, tar emot filer med en verklig person. Det finns inget förval. */
export const personerTasEmot = (fran: NodeJS.ProcessEnv = process.env): boolean => fran.PERSONFILER_OPPNA === 'ja';

/**
 * Hela studions miljö. Utan val är det byggets. Webbens databasadress och ingressens hemlighet hör aldrig hit. nyckel är
 * fillagrets, och spar är namnen på rörelserna som går att justera. En stängd grind är tom text, inte borta: Next fyller i det
 * som saknas ur en lokal miljöfil. cafil ligger i processens egen mapp, och där hamnar också kopian av varje fil som studion
 * visar. Annars hade den legat kvar efter stoppet.
 */
export function studiomiljo(
  val?: { adress: string; databas: string; cafil: string; nyckel: string; spar: readonly string[] },
  fran: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const mapp = dirname(val?.cafil ?? '');
  return {
    ...grundmiljo(fran),
    ...(val && {
      TEMP: mapp, TMP: mapp, TMPDIR: mapp,
      PUBLIK_ADRESS: val.adress, STUDIO_DATABAS_URL: val.databas, NODE_EXTRA_CA_CERTS: val.cafil, BORDSFIL, RUMSBILDER, DOCKFILER,
      FILLAGER: `${val.adress}${LAGERVAG}`, FILLAGER_NYCKEL: val.nyckel, PERSONFILER_OPPNA: personerTasEmot(fran) ? 'ja' : '',
      FILMFILER: PUBLIKT, DOCKSPAR: val.spar.join(' '),
    }),
  };
}

export const byggStudion = (): Promise<void> => byggYtan('studio', studiomiljo());

/** adress är den som besökaren ser, aldrig studions egen port. */
export const startaStudion = ({ ca, port, ...val }: { adress: string; databas: string; nyckel: string; spar: readonly string[]; ca: string; port?: number | undefined }): Promise<Webb> =>
  startaYtan('studio', { adress: val.adress, ca, port, miljo: (cafil) => studiomiljo({ ...val, cafil }) });
