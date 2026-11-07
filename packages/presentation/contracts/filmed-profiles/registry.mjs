import {ASTRID2_KEVIN_PROFILE as STANDARD_BANK} from './kevin-astrid2-99d6447b.mjs';
import {DRAGAN_KEVIN_PROFILE} from './kevin-dragan-f15b2af1.mjs';
import {PAOW_KEVIN_PROFILE as INHERITED_BANK} from './kevin-paow-c7138759.mjs';
// Film banks by profile id: filmed geometry (table, shoe, landings, card tracks) that
// dealers copy or inherit. A bank is not a dealer; its id is frozen in published
// material and saved studio profiles, so it never changes.
const BANK_PROFILES = [STANDARD_BANK, INHERITED_BANK, DRAGAN_KEVIN_PROFILE];
const BY_ID = new Map(BANK_PROFILES.map(profile => [profile.id, profile]));
// Code dealers whose own film is a bank: they keep that profile as a seed and never get a
// studio copy. Every other dealer copies a bank, measures its own or inherits the standard.
const PROFILES = new Map([
  ['dragan', DRAGAN_KEVIN_PROFILE],
]);
if (BY_ID.size !== BANK_PROFILES.length || [...PROFILES.values()].some(profile => BY_ID.get(profile.id) !== profile)) throw Error('Invalid filmed profile register');
export function registeredFilmedProfile(dealerId){
  return typeof dealerId === 'string' ? PROFILES.get(dealerId) ?? null : null;
}
// A dealer's studio profile (studio-profile.mjs) names its code base by profile id.
export function registeredFilmedProfileById(profileId){
  return typeof profileId === 'string' ? BY_ID.get(profileId) ?? null : null;
}
/**
 * The standard film bank's profile id: the bank new dealers are made from (/snabb's Dealer Factory bank astrid2-v1,
 * "Standard 2", 2026-11-07). A dealer's saved copy names its own bank (studio-profile.mjs base), so a dealer made from
 * PAOW keeps PAOW; a later bank (a full-body recording) replaces this one the same way.
 */
export const STANDARD_FILM_BANK_ID = STANDARD_BANK.id;
/** The reserve a dealer without a profile of its own inherits: PAOW, frozen (published rooms digest it, see below). It is
 * not the standard for new dealers (STANDARD_FILM_BANK_ID): /snabb always saves a profile, and Admin names a dealer that
 * inherits the reserve ("ärver Standard (PAOW)", studio-profile.mjs inheritsStandardLandings). */
export const INHERITED_FILM_BANK_ID = INHERITED_BANK.id;
// Jakob 2026-10-29: a dealer without its own filmed profile uses the inherited bank
// instead of being blocked. That is a reserve for what was saved before, never the way a new dealer is made. The copy keeps the bank's id and is marked inherited,
// so nothing can pass it off as the dealer's own calibration. Its takes stay the
// bank's exact sha256 files: they give landings and geometry, and a dealer's own
// action clips still have to match them to count as takes. The bank and the marker's
// value are frozen: published room material digests the whole profile (native-room-game-material.mjs
// profileSha256), so another bank or value would invalidate every published inheriting room.
const INHERITED_MARK = 'paow';
const INHERITED_STANDARD = Object.freeze({...INHERITED_BANK, inherited: INHERITED_MARK});
export function filmedProfileOrStandard(dealerId){
  if (typeof dealerId !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(dealerId)) return null;
  return registeredFilmedProfile(dealerId) ?? INHERITED_STANDARD;
}

