// Detaljer (Jakob 6 Nov 2026): the small objects of a scene, drawn after the table and before the dealer's front pass
// (her arms and hands on the rail). A detail stands on the dealer plane, not the table, because it belongs to the film:
// the film's own shoe is keyed away and the hand goes down where the shoe stood. The markerbricka (Jakob 7 Nov 2026) is
// one too, so her arms come in front of it instead of being painted over by the table graphic; it is no part of the table
// standard (Jakob 7 Nov 2026: only the shoe is), but a scene that has one stays valid. A new kind of detail is one row here
// and, to be offered in Admin, its place in the film bank (registry.mjs, read through table-standard.mjs standardDetails).
// The order of the kinds is the draw order: the shoe stands over the tray's right end.
// Bakom dealern (Jakob 7 Nov 2026, v57): a row with behind: true stands between the table and the dealer, like the film's own
// shoe: her arm and hand pass in front of it and a card the game draws can come out of its mouth. The standard's shoe has it
// (registry.mjs); the compositor, the scene still and Admin draw it alike (compositor/geometry.js detailPasses). A row without
// it is drawn in front of her body as before, so a frozen package saved before v57 looks as it did.
export const DETAIL_KINDS = Object.freeze({ bricka: Object.freeze({ label: 'Markerbricka' }), sko: Object.freeze({ label: 'Sko' }) });
/** The rows in draw order (DETAIL_KINDS). */
export const detailsInDrawOrder = rows => [...rows].sort((a, b) => Object.keys(DETAIL_KINDS).indexOf(a.kind) - Object.keys(DETAIL_KINDS).indexOf(b.kind));
/** The material a composition's details use. */
export const detailAssetIds = composition => (composition?.details ?? []).map(row => row.assetId);
