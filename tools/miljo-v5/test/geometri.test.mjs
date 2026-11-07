// Miljö v5: geometrin utan webbläsare. Kameran, relingens kontur, dealerplanets placering och manifestet, prövade mot
// spelets egna läsare (compositor, geometry.js, composition-settings, table-standard, media-standard-v3).
import assert from 'node:assert/strict';
import test from 'node:test';
import { BAND, LANDINGS, PLANE, RAIL_Z, TABLE, camera, dealerPlacement, desktopDealer, desktopTable, fitDealerPlacement, landingsOnFelt, landingsVisible, mobileFromDesktop, onHeight, outlinePoints, project, railEnvelope, rowAt } from '../lib/geometri.mjs';
import { FILM_BANKS, placementFor, printShapes, strictV3, tableContour, tableManifest } from '../lib/placering.mjs';
import { splitBodyAlpha } from '../lib/kontroll.mjs';
import { cycles } from '../web/effekter.mjs';
import { contourOnDealer, contourRow, splitBodyAlpha as gameSplitBodyAlpha } from '../../../packages/presentation/compositor/compositor.js';
import { stageGeometry, tableRect } from '../../../packages/presentation/compositor/geometry.js';
import { defaultCompositionSettings, validateCompositionSettings } from '../../../packages/presentation/contracts/composition-settings.mjs';
import { validateMediaStandardV3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { applyTableStandard } from '../../../packages/presentation/contracts/table-standard.mjs';

const cam = camera();
const close = (a, b, eps, message) => assert.ok(Math.abs(a - b) <= eps, `${message ?? ''} ${a} ≠ ${b} (±${eps})`);
// En bordsrektangel i bandet som omsluter bordet (render.mjs mäter den på bilden; här räcker en som rymmer relingen).
const TABLE_RECT = [383.5, 384, 1152.5, 423];

test('bordets mått: 297,0 × 141,8 cm med läderkantens avfasning, rak sida mot dealern', () => {
  const ring = outlinePoints(TABLE.rail.outer, 200), xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
  close(Math.max(...xs) - Math.min(...xs) + 2 * TABLE.rail.bevel, 2.970, .005, 'bredd');
  close(Math.max(...zs) - Math.min(...zs) + 2 * TABLE.rail.bevel, 1.418, .005, 'djup');
  close(TABLE.rail.y + TABLE.rail.bevel, TABLE.railTop, 1e-9, 'läderkantens topp');
  close(TABLE.felt.y + TABLE.felt.bevel, TABLE.feltTop, 1e-9, 'filtens topp');
  assert.ok(zs.filter(z => Math.abs(z - RAIL_Z) < 1e-9).length > 10, 'raka sidan ligger på z = RAIL_Z');
});

test('den neutrala kameran: 48° vertikalt över bandet, 3 m från scenens mitt, lookAt i bandets mitt', () => {
  close(cam.fovDeg, 48, 1e-9); close(cam.focal, 540 / Math.tan(24 * Math.PI / 180), 1e-9);
  close(Math.hypot(cam.eye[0], cam.eye[2]), 2.98, 1e-9); close(cam.eye[1], 1.48, 1e-12);
  const center = project(cam, [0, .55, .05]); close(center.x, BAND.width / 2, 1e-9); close(center.y, BAND.height / 2, 1e-9);
  // Kända punkter fram och tillbaka: bandets px → filten → samma px.
  for (const p of [[0, TABLE.feltTop, 0], [1.1, TABLE.feltTop, .4], [-.7, TABLE.feltTop, -.3]]) {
    const q = project(cam, p), back = onHeight(cam, q.x, q.y, TABLE.feltTop);
    for (let i = 0; i < 3; i++) close(back[i], p[i], 1e-9);
  }
  // Zoom 200 % halverar synfältets tangent; orbit flyttar ögat runt mitten men behåller radien.
  close(camera({ zoom: 200 }).focal, 2 * cam.focal, 1e-9);
  const orbited = camera({ orbit: 30 }); close(Math.hypot(orbited.eye[0], orbited.eye[2] - .08), 2.9, 1e-9);
});

test('konturen: en sammanhängande polyline över bordets bredd, högst 16 punkter, inom 1,5 px från relingen', () => {
  const envelope = railEnvelope(cam), contour = tableContour(cam, TABLE_RECT);
  assert.ok(contour.fractions.length >= 2 && contour.fractions.length <= 16);
  contour.fractions.forEach(([x, y], i) => { assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1); if (i) assert.ok(x > contour.fractions[i - 1][0]); });
  close(contour.points[0][0], envelope[0][0], 1e-9); close(contour.points.at(-1)[0], envelope.at(-1)[0], 1e-9);
  assert.ok(contour.errorPx <= 1.5, `konturens fel ${contour.errorPx}`);
  // Raka sidan är vågrät i mitten och ligger på relingens överkant mitt bakom bordet.
  close(rowAt(contour.points, 960), project(cam, [0, TABLE.railTop, RAIL_Z]).y, .5);
  // Spelets läsare tar konturen på en blackjackTables-rad.
  const row = { tableId: '00000000-0000-4000-8000-000000000001', desktop: { cardWidth: .03, dealer: { x: .5, y: .3 }, seats: Array.from({ length: 7 }, () => ({ card: { x: .5, y: .5 }, bet: { x: .5, y: .6 } })) } };
  row.mobile = structuredClone(row.desktop); row.contour = contour.fractions;
  validateCompositionSettings({ ...defaultCompositionSettings(), blackjackTables: [row] });
});

