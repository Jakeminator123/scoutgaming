// Felen som publiceringen får visa: en fast kod och en status.
import { SakertFel } from '@scout/grund-databas';
import type { FelKod } from './typer.ts';

const STATUS: Readonly<Record<FelKod, number>> = {
  nekad: 403,
  saknas: 404,
  inaktuell: 409,
  nyckel_anvand: 409,
  scout_paus: 409,
  radering_paus: 409,
  opublicerat: 409,
  borttaget: 409,
  adress_upptagen: 409,
  fel_namn: 409,
  scen_ej_tilldelad: 422,
  scen_ej_godkand: 422,
  for_manga_namn: 422,
  ogiltigt: 422,
  lagring: 503,
};

export class PubliceringsFel extends SakertFel {
  override readonly name = 'PubliceringsFel';
  declare readonly kod: FelKod;

  constructor(kod: FelKod, val: { orsak?: unknown } = {}) {
    super(kod, STATUS[kod], val);
  }
}
