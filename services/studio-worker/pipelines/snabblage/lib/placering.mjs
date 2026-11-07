// Steg 6: placering-v3.json i robotens v2-format (robot/placering-v3.json). Bordet är filmbankens Standardbord (steget
// bord) och placeringen är exakt dess: bild-V3-manifestets placering för PAOW-banken (tablePlacementFor), lagd på miljön
// som Admin gör det (table-standard.mjs applyTableStandard, med kontaktraden dealerSplit). Stolen placeras så att ryggens
// övre del står mitt bakom dealern, och V3-manifesten får bindningar (placements).
// Kontrollen räknar avvikelsen mellan blackjackTables-ankarna och dealerns landningar, vilokort på filten, handpixlar på
// filten och kontaktraden mot dealerns midja. Grundloopens lodräta rest mot filmbanken bärs av dealerns ram i leveransen
// (passningen); här står också vilken miljöplacering samma rest skulle ge (placeringMedRest), för en dealer utan ram.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { alfaMask, decode, nyckelAlfa } from './matning.mjs';
import { filmbankProfil } from './bord.mjs';
import { placeringMedRest } from './inramning.mjs';
import { clone, layout, r1, r2, r6, readJson, setStep, writeJson } from './util.mjs';

export const PAOW = { positions: { 1: { cx: 110, cy: 1025 }, 2: { cx: 253, cy: 1075 }, 3: { cx: 396, cy: 1105 }, 4: { cx: 540, cy: 1115 }, 5: { cx: 684, cy: 1105 }, 6: { cx: 827, cy: 1075 }, 7: { cx: 970, cy: 1025 }, dealer: { cx: 540, cy: 895 } }, card: { width: 78, height: 106 } };
const IDS = { table: 'ERSATT-MED-BORDETS-MATERIAL-ID', bg: 'ERSATT-MED-BAKGRUNDENS-MATERIAL-ID', chair: 'ERSATT-MED-STOLENS-MATERIAL-ID', calibration: 'ERSATT-MED-DEALERNS-PROFIL-ID' };
const ZERO = '00000000-0000-0000-0000-000000000000';
// Bordsstandarden: sju platser i båda layouterna, även mobilen (table-standard.mjs).
const SEATS = ['1', '2', '3', '4', '5', '6', '7'], REST_H = 65, IDENTITY = { scale: 1, x: 0, y: 0 };

/** Stolens layout ur bilden: bredd 0,36 av scenen, ryggens övre del centrerad på x 960, alfans nederkant på y 0,92 (som S-N4). */
export async function stolLayout(ctx, file) {
  const img = await decode(ctx, file), { m, box } = alfaMask(img);
  const top = box[1], h = box[3] - box[1];
  let s = 0, c = 0; for (let y = top; y < top + 0.2 * h; y++) for (let x = 0; x < img.w; x++) if (m[y * img.w + x]) { s += x; c++; }
  const ub = s / c, scale = 0.36 * 1920 / img.w;
  const left = 960 - ub * scale, topPx = 0.92 * 1080 - box[3] * scale;
  const desktop = { x: r6((left + img.w * scale / 2) / 1920), y: r6((topPx + img.h * scale) / 1080), width: 0.36 };
  const mobile = { x: r6((desktop.x * 1920 - 656.25) / 0.5625 / 1080), y: desktop.y, width: r6(0.36 * 1920 / 0.5625 / 1080) };
  const rect = [left, topPx, img.w * scale, img.h * scale];
  return { desktop, mobile, media: { width: img.w, height: img.h }, rect, transform: [r6(scale), 0, 0, r6(scale), r6(left), r6(topPx)], ryggOverkantY: Math.round(topPx + box[1] * scale) };
}

