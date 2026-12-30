// Felen som konton får visa: en fast kod och en status, aldrig SQL, namn eller adresser.
import { SakertFel } from '@scout/grund-databas';
import type { KontoFelKod } from './typer.ts';

const STATUS: Readonly<Record<KontoFelKod, number>> = {
  felformad: 400,
  ej_inloggad: 401,
  nekad: 403,
  saknas: 404,
  fel_metod: 405,
  inaktuell: 409,
  upptaget: 409,
  sista_admin: 409,
  stangt: 409,
  for_stor: 413,
  fel_typ: 415,
  ogiltigt: 422,
  for_manga: 429,
  lagring: 503,
};

export class KontoFel extends SakertFel {
  override readonly name = 'KontoFel';
  declare readonly kod: KontoFelKod;
  /** Sekunder till nästa försök. Bara vid for_manga. */
  readonly vanta: number | undefined;

  constructor(kod: KontoFelKod, val: { vanta?: number; orsak?: unknown } = {}) {
    super(kod, STATUS[kod], { orsak: val.orsak });
    this.vanta = val.vanta;
  }
}