test('placeringen: rad 737 på relingens överkant i dealerns mittkolumn, också genom spelets compositor', () => {
  const place = dealerPlacement(cam, { fingertipRow: 839 });
  close(place.rect[1] + PLANE.railRow * place.k, project(cam, [0, TABLE.railTop, RAIL_Z]).y, 1e-9, 'rad 737');
  close(place.rect[1] + 839 * place.k, project(cam, [0, TABLE.handHeight, -.2]).y, 1e-9, 'fingertoppar');
  const dealer = desktopDealer(place.rect), st = stageGeometry({ layout: 'desktop', stage: { desktop: dealer, mobile: { scale: 1, x: 0, y: 0 } } });
  close(st.x, place.rect[0], 1e-3); close(st.y, place.rect[1], 1e-3); close(1080 * st.s, place.rect[2], 1e-3);
  const contour = tableContour(cam, TABLE_RECT), t = desktopTable(TABLE_RECT);
  const rect = tableRect({ tablePlacement: t }, { width: TABLE_RECT[2] * 2, height: TABLE_RECT[3] * 2 }, { dims: [BAND.width, BAND.height], x: 0, y: 0, s: 1 });
  for (let i = 0; i < 4; i++) close(rect[i], TABLE_RECT[i], 1e-3, 'bordets rektangel');
  const onDealer = contourOnDealer(contour.fractions, rect, [st.x, st.y, 1080 * st.s, 1920 * st.s]);
  close(contourRow(onDealer, .5) * PLANE.height, PLANE.railRow, 2 / place.k, 'splitten mot rad 737 (inom 2 bandpx)');
});

test('landningarna: alla sju platser och dealerns kort syns på filten efter anpassningen, närmast receptets handdjup', () => {
  const place = fitDealerPlacement(cam, { fingertipRow: 839, handDepth: -.2 });
  assert.ok(place.handDepth <= -.2 && place.handDepth > RAIL_Z);
  const visible = landingsVisible(cam, place.rect), onFelt = landingsOnFelt(cam, place.rect);
  for (const id of Object.keys(LANDINGS.positions)) { assert.ok(visible[id].visible, `plats ${id}`); assert.ok(onFelt[id].onFelt, `plats ${id} på filten`); }
  // Ett hundradels meter närmare spelarna syns inte längre alla (anpassningen är den minsta som räcker).
  if (place.fitted) assert.ok(!Object.values(landingsVisible(cam, dealerPlacement(cam, { fingertipRow: 839, handDepth: place.handDepth + .01 }).rect)).every(v => v.visible));
  // Platserna ligger symmetriskt kring mitten, plats 4 mitt framför dealern.
  close(onFelt['4'].world[0], 0, 1e-6); close(onFelt['1'].world[0], -onFelt['7'].world[0], 1e-6);
  // Trycket: en ring per plats och en ram för dealerns kort, alla på filten.
  const print = printShapes(cam, place.rect);
  assert.equal(print.shapes.length, 8);
});

