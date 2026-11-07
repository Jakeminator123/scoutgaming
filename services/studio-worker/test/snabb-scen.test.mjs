// Steg 7 (scen.mjs): videostudions bordsfil för Bordsstandardens bord (J3, bord A) ur stegets placering, inte mallen för
// bord-3d-v2. Ankarna, planet och kontaktraden ska vara exakt de som Admin lägger på miljön.
import test from 'node:test';
import assert from 'node:assert/strict';
import { standardbordsfil } from '../pipelines/snabblage/lib/scen.mjs';
import { applyTableStandard, TABLE_STANDARD, tableContourFor } from '../../../packages/presentation/contracts/table-standard.mjs';
import { defaultCompositionSettings } from '../../../packages/presentation/contracts/composition-settings.mjs';
import { stageGeometry, tableRect } from '../../../packages/presentation/compositor/geometry.js';
import { getTableGeometry } from '../../../apps/video-studio/lib/coordinates/table-geometry.mjs';
import { validateTable } from '../../../apps/video-studio/lib/coordinates/validate.mjs';
import { J3_PLACEMENT } from '../../../apps/studio/test/fixtures/table-standard-manifests.mjs';

const ID = '00000000-0000-0000-0000-000000000000', media = { width: 2048, height: 928 };
// Som steget placering skriver placering-v3.json: miljön med standarden och beräkningen av bordets rektangel och delningen.
function placering() {
  const composition = applyTableStandard({ ...defaultCompositionSettings(), tableFront: false }, { tableId: ID, placement: J3_PLACEMENT, contour: tableContourFor(media) }, { dealerSplit: true });
  const st = stageGeometry({ layout: 'desktop', stage: { desktop: composition.desktop.dealer, mobile: composition.mobile.dealer } });
  const rect = tableRect({ tablePlacement: composition.desktop.table }, media, { dims: [1920, 1080], x: 0, y: 0, s: 1 });
  return { variants: { snabblage: { composition, blackjackTablesRad: composition.blackjackTables[0],
    berakning: { desktop: { tableRectPx: rect, delningPx: st.y + composition.dealerSplit.y * 1920 * st.s } } } } };
}

test('steget scen bygger bordsfilen ur Bordsstandardens placering: plan, ankare, mobilens tre rutor, kontaktraden och dealerns plan', () => {
  const pl = placering(), row = pl.variants.snabblage.blackjackTablesRad, comp = pl.variants.snabblage.composition;
  const doc = standardbordsfil(pl, { id: 'kalle-bord-v1', label: 'Kalle · bord', media: { path: 'tables/kalle-bord-v1.png', sha256: 'a'.repeat(64), ...media }, origin: 'prov' });
  assert.doesNotThrow(() => validateTable({ ...doc }), 'videostudions validering');
  for (const layout of ['desktop', 'mobile']) {
    assert.deepEqual(doc.layouts[layout].placement, comp[layout].table, `${layout}: bordets plan`);
    assert.deepEqual(doc.dealerFit[layout], comp[layout].dealer, `${layout}: dealerns plan`);
    assert.equal(doc.layouts[layout].anchors.cardWidth, row[layout].cardWidth);
  }
  assert.deepEqual(doc.layouts.desktop.anchors.seats, row.desktop.seats, 'datorns sju');
  assert.deepEqual(doc.layouts.mobile.anchors.seats, TABLE_STANDARD.legacyMobileBoxes.map(i => row.mobile.seats[i]), 'mobilens tre (rutorna 3–5)');
  // Kontaktraden är delningen genom bordsbilden: i bordets bild, nära relingen vid midjan.
  const geo = getTableGeometry({ ...doc }, 'desktop'), split = pl.variants.snabblage.berakning.desktop.delningPx;
  assert.ok(Math.abs(geo.contactY - split) < 1e-3, `${geo.contactY} != ${split}`);
  assert.ok(doc.contactFraction > 0 && doc.contactFraction < .5);
  assert.equal(standardbordsfil({ variants: {} }, { id: 'x', media }), null, 'en äldre placering utan rad: mallen gäller');
});