// A film bank is a registered profile: its landings are shared by every dealer
// whose studio profile copies it (and by dealers that inherit the standard). Jakob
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
/** The bank's table standard, exact: { tableSha256, label }. One table: Bordsstandarden has no alternatives (Jakob 2026-11-07). */
export function validateTableStandard(value) {
  if (!exactKeys(value, ['tableSha256', 'label']) || !hash.test(value.tableSha256) || !tableLabel(value.label)) tableStandardError();
  return structuredClone(value);
}
// Measured 2026-11-06: the film's shoe, end plate at column 817, row 768 in every clip of Orbit and Vera. Astrid 2.0
// (Standard 2) is filmed on the same plate: rail 737 and the shoe's lower end 794 in her VILA as in PAOW's (2026-11-07).
// The box (x 735, y 585, 480 wide on the 1080 × 1920 plane) holds the shoe of Astrid 2.0's VILA, which reaches from column 740
// to past the frame's right edge and from row 613 to 848 (checked 2026-11-07). behind: the shoe stands behind the dealer, so
// her arm passes in front of it when she draws a card (Jakob 2026-11-07, scene-details.mjs).
const SHOE = Object.freeze({ sko: Object.freeze({ x: .680556, y: .304688, width: .444444, behind: true }) });
// Jakob 2026-11-07: one table standard, bord A (A-oliv-tryckt.png, the deep wide table J3 with the printed felt,
// 2048 × 928), and no other table beside it: the deep table with the chip tray, the unprinted J3, the deep Nordic table
// and bord-3d-v2 are no longer the bank's. The standard has no chip tray (it covered her arms and hands on the rail; the
// player's chips are interface); the shoe stays as a detail on the dealer plane (SHOE). Standard 2 is Astrid 2.0's green
// film (2026-11-07) until a full-body recording replaces it in the same format; bord A is the standard whatever the bank.
// Bord A K1 (2026-11-07, evening): the same frame, contour and placement, with the far rail whole at the centre bar's
// height (top row 180), the brass end caps gone, fully opaque, and the legs sheared 5° outward; dd38731e… was the first bord A.
const WIDE_TABLE = Object.freeze(validateTableStandard({ tableSha256: '9b5cd545387065a3a13559eaf41d90aba30963a805b5bc1b48753b07dd0ac0c8',
  label: 'Djupt olivbord J3 med tryck · oliv läder, valnöt, ben (2048×928)' }));
// Whether a bank's standard table has a placement for the bank is read live from the table manifests in Admin
// (dealer-studio-service.mjs bankTableStandard; snabb-api.mjs refuses a real /snabb chain without one), never mirrored here.
// ownDealerIds: the saved dealers whose own clips are this bank's film, byte for byte (Jakob 2026-11-07: Astrid,
// astrid-6, imported straight from Standard 2's takes). Only they may bind the bank's own bytes in a studio copy, each
// take's bytes to that same take (studio-profile.mjs); every other copy binds clips of its own. Never a code dealer.
const BANKS = new Map([
  [STANDARD_BANK.id, Object.freeze({ label: 'Standard 2', details: SHOE, tableStandard: WIDE_TABLE, ownDealerIds: Object.freeze(['astrid-6']) })],
  [INHERITED_BANK.id, Object.freeze({ label: 'Standard', details: SHOE, tableStandard: WIDE_TABLE })],
  [DRAGAN_KEVIN_PROFILE.id, Object.freeze({ label: 'Dragan', tableStandard: null })],
]);
/** A bank's name in Admin ("Standard"), else its profile id. */
export function filmBankLabel(bankId) {
  return BANKS.get(bankId)?.label ?? (typeof bankId === 'string' ? bankId : '');
}
/** Where the bank's film wants each detail, on the dealer plane (scene-details.mjs); empty without any. */
export function registeredDetails(bankId) {
  return BANKS.get(bankId)?.details ?? Object.freeze({});
}
/** The saved dealers whose own clips are the bank's film (ownDealerIds); empty for every other bank. */
export function filmBankOwnDealers(bankId) {
  return BANKS.get(bankId)?.ownDealerIds ?? Object.freeze([]);
}
if ([...BANKS.values()].some(bank => (bank.ownDealerIds ?? []).some(id => typeof id !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(id) || PROFILES.has(id))))
  throw Error('Invalid film bank dealers');
/** The bank's table standard, or null. */
export function registeredTableStandard(bankId) {
  return BANKS.get(bankId)?.tableStandard ?? null;
}
