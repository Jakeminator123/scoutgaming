// Felen om en person. De bär en fast kod och ibland namnet på ett fält, aldrig värdet, ett namn eller en fil.
import { SakertFel } from '@scout/grund-databas';

export type Personfelkod =
  /** Ett värde har fel form. 400 */
  | 'felformad'
  /** Okänd person eller okänd dealer. 404 */
  | 'saknas'
  /** Personens ja saknas, är återkallat eller har ingen bevisfil. 409 */
  | 'samtycke_saknas'
  /** Personen raderas just nu. 409 */
  | 'person_raderas'
  /** Personen är redan raderad. 409 */
  | 'raderad'
  /** Något har kommit till eller försvunnit sedan rutan visade vad som raderas. Inget är raderat. 409 */
  | 'andrad_plan'
  /** Namnet i rutan är inte personens. Inget är raderat. 422 */
  | 'fel_namn'
  /** Id:t, filen eller dealern hör till en annan person, eller så fick dealern aldrig den person som angavs. 409 */
  | 'annan_person';

const STATUS: Readonly<Record<Personfelkod, number>> = {
  felformad: 400,
  saknas: 404,
  samtycke_saknas: 409,
  person_raderas: 409,
  raderad: 409,
  andrad_plan: 409,
  fel_namn: 422,
  annan_person: 409,
};

export class PersonFel extends SakertFel {
  override readonly name = 'PersonFel';
  declare readonly kod: Personfelkod;
  /** Fältet som felet gäller, till exempel namn. */
  readonly falt: string | undefined;

  constructor(kod: Personfelkod, val: { falt?: string } = {}) {
    super(kod, STATUS[kod]);
    this.falt = val.falt;
    if (val.falt !== undefined) this.message = `${kod}: ${val.falt}`;
  }
}
