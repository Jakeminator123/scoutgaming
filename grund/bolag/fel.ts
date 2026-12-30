// Felen som bolagen får visa: en fast kod och en status.
import { SakertFel } from '@scout/grund-databas';
import type { BolagsFelKod } from './typer.ts';

const STATUS: Readonly<Record<BolagsFelKod, number>> = {
  nekad: 403,
  saknas: 404,
  inaktuell: 409,
  sista_admin: 409,
  finns: 409,
  adress_upptagen: 409,
  borttaget: 409,
  ogiltigt: 422,
  lagring: 503,
};

export class BolagsFel extends SakertFel {
  override readonly name = 'BolagsFel';
  declare readonly kod: BolagsFelKod;

  constructor(kod: BolagsFelKod, val: { orsak?: unknown } = {}) {
    super(kod, STATUS[kod], val);
  }
}
