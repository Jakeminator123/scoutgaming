// Scenkontrollen (Jakob 7 nov 2026): scenens sida kontrollerar den sparade scenen så som spelet komponerar den, i tre
// fönster (dator 16:9, ett högt 4:3-fönster och mobil 390 × 844), och svarar "Inga fynd" eller en checklista på högst
// 15 punkter där högst tre är anmärkningar. Rätta gör bara de säkra rättningarna (standardbordet på sin uppmätta plats,
// eller bara platsen för ett bord med standardens mått, och skon på standardens plats bakom dealern) och rör bara fälten i
// SCENE_FIX_FIELDS. Varje körning blir en rad i
// scenloggen (scene-log-api.mjs). Rena funktioner: inga anrop, ingen modell. Bildfrågor har en krok (imageAnswers);
// Admin har ingen bildtolkning i dag (ai-background-api.mjs skickar referensbilder till bildgenerering, inte frågor).
import { sceneForComposition } from '../../../../packages/presentation/contracts/composition-settings.mjs';
import { framedBackground, railAt, railLine, sceneHeadroom, stageGeometry, tableRect } from '../../../../packages/presentation/compositor/geometry.js';
import { backgroundFollowsStandard } from '../../../../packages/presentation/contracts/appearance-options.mjs';
import { TABLE_STANDARD, followsStandardMeasures, standardDetails, tableContourFor, usesTableStandard } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { filmBankFor } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { studioRecordedSpeech } from '../../../../packages/presentation/contracts/studio-speech.mjs';
import { dealerClipFlow } from './dealer-clips.mjs';
import { withDetail, withTable } from './scene-edit.mjs';
import { SCENE_CHECK_LIMIT, SCENE_CHECK_REMARKS, SCENE_CHECK_VIEWS, SCENE_LOG_SCHEMA, validateSceneLogEntry } from './scene-log.mjs';

export { SCENE_CHECK_LIMIT, SCENE_CHECK_REMARKS, SCENE_CHECK_VIEWS, SCENE_LOG_LIMIT, SCENE_LOG_SCHEMA, SCENE_LOG_TRIGGERS, validateSceneLogEntry } from './scene-log.mjs';

const chosen = layer => layer?.default ?? layer?.allowed?.[0] ?? null;
const assetOf = (project, id, role) => id ? (project.layerAssets ?? []).find(row => row.id === id && row.role === role) ?? null : null;
const near = (a, b) => Math.abs(a - b) < 1e-3;

/** Högsta avstånd mellan relingens överkant och dealerns kontaktrad, som andel av dealerns höjd (standarden ligger på 1–2 %). */
export const RAIL_TOLERANCE = .025;
/** Fälten Rätta får ändra: bordets lager, kompositionen (bordets och dealerns plats, detaljerna) och renderaren. */
export const SCENE_FIX_FIELDS = Object.freeze(['layers.table', 'composition', 'renderer']);
// Anmärkningarna väljs i den här ordningen: det som syns mest i spelet först.
const PRIORITY = ['reling-hogt', 'reling-dator', 'reling-mobil', 'bord', 'plats', 'bakgrund', 'in-ut', 'vila', 'tal', 'sko', 'bricka', 'ram', 'tal-godkant', 'ton'];

/**
 * Relingen mot dealerns kontaktrad i ett fönster, med kompositörens geometri (geometry.js): bordets bortre reling
 * (bordets kontur, J3:s för ett 2048 × 928-bord) mitt för dealern mot hennes kontaktrad (dealerSplit, annars
 * standardens). gap: andel av dealerns höjd, positiv när kontaktraden ligger under relingens överkant. px: samma
 * avstånd i fönstrets pixlar. null när scenen saknar bord eller kontur. rect: kompositörens tableRect (utbytbar i prov).
 */
