// Felen från kön och beställningen. De bär en fast kod och ibland namnet på ett fält, aldrig värdet, SQL eller en person.
import { SakertFel } from '@scout/grund-databas';

export type JobbFelKod =
  /** Ett värde har fel form, eller är något annat än ett id, ett avtryck, ett tal eller en kod. 400 */
  | 'felformad'
  /** Personbeviset är påhittat, hör till en annan transaktion, gäller fel ändamål, eller är inte dealerns person när en beställnings jobb köas. 403 */
  | 'fel_person'
  /** Okänt jobb, okänd beställning eller okänd dealer. 404 */
  | 'saknas'
  /** Personen raderas eller är raderad, så inget nytt får beställas eller köas. Ett nytt försök hjälper inte. 409 */
  | 'person_raderas'
  /** Nyckeln är redan använd för en beställning med annat innehåll, eller beställningens jobb för samma mål har en annan payload. 409 */
  | 'annan_bestallning'
  /** Ett annat jobb för samma mål är köat eller pågår: ur en annan beställning, med en annan payload, för en annan person eller efter ett annat jobb. 409 */
  | 'pagar_redan'
  /** Jobbet för samma mål håller på att avbrytas. Försök igen när det är stängt. 409 */
  | 'avbryts'
  /** Jobbet är inte längre arbetarens. 409 */
  | 'forlorat'
  /** Avbrott är begärt, så resultatet får inte sparas. 409 */
  | 'avbrutet'
  /** Leverantören saknar prislista eller tak, så inget går att köpa där. 409 */
  | 'kop_avstangt'
  /** Priset eller innehållet är inte det som visades. Visa den nya planen och be om ett nytt ja. 409 */
  | 'andrad_plan'
  /** Köpet är dyrare än taket. Fältet är perKop eller perDygn. 409 */
  | 'over_taket'
  /** Ett tidigare köp av samma mål är inte avslutat. Det ska redas ut först. 409 */
  | 'oklart_kop'
  /** Köpet är redan skickat, så det går inte att skicka igen. 409 */
  | 'redan_skickat'
  /** Köpet har redan leverantörens nummer, så det finns inget att leta efter. Hämta resultatet i stället. 409 */
  | 'har_nummer';

const STATUS: Readonly<Record<JobbFelKod, number>> = {
  felformad: 400,
  fel_person: 403,
  saknas: 404,
  person_raderas: 409,
  annan_bestallning: 409,
  pagar_redan: 409,
  avbryts: 409,
  forlorat: 409,
  avbrutet: 409,
  kop_avstangt: 409,
  andrad_plan: 409,
  over_taket: 409,
  oklart_kop: 409,
  redan_skickat: 409,
  har_nummer: 409,
};

export class JobbFel extends SakertFel {
  override readonly name = 'JobbFel';
  declare readonly kod: JobbFelKod;
  /** Var felet sitter, till exempel recept.kort[2].handling. Ett fältnamn med fel form skrivs aldrig ut. */
  readonly falt: string | undefined;

  constructor(kod: JobbFelKod, val: { falt?: string; orsak?: unknown } = {}) {
    super(kod, STATUS[kod], val);
    this.falt = val.falt;
    if (val.falt !== undefined) this.message = `${kod}: ${val.falt}`;
  }
}