test('mobilen härleds så att dealern och bordet behåller sitt inbördes läge', () => {
  const place = fitDealerPlacement(cam, { fingertipRow: 839 }), mobile = mobileFromDesktop(place.rect, TABLE_RECT);
  const media = { width: 2305, height: 846 }, dims = [1080, 1920];
  const st = stageGeometry({ layout: 'mobile', stage: { desktop: desktopDealer(place.rect), mobile: mobile.dealer } });
  const rect = tableRect({ tablePlacement: mobile.table }, media, { dims, x: 0, y: 0, s: 1 });
  // Bordets övre vänstra hörn i dealerplanets px: samma i båda layouterna.
  const k = place.rect[2] / PLANE.width;
  close((rect[0] - st.x) / st.s, (TABLE_RECT[0] - place.rect[0]) / k, .05); close((rect[1] - st.y) / st.s, (TABLE_RECT[1] - place.rect[1]) / k, .05);
  close(rect[2] / st.s, TABLE_RECT[2] / k, .05);
});

test('manifestet: V3 med placeringar för Standard 2 och PAOW, konturen läggs på av Admins table-standard', () => {
  const place = fitDealerPlacement(cam, { fingertipRow: 839 }), contour = tableContour(cam, TABLE_RECT, { liftPx: 1 });
  const placements = Object.values(FILM_BANKS).map(bank => placementFor(bank, { cam, dealerRect: place.rect, tableRectPx: TABLE_RECT, contour, measuredAt: '2026-11-07', note: 'Prov.' }));
  const manifest = tableManifest({ id: 'prov', recipeVersion: 1, bytes: { sha256: 'a'.repeat(64), size: 1000, width: 2305, height: 846 }, placements, contour: contour.fractions });
  assert.throws(() => validateMediaStandardV3(manifest), 'konturen är en nyckel utanför V3 (avvikelse)');
  const strict = validateMediaStandardV3(strictV3(manifest));
  assert.deepEqual(strict.placements.map(p => p.filmBank), ['kevin-astrid2-99d6447b', 'kevin-paow-c7138759']);
  for (const placement of placements) {
    assert.equal(placement.method, 'förslag'); assert.equal(placement.geometry.desktop.seats.length, 7); assert.equal(placement.geometry.mobile.seats.length, 7);
    assert.equal(placement.geometry.desktop.autoScale.adjust, undefined, 'ingen spread: korten vilar i det tryckta');
    const applied = applyTableStandard({ ...defaultCompositionSettings(), tableFront: false }, { tableId: '00000000-0000-4000-8000-000000000000', placement, contour: contour.fractions }, { dealerSplit: true });
    assert.deepEqual(applied.blackjackTables[0].contour, contour.fractions);
    close(applied.dealerSplit.y, PLANE.railRow / PLANE.height, 1e-6);
  }
  // Platsernas kort i bordsbildens bråk är bankens landningar genom dealerplanet.
  const k = place.rect[2] / PLANE.width, [cx, cy] = LANDINGS.positions['4'], seat = placements[0].geometry.desktop.seats[3].card;
  close(TABLE_RECT[0] + seat.x * TABLE_RECT[2], place.rect[0] + cx * k, .01); close(TABLE_RECT[1] + seat.y * TABLE_RECT[3], place.rect[1] + cy * k, .01);
});

test('kontrollbildens split följer spelets: kropp och händer täcker tillsammans exakt nyckelns alfa', () => {
  for (const [a, h] of [[1, .3], [.6, .5], [.9, .99], [.2, 0]]) close(splitBodyAlpha(a, h), gameSplitBodyAlpha(a, h), 1e-12);
});

test('effektloopen: hela varv per loop, minst ett när lagret rör sig', () => {
  assert.equal(cycles(0, 2), 0); assert.equal(cycles(45, 2), 1); assert.equal(cycles(100, 2), 2); assert.equal(cycles(200, 1), 2);
  for (const s of [10, 45, 70, 140]) assert.ok(Number.isInteger(cycles(s, 1.3)));
});