export function railMeasure(project, lane, view, { rect = tableRect } = {}) {
  const tableId = chosen(lane.layers.table), table = assetOf(project, tableId, 'table');
  if (!lane.composition || !table?.width || !table?.height) return null;
  const background = lane.layers.background?.mode === 'baked' ? null : assetOf(project, chosen(lane.layers.background), 'background');
  let scene;
  try { scene = sceneForComposition(lane.composition, view.layout, {}, {}, { tableId }); } catch { return null; }
  const contour = scene.tableContour ?? tableContourFor(table);
  if (!contour) return null;
  scene.headroom = sceneHeadroom(view.layout, view, background);
  const splitY = Number.isFinite(lane.composition.dealerSplit?.y) ? lane.composition.dealerSplit.y : TABLE_STANDARD.contactRow;
  const g = stageGeometry(scene), at = rect(scene, table, g), dealer = [g.x, g.y, 1080 * g.s, 1920 * g.s];
  const rail = railAt(railLine({ ...scene, tableContour: contour, splitY }, at, dealer, at), dealer[0] + dealer[2] / 2);
  const contact = dealer[1] + splitY * dealer[3], gap = (contact - rail) / dealer[3];
  // Spelbilden passar in scenen (band och huvudrum) i fönstret; ett bredare fönster får svarta kanter.
  const scale = Math.min(view.width / g.dims[0], view.height / g.dims[1]);
  return { gap, px: Math.round((contact - rail) * scale), headroom: scene.headroom };
}

/** Dealerns ljus mot scenens (tillfällig mätning tills scentonen på jakob/claude-dealerton-1107 finns i main): ljuset dealern
 * borde ha är scenens gånger NEUTRAL; spelet drar henne högst 15 %, så mer än 50 % ifrån är en anmärkning. */
export const TONE_CHECK = Object.freeze({ neutral: 2.2, limit: 1.5, temporary: true });
export function toneGap(tone) {
  const scene = tone?.scene?.light, dealer = tone?.dealer?.light;
  if (!(scene > 0) || !(dealer > 0)) return null;
  const want = scene * TONE_CHECK.neutral / dealer;
  return { want, ok: Math.abs(Math.log(want)) <= Math.log(TONE_CHECK.limit), darker: want < 1 };
}
/** Medelljuset (Rec. 709) i RGBA-bytes, inom region (andelar) och utan pixlar som skip säger nej till. null utan pixlar. */
export function meanLight(data, width, height, { x = [0, 1], y = [0, 1], skip = null } = {}) {
  let sum = 0, count = 0;
  for (let row = Math.floor(y[0] * height); row < Math.ceil(y[1] * height); row++) for (let col = Math.floor(x[0] * width); col < Math.ceil(x[1] * width); col++) {
    const i = (row * width + col) * 4, a = data[i + 3];
    if (a < 128) continue;
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    if (skip?.(r, g, b)) continue;
    sum += .2126 * r + .7152 * g + .0722 * b; count++;
  }
  return count ? sum / count : null;
}
/** Greenscreen och svart (en tom bildruta) räknas inte i dealerns ljus. */
export const notDealer = (r, g, b) => Math.max(r, g, b) < .06 || (g - Math.max(r, b)) / Math.max(g, .001) >= .23;

const item = (id, label, state, text, fix = null) => ({ id, label, state, text, ...(fix ? { fix } : {}) });
const unknown = (id, label, text) => item(id, label, 'okänt', text);

/** Bordets egen plats när bordet i scenen har standardens mått (followsStandardMeasures, samma regel som märket: Natt, Bläck),
 * annars null. Måtten på den uppladdade bilden avgör; serverns svar räcker inte ensamt. */
export const measuredLook = (project, lane, table) => followsStandardMeasures(table, chosen(lane.layers.table), project.layerAssets) ? table : null;

/** Bordet: bord A, eller ett bord med standardens mått (samma som märket Följer standardens mått), godtas. Ett sådant bord
 * rättas bara på sin plats ur sitt eget manifest (fix 'plats'); bordet byts aldrig. */
