// Felkoden när den publicerade versionen inte ryms (413) och dess storlek, för Admin och skript.
// Servern skriver koden och `details` (presentation-package.mjs); läsarna här tolkar bara fasta fält.
export const PRESENTATION_PACKAGE_TOO_LARGE = 'studio_presentation_package_too_large';
// compressed: den komprimerade presentationen i tecken; uncompressed: uppackad JSON i byte;
// branding: hela den publicerade versionens branding (bolagets val och presentationen) i byte;
// nodes: den uppackade JSON:ens värden (objekt, listor, texter, tal).
export const PRESENTATION_PACKAGE_MEASURES = Object.freeze(['compressed', 'uncompressed', 'branding', 'nodes']);
// Det utökade kuvertets gräns i tecken. 30 720 gäller en motor utan annonserad gräns och
// Studio-lagringen med bara migrering 020. 122 880 läser motorn i dag och annonserar som
// packageLimit (kapabilitet v50); Admin skriver så stort först med Studio-migrering 026.
export const LEGACY_PRESENTATION_PACKAGE_LIMIT = 30 * 1024;
export const PRESENTATION_PACKAGE_LIMIT = 120 * 1024;
// Läsarnas gränser från kapabilitet v51. Gränserna för uppackad JSON skyddar varje läsare mot
// minne och avkodningstid (Brotlis maxOutputLength, och noderna i den kanoniska texten som varje
// läsare jämför och hashar); de har ingen lagrings- eller transportgräns bakom sig, eftersom
// paketet lagras komprimerat och aldrig skickas helt till en klient.
// 262 144 byte och 20 000 noder läser alla motorer och skriver Admin utan annonsering; 1 048 576
// byte och 100 000 noder läser en motor som annonserar packageOutputLimit och packageNodeLimit (v51).
// Kuvertet läser samma motor upp till 262 144 tecken (v51 packageLimit); skrivaren stannar ändå vid
// lagringens gräns (026: 122 880).
export const PRESENTATION_PACKAGE_OUTPUT_LIMIT = 256 * 1024;
export const PRESENTATION_PACKAGE_NODE_LIMIT = 20000;
export const PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT = 1024 * 1024;
export const PRESENTATION_PACKAGE_READ_NODE_LIMIT = 100000;
export const PRESENTATION_PACKAGE_READ_LIMIT = 256 * 1024;

const count = value => Number.isSafeInteger(value) && value > 0;

/** {size, limit, measure} när värdet är en giltig storlek över gränsen, annars null. */
export function presentationPackageSize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !count(value.size) || !count(value.limit)
    || value.size <= value.limit || !PRESENTATION_PACKAGE_MEASURES.includes(value.measure)) return null;
  return {size:value.size, limit:value.limit, measure:value.measure};
}

const grouped = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const units = Object.freeze({compressed:'tecken', uncompressed:'byte uppackat', branding:'byte med bolagets val', nodes:'värden uppackat'});

/** En mening för Admin: "Den publicerade versionen blir för stor: 30 812 av högst 30 720 tecken." */
export function presentationPackageSizeText(value) {
  const size = presentationPackageSize(value);
  return size ? 'Den publicerade versionen blir för stor: ' + grouped(size.size) + ' av högst ' + grouped(size.limit) + ' ' + units[size.measure] + '.'
    : 'Den publicerade versionen blir för stor.';
}
