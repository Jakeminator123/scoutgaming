// Felkoden när den publicerade versionen inte ryms (413) och dess storlek, för Admin och skript.
// Servern skriver koden och `details` (presentation-package.mjs); läsarna här tolkar bara fasta fält.
export const PRESENTATION_PACKAGE_TOO_LARGE = 'studio_presentation_package_too_large';
// compressed: den komprimerade presentationen i tecken; uncompressed: uppackad JSON i byte;
// branding: hela den publicerade versionens branding (bolagets val och presentationen) i byte.
export const PRESENTATION_PACKAGE_MEASURES = Object.freeze(['compressed', 'uncompressed', 'branding']);
// Det utökade kuvertets gräns i tecken. 30 720 gäller en motor utan annonserad gräns och
// Studio-lagringen med bara migrering 020. 122 880 läser motorn i dag och annonserar som
// packageLimit (kapabilitet v50); Admin skriver så stort först med Studio-migrering 026.
export const LEGACY_PRESENTATION_PACKAGE_LIMIT = 30 * 1024;
export const PRESENTATION_PACKAGE_LIMIT = 120 * 1024;

const count = value => Number.isSafeInteger(value) && value > 0;

/** {size, limit, measure} när värdet är en giltig storlek över gränsen, annars null. */
export function presentationPackageSize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !count(value.size) || !count(value.limit)
    || value.size <= value.limit || !PRESENTATION_PACKAGE_MEASURES.includes(value.measure)) return null;
  return {size:value.size, limit:value.limit, measure:value.measure};
}

const grouped = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const units = Object.freeze({compressed:'tecken', uncompressed:'byte uppackat', branding:'byte med bolagets val'});

/** En mening för Admin: "Den publicerade versionen blir för stor: 30 812 av högst 30 720 tecken." */
export function presentationPackageSizeText(value) {
  const size = presentationPackageSize(value);
  return size ? 'Den publicerade versionen blir för stor: ' + grouped(size.size) + ' av högst ' + grouped(size.limit) + ' ' + units[size.measure] + '.'
    : 'Den publicerade versionen blir för stor.';
}