function tableItems(project, lane, standard, tableLook) {
  if (standard?.status !== 'ready') {
    const text = 'Standarden för dealerns bord kunde inte läsas.';
    return [unknown('bord', 'Standardbordet', text), unknown('plats', 'Bordets plats', text)];
  }
  const tableId = chosen(lane.layers.table), table = assetOf(project, tableId, 'table');
  const isA = tableId === standard.tableId && table?.width === TABLE_STANDARD.table.width && table?.height === TABLE_STANDARD.table.height;
  const own = isA ? null : measuredLook(project, lane, tableLook);
  return [
    isA ? item('bord', 'Standardbordet', 'ok', 'Bord A.') : own ? item('bord', 'Standardbordet', 'ok', 'Följer standardens mått: bord A:s mått och plats, ett annat utseende.')
      : item('bord', 'Standardbordet', 'fynd', tableId ? 'Scenen har ett annat bord än bord A.' : 'Scenen har inget bord.', 'standard'),
    usesTableStandard(lane.composition, own ?? standard) ? item('plats', 'Bordets plats', 'ok', 'Bordet och dealern står på standardens plats.')
      : item('plats', 'Bordets plats', 'fynd', 'Bordet eller dealern står inte på standardens plats.', own ? 'plats' : 'standard'),
  ];
}

function backgroundItems(project, lane) {
  const baked = lane.layers.background?.mode === 'baked', background = baked ? null : assetOf(project, chosen(lane.layers.background), 'background');
  // En bakad bakgrund ligger i dealerns film: ingen bild att mäta, och inget fynd.
  if (baked) { const text = 'Bakgrunden ligger i dealerns film.'; return [unknown('bakgrund', 'Bakgrundens storlek', text), unknown('ram', 'Plats ovanför dealern', text)]; }
  if (!background) { const text = 'Ingen bakgrundsbild vald.'; return [item('bakgrund', 'Bakgrundens storlek', 'fynd', text), unknown('ram', 'Plats ovanför dealern', text)]; }
  const size = `${background.width} × ${background.height}`;
  const fits = backgroundFollowsStandard(background);
  const wide = background.width / background.height > 16 / 9 + .01;
  return [
    fits ? item('bakgrund', 'Bakgrundens storlek', 'ok', `${size}.`) : item('bakgrund', 'Bakgrundens storlek', 'fynd', `${size}: för liten, minst 1920 × 1080.`),
    framedBackground(background) ? item('ram', 'Plats ovanför dealern', 'ok', 'Bakgrunden räcker ovanför dealern i höga fönster.')
      : wide ? item('ram', 'Plats ovanför dealern', 'ok', 'Panorama: bilden går att panorera i sidled.')
        : item('ram', 'Plats ovanför dealern', 'fynd', 'I ett högt fönster syns ingen bakgrund ovanför dealern. Standarden är 1920 × 1440.'),
  ];
}

function railItems(project, lane, rect, fix = 'standard') {
  const views = SCENE_CHECK_VIEWS.map(view => ({ view, measure: railMeasure(project, lane, view, { rect }) }));
  const items = views.map(({ view, measure }) => {
    const id = `reling-${view.id}`, label = `Relingen mot dealern · ${view.label}`;
    if (!measure) return unknown(id, label, 'Kan inte mätas utan bord.');
    if (Math.abs(measure.gap) <= RAIL_TOLERANCE) return item(id, label, 'ok', `Relingen ligger vid dealerns midja (${Math.abs(measure.px)} px).`);
    return item(id, label, 'fynd', `Relingen står ${Math.abs(measure.px)} px ${measure.gap > 0 ? 'ovanför' : 'nedanför'} dealerns midja.`, fix);
  });
  return { items, views: views.map(({ view, measure }) => ({ id: view.id, width: view.width, height: view.height, railPx: measure ? measure.px : null })) };
}

function detailItems(project, lane) {
  const rows = lane.composition?.details ?? [], shoe = rows.find(row => row.kind === 'sko'), tray = rows.find(row => row.kind === 'bricka');
  const place = standardDetails(filmBankFor(chosen(lane.layers.dealer), { project })).sko ?? null;
  const shoeItem = !shoe ? item('sko', 'Skon', 'ok', 'Ingen sko i scenen.')
    : shoe.behind === true && (!place || ['x', 'y', 'width'].every(key => near(shoe[key], place[key]))) ? item('sko', 'Skon', 'ok', 'Skon står bakom dealern.')
      : item('sko', 'Skon', 'fynd', 'Skon står inte på standardens plats bakom dealern.', place ? 'sko' : null);
  return [shoeItem, tray ? item('bricka', 'Markerbricka', 'fynd', 'Markerbrickan ingår inte i standarden och kan dölja dealerns händer.') : item('bricka', 'Markerbricka', 'ok', 'Ingen markerbricka.')];
}

