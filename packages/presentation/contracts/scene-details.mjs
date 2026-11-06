// Detaljer (Jakob 6 Nov 2026): the small objects of a scene, drawn between the table and the dealer's hands. A detail
// stands on the dealer plane, not the table, because it belongs to the film: the film's own shoe is keyed away and the
// hand goes down where the shoe stood. A new kind of detail is one row here and its place in the film bank (registry.mjs).
export const DETAIL_KINDS = Object.freeze({ sko: Object.freeze({ label: 'Sko' }) });
/** The material a composition's details use. */
export const detailAssetIds = composition => (composition?.details ?? []).map(row => row.assetId);
