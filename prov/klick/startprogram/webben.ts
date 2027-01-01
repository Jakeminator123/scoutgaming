// Webben på den egna datorn: miljön som den får. Bygget och processen står i ytan.ts.
import process from 'node:process';
import { PUBLIKT } from './filerna.ts';
import { ingressmiljo } from './spelservern.ts';
import type { Koppling, Webb } from './typer.ts';
import { byggYtan, grundmiljo, startaYtan } from './ytan.ts';

/** Tom text, inte borta: Next fyller i det som saknas ur en lokal miljöfil. */
const TOMMA = { INGRESS_LAGE: '', SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '', STUDIO_ADRESS: '', FILVARD: '', FILVAG: '', VERCEL: '' };

/**
 * Hela webbens miljö. Utan val är det byggets. Utan studio säger rollvalet att utvecklarens del kommer, och utan koppling når
 * webben ingen spelserver. Scenernas filer ligger på FILVAG, aldrig i ett lager i molnet.
 */
export function webbmiljo(
  val?: { adress: string; databas: string; cafil: string; studio?: string | undefined; koppling?: Koppling | undefined },
  fran: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...grundmiljo(fran),
    ...TOMMA,
    ...(val && { PUBLIK_ADRESS: val.adress, WEBB_DATABAS_URL: val.databas, NODE_EXTRA_CA_CERTS: val.cafil, FILVAG: PUBLIKT }),
    ...(val?.studio !== undefined && { STUDIO_ADRESS: val.studio }),
    ...(val?.koppling && ingressmiljo(val.koppling)),
  };
}

export const byggWebben = (): Promise<void> => byggYtan('webb', webbmiljo());

export const startaWebben = (
  { ca, port, ...val }: {
    adress: string; databas: string; ca: string; studio?: string | undefined; koppling?: Koppling | undefined; port?: number | undefined;
  },
): Promise<Webb> =>
  startaYtan('webb', { adress: val.adress, ca, port, miljo: (cafil) => webbmiljo({ ...val, cafil }) });