function clipItems(project, lane, inventory, clipFlow) {
  const dealerId = chosen(lane.layers.dealer);
  let flow = null;
  try { flow = inventory && dealerId ? clipFlow(project, inventory, dealerId) : null; } catch { flow = null; }
  if (!flow) {
    const text = 'Dealerns klipp kunde inte läsas.';
    return [unknown('vila', 'Vila', text), unknown('in-ut', 'In och ut', text), unknown('tal', 'Repliker', text), unknown('tal-godkant', 'Tal godkänt', text)];
  }
  const step = id => flow.find(row => row.id === id) ?? { clips: [], missing: 0 };
  const wait = step('wait'), stage = step('stage'), speech = step('speech');
  const absent = stage.clips.filter(row => !row.clip).map(row => row.label.toLowerCase());
  let pending = 0;
  try { pending = studioRecordedSpeech(project, inventory, dealerId, 'blackjack').filter(row => row.speech?.review?.status === 'pending').length; } catch { pending = 0; }
  return [
    wait.missing ? item('vila', 'Vila', 'fynd', 'Grundloopen för vilan saknas.') : item('vila', 'Vila', 'ok', 'Vilan finns.'),
    !stage.clips.length ? item('in-ut', 'In och ut', 'fynd', 'Dealern saknar klipp för att komma in och gå ut.')
      : absent.length ? item('in-ut', 'In och ut', 'fynd', `Saknas: ${absent.join(', ')}.`) : item('in-ut', 'In och ut', 'ok', 'Dealern kommer in och går ut.'),
    speech.missing ? item('tal', 'Repliker', 'fynd', `${speech.missing} ${speech.missing === 1 ? 'replik' : 'repliker'} som spelet behöver saknas.`) : item('tal', 'Repliker', 'ok', 'Replikerna finns.'),
    pending ? item('tal-godkant', 'Tal godkänt', 'fynd', `${pending} ${pending === 1 ? 'tagning väntar' : 'tagningar väntar'} på Godkänn tal.`) : item('tal-godkant', 'Tal godkänt', 'ok', 'Inget tal väntar på granskning.'),
  ];
}

function toneItem(tone) {
  const label = 'Ljus mot scenen';
  const gap = toneGap(tone);
  if (!gap) return unknown('ton', label, 'Ljuset kunde inte läsas.');
  return gap.ok ? item('ton', label, 'ok', 'Dealern och scenen har liknande ljus.')
    : item('ton', label, 'fynd', gap.darker ? 'Dealern är mycket ljusare än scenen.' : 'Dealern är mycket mörkare än scenen.');
}

/**
 * Kontrollerar scenen (lane) i projektet. standard: bordsstandarden som scenens sida läser (readSceneStandards), eller null.
 * table: det valda bordets egen plats för filmbanken (serverns `table`, tablePlacementForTable), eller null.
 * inventory: videoregistret (dealerns klipp och tal). tone: {scene:{light}, dealer:{light}} eller null.
 * imageAnswers: kroken för bildfrågor, punkter i samma form ({id, label, state, text}); tom i dag.
 * rect och clipFlow: kompositörens tableRect och dealerns klipp (dealer-clips.mjs), utbytbara i prov.
 * Svarar med punkterna (högst SCENE_CHECK_LIMIT), anmärkningarnas id (högst SCENE_CHECK_REMARKS), fönstrens mått och clean
 * (inga fynd). Punkter med state 'okänt' gick inte att kontrollera och räknas inte som fynd.
 */
