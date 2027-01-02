// Den läsbara raden: ett klipps namn för människor, till exempel GIV A2.3-P2H1C1-A2.3-tappa-kort. Den räknas alltid ur fälten
// och är aldrig en nyckel. Riktningen skrivs inte, så den kommer inte tillbaka ur raden. En delning från en annan hand än den närmast
// före säger den efter sin egen: P4H3F1 är hand 3, med kortet från hand 1.
import type { Klippmal } from './format.ts';

/** `stadium` kommer från den som anropar, för speltypens kontrakt äger det: små bokstäver och bindestreck, som dealerns-tur. */
export type Radfalt = {
  readonly stadium: string; readonly fran: string; readonly till: string; readonly mal: Klippmal; readonly slutord: string | null;
};

const STADIUM = /^[a-zåäö]+(?:-[a-zåäö]+)*$/;
/** Ett bindestreck skiljer radens delar åt, så ett ankare får inte ha något. */
const ANKARE = /^[A-Za-z0-9._]{1,40}$/;
/** Dealerns kort, eller en plats med hand och kort. Ett mål kan ha ett kort utan hand. */
const PLACERING = /^(?:DC(?<dealerkort>[1-9]\d*)|P(?<plats>[1-7])(?:H(?<hand>[1-4])(?:F(?<franHand>[1-3]))?)?(?:C(?<kort>[1-9]\d*))?)$/;
/** Samma regel som databasens `suffix`. */
export const SLUTORD = /^[a-z0-9-]{1,40}$/;

/** Allt som ser ut som en placering nekas, också ett nummer som ingen plats har. */
const arAnkare = (namn: string): boolean => ANKARE.test(namn) && !/^(?:DC|P)\d/.test(namn);

function placeringen({ plats, hand, franHand, kort }: Klippmal): string {
  if (plats === undefined && hand === undefined && franHand === undefined) return kort === undefined ? '' : `DC${kort}`;
  return `P${plats ?? ''}${hand === undefined ? '' : `H${hand}`}${franHand === undefined ? '' : `F${franHand}`}${kort === undefined ? '' : `C${kort}`}`;
}

/** Kastar när raden inte skulle gå att läsa tillbaka. */
export function lasbarRad({ stadium, fran, till, mal, slutord }: Radfalt): string {
  if (!STADIUM.test(stadium)) throw new RangeError('Stadiet ska vara små bokstäver och bindestreck.');
  if (!arAnkare(fran) || !arAnkare(till)) throw new RangeError('Ankaret har ett otillåtet tecken eller ser ut som en placering.');
  const placering = placeringen(mal);
  if (placering !== '' && !PLACERING.test(placering)) throw new RangeError('Målet går inte att skriva som en placering.');
  if (slutord !== null && !SLUTORD.test(slutord)) throw new RangeError('Slutordet ska vara a till z, siffror och bindestreck.');
  const delar = [fran, ...(placering === '' ? [] : [placering]), till, ...(slutord === null ? [] : [slutord])];
  return `${stadium.replaceAll('-', ' ').toUpperCase()} ${delar.join('-')}`;
}

/** Radens fält, eller null när den inte är en läsbar rad. */
export function tolkaRad(rad: string): Radfalt | null {
  const mellan = rad.lastIndexOf(' ');
  const [fran = '', ...resten] = rad.slice(mellan + 1).split('-');
  const { dealerkort, ...pa } = PLACERING.exec(resten[0] ?? '')?.groups ?? {};
  const mal: Klippmal = dealerkort === undefined
    ? Object.fromEntries(Object.entries(pa).flatMap(([falt, tal]) => (tal === undefined ? [] : [[falt, Number(tal)]])))
    : { kort: Number(dealerkort) };
  const [till = '', ...ord] = Object.keys(mal).length > 0 ? resten.slice(1) : resten;
  const falt: Radfalt = {
    stadium: rad.slice(0, Math.max(mellan, 0)).toLowerCase().replaceAll(' ', '-'), fran, till, mal, slutord: ord.length > 0 ? ord.join('-') : null,
  };
  try {
    return lasbarRad(falt) === rad ? falt : null;
  } catch {
    return null;
  }
}
