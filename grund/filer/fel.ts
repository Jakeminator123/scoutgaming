// Felen från lagret, registret och uppladdningen. De bär bara en fast kod, aldrig en sökväg, en nyckel eller leverantörens text.
import { SakertFel } from '@scout/grund-databas';

export type FilFelKod =
  /** Värdet har fel form: id, avtryck eller antal byte. 400 */
  | 'felformad'
  /** En persons fil mot det publika lagret, en ogiltig cachemapp eller ett påhittat Filprov. 403 */
  | 'nekad'
  /** Okänd eller borttagen fil, okänt tillstånd eller någon annans tillstånd. 404 */
  | 'saknas'
  /** Den som frågade gav upp. 408 */
  | 'avbruten'
  /** Storlek, typ eller avtryck stämmer inte, eller tillståndet har gått ut. 409 */
  | 'inaktuell'
  /** En låst scen pekar på filen, eller så gäller ett tillstånd att ladda upp den. 409 */
  | 'anvands'
  /** Över STORSTA_FIL. 413 */
  | 'for_stor'
  /** Typen finns inte i FILTYPER, till exempel SVG. 415 */
  | 'fel_typ'
  /** Filposten stämmer inte med sig själv, eller lagret är fel. 422 */
  | 'ogiltigt'
  /** Leverantören svarar inte, eller nyckeln saknas. 503 */
  | 'lagring';

const STATUS: Readonly<Record<FilFelKod, number>> = {
  felformad: 400,
  nekad: 403,
  saknas: 404,
  avbruten: 408,
  inaktuell: 409,
  anvands: 409,
  for_stor: 413,
  fel_typ: 415,
  ogiltigt: 422,
  lagring: 503,
};

export class FilFel extends SakertFel {
  override readonly name = 'FilFel';
  declare readonly kod: FilFelKod;

  constructor(kod: FilFelKod, val: { orsak?: unknown } = {}) {
    super(kod, STATUS[kod], val);
  }
}