export function checkScene({ project, lane, standard = null, table = null, inventory = null, tone = null, imageAnswers = [], rect = tableRect, clipFlow = dealerClipFlow }) {
  // Ett bord med standardens mått rättas på sin egen plats; relingen följer med bordet och byter det aldrig.
  const placeFix = measuredLook(project, lane, table) && chosen(lane.layers.table) !== standard?.tableId ? 'plats' : 'standard';
  const rails = railItems(project, lane, rect, placeFix);
  const items = [...tableItems(project, lane, standard, table), ...backgroundItems(project, lane), ...rails.items, ...detailItems(project, lane),
    ...clipItems(project, lane, inventory, clipFlow), toneItem(tone), ...(Array.isArray(imageAnswers) ? imageAnswers : [])].slice(0, SCENE_CHECK_LIMIT);
  const findings = items.filter(row => row.state === 'fynd');
  const rank = id => { const at = PRIORITY.indexOf(id); return at < 0 ? PRIORITY.length : at; };
  const remarks = [...findings].sort((a, b) => rank(a.id) - rank(b.id)).slice(0, SCENE_CHECK_REMARKS).map(row => row.id);
  return { items, remarks, views: rails.views, clean: findings.length === 0 };
}

/** Rättningarna resultatet erbjuder: de säkra, i en fast ordning. */
export const sceneFixes = result => ['standard', 'plats', 'sko'].filter(fix => result.items.some(row => row.state === 'fynd' && row.fix === fix));

/** Fälten som skiljer två scener, som 'layers.<lager>' eller scenens egna nycklar. */
export function changedSceneFields(before, after) {
  const json = value => JSON.stringify(value ?? null);
  const fields = [];
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    if (key === 'layers') {
      for (const layer of new Set([...Object.keys(before.layers ?? {}), ...Object.keys(after.layers ?? {})]))
        if (json(before.layers?.[layer]) !== json(after.layers?.[layer])) fields.push(`layers.${layer}`);
    } else if (json(before?.[key]) !== json(after?.[key])) fields.push(key);
  }
  return fields;
}

/**
 * Scenen efter de säkra rättningarna: 'standard' (standardbordet på sin uppmätta plats, som Återställ till standarden),
 * 'plats' (ett bord med standardens mått tillbaka på sin uppmätta plats ur sitt eget manifest; `table`, bordet byts inte) och
 * 'sko' (skon på standardens plats bakom dealern). Kastar om en rättning skulle röra något utanför SCENE_FIX_FIELDS.
 * Svarar {lane, applied, skipped}; applied är rättningarna som ändrade scenen.
 */
export function applySceneFixes(project, lane, fixes, { standard = null, table = null } = {}) {
  let next = structuredClone(lane);
  const applied = [], skipped = [];
  for (const fix of fixes) {
    let result = null;
    if (fix === 'standard' && standard?.status === 'ready') result = withTable(project, next, standard.tableId, standard);
    if (fix === 'plats' && measuredLook(project, next, table)) result = withTable(project, next, table.tableId, table);
    if (fix === 'sko') {
      const place = standardDetails(filmBankFor(chosen(next.layers.dealer), { project })).sko, row = next.composition?.details?.find(item => item.kind === 'sko');
      result = place && row ? withDetail(next, { kind: 'sko', place: { ...place } }, row.assetId) : null;
    }
    if (result && changedSceneFields(next, result).length) { next = result; applied.push(fix); } else skipped.push(fix);
  }
  const outside = changedSceneFields(lane, next).filter(field => !SCENE_FIX_FIELDS.includes(field));
  if (outside.length) throw Error(`Rätta får inte ändra ${outside.join(', ')}.`);
  return { lane: next, applied, skipped };
}

/** Loggraden för ett resultat (checkScene). action: null, {kind:'rätta', applied} eller {kind:'nytt-utkast'}. */
export function sceneLogEntry(result, { trigger, action = null }) {
  return validateSceneLogEntry({
    schema: SCENE_LOG_SCHEMA, trigger, views: result.views.map(row => ({ ...row })),
    findings: result.items.filter(row => row.state === 'fynd').map(row => ({ id: row.id, text: row.text, remark: result.remarks.includes(row.id) })),
    action,
  });
}

/** Utkastets beskrivning till Skapa med AI: scenen som mall och det fynden säger om bakgrunden. */
export function draftPrompt(result) {
  const found = id => result.items.some(row => row.id === id && row.state === 'fynd');
  return ['Samma casinostudio som scenen, bakgrund i 1920 × 1440 med luft ovanför dealern.',
    found('bakgrund') ? 'Skarp bild i full storlek.' : '',
    found('ton') ? 'Ljuset ska passa dealern.' : '',
    'Lugn vägg bakom dealerns huvud och axlar.'].filter(Boolean).join(' ');
}
