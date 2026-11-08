// Bordets V3-manifest och placering (inga filer, inget nät): bord A:s placering flyttad så att dealerplanets rad 737 möter
// J3-konturen i mittkolumnen, giltig V3 med placeringen för Standard 2, och spelets standardväg (applyTableStandard) tar den.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEDIA_STANDARD_V3, checkMediaStandardV3, tablePlacementFor, validateMediaStandardV3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { TABLE_STANDARD, applyTableStandard, tableContourFor } from '../../../packages/presentation/contracts/table-standard.mjs';
import { dealerLayering } from '../../../packages/presentation/contracts/composition-settings.mjs';
import { J3_PLACEMENT } from '../../../apps/admin/test/fixtures/table-standard-manifests.mjs';
import { FILMBANK, passaPlacering } from '../lib/manifest.mjs';
import { glapp } from '../lib/kontroll.mjs';
import { BORD, PLATTA, alfaMask, bordIPlatta, registrera, silhuett } from '../lib/bord.mjs';

const { placement, flytt, glapp: efter } = passaPlacering(J3_PLACEMENT, { tableSize: BORD, measuredAt: '2026-11-07', note: 'Prov.' });

test('placeringen flyttar bara dealerns y, och glappet blir 0 i båda layouterna', () => {
  assert.equal(placement.filmBank, FILMBANK);
  assert.equal(placement.method, 'förslag');
  for (const layout of ['desktop', 'mobile']) {
    assert.ok(Math.abs(efter[layout]) < .01, `${layout} ${efter[layout]}`);
    assert.deepEqual(placement[layout].table, J3_PLACEMENT[layout].table);
    assert.equal(placement[layout].dealer.scale, J3_PLACEMENT[layout].dealer.scale);
    const g = glapp({ contour: TABLE_STANDARD.contour, placement, layout, tableSize: BORD });
    assert.ok(Math.abs(g.glappPx) < .01);
  }
  // Bord A:s uppmätta placering har kroppens nederkant 4,6 px (dator) och 18,5 px (mobil) under konturen.
  assert.ok(Math.abs(flytt.desktop + 4.58) < .05 && Math.abs(flytt.mobile + 18.46) < .05, JSON.stringify(flytt));
});

test('manifestet är giltigt V3 med placeringen för Standard 2 som förslag', () => {
  const manifest = validateMediaStandardV3({ schemaVersion: 1, standard: { ...MEDIA_STANDARD_V3 }, kind: 'table',
    assetVersion: 'svarta-bordet-j3-000000000000-standard-2', sha256: '0'.repeat(64), size: 2_000_000, contentType: 'image/png', width: 2048, height: 928,
    binding: { sceneCanvas: { width: 1920, height: 1080 } }, provenance: { recipeId: 'miljo-v6-svarta-bordet', recipeVersion: 1, sourceSha256: '1'.repeat(64) },
    placements: [placement] });
  const measured = { sha256: manifest.sha256, size: manifest.size, contentType: 'image/png', width: 2048, height: 928 };
  const report = checkMediaStandardV3(manifest, measured, { filmBank: FILMBANK, filmBankLabel: 'Standard 2' });
  assert.equal(report.checks.find(row => row.id === 'placement').status, 'unverified');
  assert.ok(report.checks.filter(row => ['sha256', 'size', 'contentType', 'width', 'height'].includes(row.id)).every(row => row.status === 'passed'));
  assert.deepEqual(tablePlacementFor(manifest, FILMBANK), placement);
  // En kontur på toppnivå är inte V3: den hör till scenens blackjackTables-rad.
  assert.throws(() => validateMediaStandardV3({ ...manifest, contour: TABLE_STANDARD.contour }));
});

test('scenens rad får J3-konturen och dealern delas längs den', () => {
  const contour = tableContourFor({ width: 2048, height: 928 });
  const tableId = '11111111-1111-4111-8111-111111111111';
  const composition = applyTableStandard(undefined, { tableId, placement, contour }, { dealerSplit: true });
  assert.deepEqual(composition.desktop.dealer, placement.desktop.dealer);
  assert.deepEqual(composition.blackjackTables[0].contour, contour);
  assert.equal(dealerLayering(composition, tableId).tableContour.length, contour.length);
});

test('registreringen hittar en förskjuten och skalad silhuett', () => {
  // Ett litet "bord A": en halvellips med alfa, och en platta där samma form står 6 px höger, 3 px ned och 1 % större.
  const W = 400, H = 180, alfa = { width: W, height: H, data: Buffer.alloc(W * H * 4) };
  const inside = (x, y) => ((x - 200) / 180) ** 2 + ((y - 40) / 120) ** 2 <= 1 && y >= 40;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x, y)) alfa.data[(y * W + x) * 4 + 3] = 255;
  const [pw, ph] = [520, 200], start = bordIPlatta(pw, ph), s = start[2] / W;
  const platta = { width: pw, height: ph, data: Buffer.alloc(pw * ph * 4) };
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const inne = inside((x - start[0] - 6) / (s * 1.01), (y - 3) / (s * 1.01)), i = (y * pw + x) * 4;
    for (let c = 0; c < 3; c++) platta.data[i + c] = inne ? 20 : PLATTA[c];
    platta.data[i + 3] = 255;
  }
  const fit = registrera(alfaMask(alfa), silhuett(platta), start, { steg: 2 });
  assert.ok(fit.iou > .97, `iou ${fit.iou}`);
  assert.ok(Math.abs(fit.tx - start[0] - 6) <= 2 && Math.abs(fit.ty - 3) <= 2, JSON.stringify(fit));
});
