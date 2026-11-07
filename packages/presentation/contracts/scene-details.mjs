// Detaljer (Jakob 6 Nov 2026): the small objects of a scene, drawn after the table and before the dealer's front pass
// (her arms and hands on the rail). A detail stands on the dealer plane, not the table, because it belongs to the film:
// the film's own shoe is keyed away and the hand goes down where the shoe stood. The markerbricka (Jakob 7 Nov 2026) is
// one too, so her arms come in front of it instead of being painted over by the table graphic. A new kind of detail is
// one row here and its place in the film bank (registry.mjs) or the table standard (table-standard.mjs standardDetails).
// The order of the kinds is the draw order: the shoe stands over the tray's right end.
export const DETAIL_KINDS = Object.freeze({ bricka: Object.freeze({ label: 'Markerbricka' }), sko: Object.freeze({ label: 'Sko' }) });
/** The rows in draw order (DETAIL_KINDS). */
export const detailsInDrawOrder = rows => [...rows].sort((a, b) => Object.keys(DETAIL_KINDS).indexOf(a.kind) - Object.keys(DETAIL_KINDS).indexOf(b.kind));
/** The material a composition's details use. */
export const detailAssetIds = composition => (composition?.details ?? []).map(row => row.assetId);
