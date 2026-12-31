// Skiljer fel i databasen eller anslutningen (driftfel) och väntan på lås (trängsel) från fel som hör till ett bord.
// Allt annat är bordets eller utkorgens fel, och det avgör körningen av var felet kom.
import { Lagringsfel, type Lagringskod } from '@scout/grund-databas';
import { PubliceringsFel } from '@scout/grund-publicering';

const SQLSTATE = /^[0-9A-Z]{5}$/;
/** Anslutning, inloggning, saknad databas eller tabell, rättighet, fulla resurser, avstängning och inre fel. */
const DRIFT = /^(08|28|3D|3F|42|53|57P|58|XX)/;
/** Låsväntan, satsens tid, krock mellan transaktioner och dödläge. De säger inget om bordet. */
const TRANGSEL = new Set(['55P03', '57014', '40001', '40P01']);
const NATKODER = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH']);
/** Drivrutinens fel utan kod. Det sista kommer när poolens svarMs går ut: svaret på en fråga kom aldrig. */
const TEXTER =
  /connection terminated|connection (?:is )?closed|client was closed|client has encountered a connection error|timeout exceeded when trying to connect|cannot use a pool after calling end|query read timeout/i;
/** Ett Lagringsfel utan sin SQLSTATE räknas som den här koden. De som saknas hör till bordet. */
const LAGRING: Partial<Record<Lagringskod, string>> = {
  upptaget: '55P03',
  saknar_tabell: '42P01',
  saknar_schema: '3F000',
  otillganglig: '08000',
};

function koderna(fel: Error & { code?: unknown }): string[] {
  const koder = [fel.code, fel.cause].filter((kod) => typeof kod === 'string');
  if (fel instanceof Lagringsfel && fel.cause === undefined) koder.push(LAGRING[fel.kod] ?? '');
  // Publiceringen lämnar bara databasens kod. Saknar drivrutinens fel kod är anslutningen borta, och bordet är friskt.
  if (fel instanceof PubliceringsFel && fel.kod === 'lagring' && fel.cause === undefined) koder.push('08000');
  return koder;
}

/** Sant om felet, någon av dess orsaker eller något samlat fel uppfyller provet. */
function nagot(fel: unknown, prova: (fel: Error) => boolean, sedda = new Set<unknown>()): boolean {
  if (typeof fel !== 'object' || fel === null || sedda.has(fel)) return false;
  sedda.add(fel);
  const ett = fel as Error & { errors?: unknown };
  if (prova(ett)) return true;
  if (Array.isArray(ett.errors) && ett.errors.some((del) => nagot(del, prova, sedda))) return true;
  return nagot(ett.cause, prova, sedda);
}

export const arDriftfel = (fel: unknown): boolean =>
  nagot(
    fel,
    (ett) =>
      koderna(ett).some((kod) => NATKODER.has(kod) || (SQLSTATE.test(kod) && DRIFT.test(kod))) ||
      (typeof ett.message === 'string' && TEXTER.test(ett.message)),
  );

export const arTrangsel = (fel: unknown): boolean =>
  !arDriftfel(fel) && nagot(fel, (ett) => koderna(ett).some((kod) => TRANGSEL.has(kod)));