export async function placering(ctx, { plan }) {
  const L = layout(ctx), n = ctx.namn, repo = ctx.roots.repo, FILMBANK = filmbankProfil(plan);
  const imp = p => import(pathToFileURL(join(repo, p)).href);
  const { stageGeometry, tableRect } = await imp('packages/presentation/compositor/geometry.js');
  const { defaultCompositionSettings, validateCompositionSettings } = await imp('packages/presentation/contracts/composition-settings.mjs');
  const { tablePlacementFor, validateMediaStandardV3 } = await imp('packages/presentation/contracts/media-standard-v3.mjs');
  const { applyTableStandard, standardDetails, tableContourFor } = await imp('packages/presentation/contracts/table-standard.mjs');
  const { validateStudioFraming } = await imp('apps/admin/lib/dealers/dealer-studio-versions.mjs');
  const files = { bg: join(L.bakgrund, 'bakgrund.png'), table: join(L.bord, 'bord.png'), chair: join(L.stol, 'stol-alfa.png') };
  for (const [k, f] of Object.entries(files)) if (!existsSync(f) || !existsSync(`${f}.v3.json`)) throw new Error(`placering: ${k} saknas (${f}); kör stegen före`);
  const MAN = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([k, f]) => [k, validateMediaStandardV3(await readJson(`${f}.v3.json`))])));
  const placement = tablePlacementFor(MAN.table, FILMBANK);
  if (!placement) throw new Error(`placering: bordets V3-manifest har ingen placering för ${FILMBANK} (kör steget bord)`);
  // Dealerns landningar: den filmade profilen när dealern finns, annars PAOW:s (fabriksdealrar ärver dem exakt).
  const profFile = join(L.dealer, 'filmed_profile.json');
  const prof = existsSync(profFile) ? await readJson(profFile) : null;
  const POS = prof?.positions ?? PAOW.positions, CARD = prof?.card ?? PAOW.card;
  const delsteg = await readJson(join(L.dealerSteg, 'delsteg.json'), {});
  const kropp = delsteg.kropp ?? null, rest = delsteg.grundloop?.rest ?? null;
  const vilaPng = existsSync(join(L.dealer, 'generated', 'pose', `${n}_vila.png`)) ? join(L.dealer, 'generated', 'pose', `${n}_vila.png`) : join(ctx.roots.nyDealer, 'vera', 'generated', 'pose', 'vera_vila.png');

  // Miljön som Admin lägger Standardbordet på den: dealer- och bordsplan, blackjackTables-raden med sju platser i båda
  // layouterna och bordets kontur (J3-bordet, 2048 × 928), och kontaktraden.
  const contour = tableContourFor(MAN.table);
  const applied = applyTableStandard({ ...defaultCompositionSettings(), tableFront: false }, { tableId: ZERO, placement, ...(contour ? { contour } : {}) }, { dealerSplit: true });
  const composition = { ...clone(applied), blackjackTables: applied.blackjackTables.map(row => ({ ...clone(row), tableId: IDS.table })) };
  for (const l of ['desktop', 'mobile']) composition[l].background = { ...IDENTITY };
  validateCompositionSettings({ ...composition, blackjackTables: applied.blackjackTables });
  const media = { width: MAN.table.width, height: MAN.table.height };
  const dims = l => (l === 'mobile' ? [1080, 1920] : [1920, 1080]);
  const geo = l => {
    const st = stageGeometry({ layout: l, stage: { desktop: composition.desktop.dealer, mobile: composition.mobile.dealer } });
    const rect = tableRect({ tablePlacement: composition[l].table }, media, { dims: dims(l), x: 0, y: 0, s: 1 });
    return { st, rect, contact: Number.isFinite(placement.contactY) ? rect[1] + placement.contactY * rect[3] : null,
      split: composition.dealerSplit ? st.y + composition.dealerSplit.y * 1920 * st.s : null, waist: kropp ? st.y + (kropp.waistY - 3) * st.s : null };
  };
  const c = { desktop: geo('desktop'), mobile: geo('mobile') };
  const land = (cc, id) => ({ x: cc.st.x + POS[id].cx * cc.st.s, y: cc.st.y + POS[id].cy * cc.st.s });
  const row0 = composition.blackjackTables[0];
  const dev = (l, ids) => { const g = row0[l], cc = c[l];
    const out = ids.map((id, i) => { const p = land(cc, id), a = { x: cc.rect[0] + g.seats[i].card.x * cc.rect[2], y: cc.rect[1] + g.seats[i].card.y * cc.rect[3] }; return { plats: Number(id), px: r2(Math.hypot(a.x - p.x, a.y - p.y)) }; });
    const p = land(cc, 'dealer'), a = { x: cc.rect[0] + g.dealer.x * cc.rect[2], y: cc.rect[1] + g.dealer.y * cc.rect[3] }; out.push({ plats: 'dealer', px: r2(Math.hypot(a.x - p.x, a.y - p.y)) }); return out; };
  // Filt = bordsbildens pixlar som inte är trä, läder eller bricka: mätt som filtens färg under mittplatsens kort.
  const tbl = await decode(ctx, files.table, { width: media.width, height: media.height });
  const mitt = row0.desktop.seats[Math.floor(row0.desktop.seats.length / 2)].card;
  const felt = tbl.at(mitt.x * media.width, mitt.y * media.height);
  const isFelt = p => p && felt && p[3] > 200 && Math.abs(p[0] - felt[0]) + Math.abs(p[1] - felt[1]) + Math.abs(p[2] - felt[2]) < 60;
  const toTable = (rect, p) => ({ u: (p.x - rect[0]) / rect[2] * media.width, v: (p.y - rect[1]) / rect[3] * media.height });
  const onFelt = (cc, cx, cy, w, h) => { for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) { const t = toTable(cc.rect, { x: cx - w / 2 + w * i / 8, y: cy - h / 2 + h * k / 8 }); if (!isFelt(tbl.at(t.u, t.v))) return false; } return true; };
  const cards = l => [...SEATS, 'dealer'].map(id => { const p = land(c[l], id); return { plats: id, vilokortPaFilt: onFelt(c[l], p.x, p.y, CARD.width * c[l].st.s, REST_H * c[l].st.s) }; });
  const vila = await decode(ctx, vilaPng, { width: 1080, height: 1920 });
  const waistFilm = kropp?.waistY ?? 739;
  const hands = l => { let f = 0, b = 0, o = 0; const cc = c[l];
    for (let y = waistFilm - 3; y < waistFilm + 160; y += 2) for (let x = 0; x < 756; x += 2) { const p = vila.at(x, y); if (!p || nyckelAlfa(p) < 0.5) continue;
      const t = toTable(cc.rect, { x: cc.st.x + x * cc.st.s, y: cc.st.y + y * cc.st.s }), q = tbl.at(t.u, t.v); if (isFelt(q)) f++; else if (q && q[3] > 200) b++; else o++; }
    const tot = f + b + o || 1; return { pixlar: tot, paFiltPct: r1(100 * f / tot), paBrickaEllerKantPct: r1(100 * b / tot), utanforPct: r1(100 * o / tot) }; };

  const chair = await stolLayout(ctx, files.chair);
  const framing = validateStudioFraming({ fit: 'contain', zoom: 1, x: 0, y: 0 });
  const manifest = (base, binding) => { const m = clone(base); m.binding = { sceneCanvas: { width: 1920, height: 1080 }, ...binding }; return validateMediaStandardV3(m); };
  const tableBinding = { tableId: IDS.table, calibrationId: prof?.id ?? IDS.calibration, transform: [1, 0, 0, 1, 0, 0] };
  const chairBinding = { tableId: IDS.table, calibrationId: prof?.id ?? IDS.calibration, transform: chair.transform };
  const harRest = Number.isFinite(rest) && rest !== 0;
  const v = {
    default: true, label: `${plan.indata.etikett} · snabbläget (Standardbordet ${MAN.table.assetVersion})`,
    composition, blackjackTablesRad: row0,
    studioVersion: {
      body: { title: `${plan.indata.etikett} · snabbläget`, description: `Placering ur snabbläget: Standardbordet ${MAN.table.assetVersion} med dess placering för ${FILMBANK}, framing identitet, stolen bakom dealern, bakgrunden {1,0,0}.`,
        framing, backgroundId: IDS.bg, tableId: IDS.table, chairId: IDS.chair,
        manifests: { background: manifest(MAN.bg, {}), table: manifest(MAN.table, tableBinding), chair: manifest(MAN.chair, chairBinding) } },
      bindings: { chair: { sceneCanvas: { width: 1920, height: 1080 }, ...chairBinding }, table: { sceneCanvas: { width: 1920, height: 1080 }, ...tableBinding }, background: { sceneCanvas: { width: 1920, height: 1080 } } },
    },
    berakning: Object.fromEntries(['desktop', 'mobile'].map(l => [l, { tableRectPx: c[l].rect.map(r2), kontaktradPx: c[l].contact === null ? null : r2(c[l].contact),
      delningPx: c[l].split === null ? null : r2(c[l].split), midjaPx: c[l].waist === null ? null : r2(c[l].waist),
      kontaktfelPx: c[l].waist === null || c[l].contact === null ? null : r2(c[l].contact - c[l].waist) }])),
    verifiering: { hander: { desktop: hands('desktop'), mobile: hands('mobile'), kalla: vilaPng }, vilokortPaFilt: { desktop: cards('desktop'), mobile: cards('mobile') } },
    avvikelse: { enhet: 'scenpx: ankaret i blackjackTables minus dealerns landning via dealerplanet', desktop: dev('desktop', SEATS), mobile: dev('mobile', SEATS) },
    // Detaljernas platser på dealerplanet (skon, bordsstandardens enda detalj sedan 7 nov 2026; ingen markerbricka; skon bakom
    // dealern, behind: true): miljön får dem när materialet i rollen Detalj är valt i Admin.
    detaljer: standardDetails(FILMBANK),
    lodratRest: { kallpx: rest, bars: 'dealerns ram (grundloopens passning i leveransen)', iMiljon: harRest ? placeringMedRest(placement, rest) : null },
  };
  const out = {
    schema: 'robot-placering-v3/2', version: 2, miljo: `snabbläget ${n}`, generatedAt: new Date().toISOString(),
    ...(prof ? { dealer: n, filmedProfile: prof.id } : {}),
    dealers: { geometri: 'PAOW (paow-gron-filt-v1): positions och kort 78x106, desamma för alla Dealer Factory-dealrar', profiler: { [n]: prof?.id ?? 'ännu inte levererad (samma PAOW-landningar)' } },
    readme: [
      'Skrivet av snabbläget (services/studio-worker/pipelines/snabblage/lib/placering.mjs), samma format som robot/placering-v3.json. Använd med robot-import.mjs --source <namn> (filen läses som <källa>/placering-v3.json).',
      `composition = Standardbordets placering för ${FILMBANK} ur bildens V3-manifest (${MAN.table.assetVersion}), lagd med table-standard.mjs applyTableStandard (dealerSplit med), validerad med validateCompositionSettings.`,
      'studioVersion.body = underlag för POST /api/forge/<dealer>/studio. Lägg till requestId och expectedRevision och ersätt ERSATT-MED-… med materialens id.',
      'variants.snabblage.lodratRest: grundloopens rest mot filmbankens bordskant (källpixlar) och samma rest som miljöplacering, för en dealer vars ram inte bär den.',
    ],
    variants: { snabblage: v },
    chair: { media: { file: `material/snabblage-${n}/stol-alfa.png`, sha256: MAN.chair.sha256, width: chair.media.width, height: chair.media.height }, studioLayout: chair.desktop, studioLayoutMobile: chair.mobile, sceneRectPx: chair.rect.map(r6), transform: chair.transform, ryggOverkantY: chair.ryggOverkantY,
      formel: 'bredd 0,36 · 1920; ryggens övre 20 % centrerad på x 960; alfans nederkant på y 0,92 · 1080.' },
    background: { file: `material/snabblage-${n}/bakgrund.png`, sha256: MAN.bg.sha256, width: 1920, height: 1080, assetVersion: MAN.bg.assetVersion, composition: { desktop: { ...IDENTITY }, mobile: { ...IDENTITY } } },
    ...(composition.dealerSplit ? { dealerSplit: { ...composition.dealerSplit, filmPx: r1(composition.dealerSplit.y * 1920), not: 'i composition (Standardbordets placering)' } } : {}),
    bord: { sha256: MAN.table.sha256, assetVersion: MAN.table.assetVersion, placering: { measuredAt: placement.measuredAt, method: placement.method, contactY: placement.contactY ?? null } },
  };
  await writeJson(join(L.dealer, 'placering-v3.json'), out);
  const kontroll = { maxAvvikelsePx: Math.max(...v.avvikelse.desktop.map(r => r.px), ...v.avvikelse.mobile.map(r => r.px)), kort: [...v.verifiering.vilokortPaFilt.desktop, ...v.verifiering.vilokortPaFilt.mobile].every(r => r.vilokortPaFilt),
    hander: v.verifiering.hander, kontakt: v.berakning, lodratRest: v.lodratRest, stol: chair };
  await writeJson(join(L.placering, 'kontroll.json'), kontroll);
  ctx.log(`placering: ${MAN.table.assetVersion}, max avvikelse ${kontroll.maxAvvikelsePx} px, vilokort på filten ${kontroll.kort}${harRest ? `, lodrät rest ${rest} px (bärs av dealerns ram)` : ''}`);
  return setStep(ctx, 'placering', { status: 'klar', maxAvvikelsePx: kontroll.maxAvvikelsePx, kortPaFilt: kontroll.kort, dealerProfil: prof?.id ?? null, bord: MAN.table.assetVersion });
}
