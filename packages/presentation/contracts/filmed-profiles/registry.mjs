import {ASTRID2_KEVIN_PROFILE} from './kevin-astrid2-99d6447b.mjs';
import {DRAGAN_KEVIN_PROFILE} from './kevin-dragan-f15b2af1.mjs';
import {PAOW_KEVIN_PROFILE} from './kevin-paow-c7138759.mjs';
// The register of filmed dealer profiles: each dealer's profile, named once here.
// The editor and player use the same source calibration; nothing else branches on
// a dealer id. A new filmed dealer is one more row (a profile file and its dealer).
const PROFILES = new Map([
  ['dragan', DRAGAN_KEVIN_PROFILE],
  ['paow', PAOW_KEVIN_PROFILE],
  // A film bank without a dealer of its own: Märta is a saved dealer who copies it (BANKS, filmOf).
  ['astrid-film', ASTRID2_KEVIN_PROFILE],
]);
if (new Set([...PROFILES.values()].map(profile => profile.id)).size !== PROFILES.size) throw Error('Invalid filmed profile register');
const BY_ID = new Map([...PROFILES.values()].map(profile => [profile.id, profile]));
export function registeredFilmedProfile(dealerId){
  return typeof dealerId === 'string' ? PROFILES.get(dealerId) ?? null : null;
}
// A dealer's studio profile (studio-profile.mjs) names its code base by profile id.
export function registeredFilmedProfileById(profileId){
  return typeof profileId === 'string' ? BY_ID.get(profileId) ?? null : null;
}
// Jakob 2026-10-29: a dealer without its own filmed profile uses PAOW's as the
// standard instead of being blocked. The copy keeps PAOW's id and is marked
// inherited, so nothing can pass it off as the dealer's own calibration. Its
// takes stay PAOW's exact sha256 files: they give landings and geometry, and a
// dealer's own action clips still have to match them to count as takes.
const INHERITED_PAOW = Object.freeze({...PAOW_KEVIN_PROFILE, inherited: 'paow'});
export function filmedProfileOrPaow(dealerId){
  if (typeof dealerId !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(dealerId)) return null;
  return registeredFilmedProfile(dealerId) ?? INHERITED_PAOW;
}

// A film bank is a registered profile: its landings are shared by every dealer
// whose studio profile copies it (and by dealers that inherit PAOW's). Jakob
// 2026-11-05: the bank names its standard table graphic (Standardbord) by the
// exact image bytes; how that image is placed for the bank is measured in the
// image's own V3 manifest (media-standard-v3.mjs placements), never here.
// Absent: no standard, as before.
const hash = /^[a-f0-9]{64}$/;
const tableLabel = value => typeof value === 'string' && value.length > 0 && value.length <= 120 && value === value.trim()
  && !/[\u0000-\u001f\u007f-\u009f<>]/u.test(value);
const exactKeys = (value, required, optional = []) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const tableStandardError = () => { throw Object.assign(new Error('filmed_table_standard_invalid'), { code: 'filmed_table_standard_invalid', statusCode: 422 }); };
/** The bank's table standard, exact: { tableSha256, label, alternatives?: [{ tableSha256, label }] }. */
export function validateTableStandard(value) {
  const table = row => exactKeys(row, ['tableSha256', 'label']) && hash.test(row.tableSha256) && tableLabel(row.label);
  if (!exactKeys(value, ['tableSha256', 'label'], ['alternatives']) || !table({ tableSha256: value.tableSha256, label: value.label })
    || value.alternatives !== undefined && (!Array.isArray(value.alternatives) || !value.alternatives.length || value.alternatives.length > 8
      || !value.alternatives.every(table))
    || new Set([value.tableSha256, ...(value.alternatives ?? []).map(row => row.tableSha256)]).size !== 1 + (value.alternatives?.length ?? 0)) tableStandardError();
  return structuredClone(value);
}
const freeze = value => Object.freeze({ ...value, ...(value.alternatives ? { alternatives: Object.freeze(value.alternatives.map(row => Object.freeze({ ...row }))) } : {}) });
// Measured 2026-11-06: the film's shoe, end plate at column 817, row 768 in every clip of Orbit and Vera.
const SHOE = Object.freeze({ sko: Object.freeze({ x: .680556, y: .304688, width: .444444 }) });
// Jakob 2026-11-06: the wide table is the standard, in its deep variant J3 so that the dealer can be shown
// larger, with the printed felt he chose as bord A and a chip tray in the notch at her waist
// (djupt-olivbord-bricka-j3-b0cbca67b17a). Alternatives: bord A without the tray, the unprinted J3 and the deep
// Nordic table (same geometry and placement) and bord-3d-v2 (bord-3d-v2-c917dcd3b17b, its own placement and contact row).
const WIDE_TABLE = freeze(validateTableStandard({ tableSha256: 'b0cbca67b17ad1fe4897d57bfb02f5f0b7cb1c6a8b6027ebcc5580b91393cf23',
  label: 'Djupt olivbord J3 med bricka · oliv läder, valnöt, marker (2048×928)',
  alternatives: [
    { tableSha256: 'dd38731ee53958f01f1ab7ddc480bb64a803815b505cadb8c7291fcaa052787a', label: 'Djupt olivbord J3 med tryck · oliv läder, valnöt, ben (2048×928)' },
    { tableSha256: '6501728786a68b1e1ab0b968edac3abcec7acea81f4be8452cf735aa8e340406', label: 'Djupt olivbord J3 · oliv läder, valnöt, ben (2048×928)' },
    { tableSha256: '89f65828e76e46ba082b31d85394ec5e893598d0c4d40d60ca249f1032a65abf', label: 'Djupt nordiskt bord J3 · sandbeige läder, salvia, ljus ek (2048×928)' },
    { tableSha256: 'c917dcd3b17b708abed9062b43390f70f67a64245a975e4e573c4128c6f4ae1c', label: 'bord-3d-v2 (valnöt och smaragd, 1920×1080)' }] }));
const BANKS = new Map([
  [PAOW_KEVIN_PROFILE.id, Object.freeze({ label: 'PAOW', details: SHOE, tableStandard: WIDE_TABLE })],
  // Astrid 2.0, filmed on PAOW's green plate: the same framing, shoe and table. filmOf: these are Märta's own clips, so she
  // alone may bind the bank's bytes (studio-profile.mjs).
  [ASTRID2_KEVIN_PROFILE.id, Object.freeze({ label: 'Märta', filmOf: 'marta', details: SHOE, tableStandard: WIDE_TABLE })],
  [DRAGAN_KEVIN_PROFILE.id, Object.freeze({ label: 'Dragan', tableStandard: null })],
]);
/** A bank's name in Admin ("PAOW"), else its profile id. */
export function filmBankLabel(bankId) {
  return BANKS.get(bankId)?.label ?? (typeof bankId === 'string' ? bankId : '');
}
/** Where the bank's film wants each detail, on the dealer plane (scene-details.mjs); empty without any. */
export function registeredDetails(bankId) {
  return BANKS.get(bankId)?.details ?? Object.freeze({});
}
/** The saved dealer whose own clips the bank is, or null: every other copy binds clips of its own. */
export function filmBankDealer(bankId) {
  return BANKS.get(bankId)?.filmOf ?? null;
}
/** The bank's table standard, or null. */
export function registeredTableStandard(bankId) {
  return BANKS.get(bankId)?.tableStandard ?? null;
}
