// Nya blackjackspel använder en explicit publicerad standard, om inte kedjan får en egen fast scen (ownScene, Sätt vid bord).
// Roulette och den egna scenen planerar miljön själva.
// Servern binder skapandet och spelinställningarna till aktuella revisioner i samma transaktion.
import {defaultPresentationLane} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioClient} from './connected-studio.mjs';
import {dealerCoverage} from './dealers/dealer-coverage.mjs';
import {blockerView,BLOCKER_CODES} from './blocker-view.mjs';
import {createPresentationRoomClient} from '../../../lib/rooms/presentation-room-client.mjs';
import {createRoomGameConfigClient,ROOM_GAME_DEFAULTS} from '../../../lib/rooms/room-game-config-client.mjs';
import {roomLimitProfiles} from '../../../lib/rooms/room-limit-profiles.mjs';

export const QUICK_CREATE_STEPS = Object.freeze([['miljo','Materialval'],['matning','Godkända klipp'],['spelbord','Spelbord, tilldelning och spelinställningar']]);
/** Utan dealer med hela klippbanken förväljs ingen: dialogen visar meningen och knappen är inaktiv. */
export const QUICK_CREATE_NO_DEALER = 'Välj ett publicerat standardmaterialval under Bolag → Inställningar → Standard för nya spel innan du skapar ett nytt blackjackspel.';
/** Meningen när ingen miljö har dealern som standard: kedjan skapar en ny, utan vald bakgrund. */
export const newLaneText = dealerLabel => `Ingen miljö har ${dealerLabel} som standard. En ny miljö skapas utan vald bakgrund: bakgrunden i dealerns klipp används.`;
const GAMES = {blackjack:'Blackjack',roulette:'Roulette'};
const sameStandard=(a,b)=>Boolean(a&&b&&['operatorId','roomId','packageRevision','configVersion','presentationLaneId'].every(key=>a[key]===b[key]));
const live = room => room.state !== 'archived';
const companyRooms = (catalog, operatorId) => (catalog?.administration.rooms ?? []).filter(room => room.operatorId === operatorId);
/** Spelbordets dealer: miljöns standarddealer, annars den första tillåtna. */
export function roomDealer(catalog, room) {
  return catalog.administration.compositions.find(row => row.id === room.compositionId)?.defaultDealerId || room.dealerIds?.[0] || '';
}
const complete = (project, inventory, dealerId) => { try { return dealerCoverage(project, inventory, dealerId).complete; } catch { return false; } };
/** Dealers att välja bland, med om klippen räcker för spel. */
export const dealerChoices = (project, inventory) => project.dealers.map(row => ({id:row.id, label:row.label, complete:complete(project, inventory, row.id)}));
/** Miljöer med dealern som standard; den bolaget senast använde först. */
export function laneChoices({catalog, project, operatorId, dealerId}) {
  const lanes = (project.lanes ?? []).filter(lane => lane.layers.dealer.default === dealerId);
  const used = companyRooms(catalog, operatorId).filter(live).map(room => room.compositionId).reverse();
  const rank = lane => { const index = used.indexOf(lane.id); return index < 0 ? used.length : index; };
  return lanes.map((lane, order) => ({lane, order})).sort((a, b) => rank(a.lane) - rank(b.lane) || a.order - b.order).map(row => ({id:row.lane.id, label:row.lane.label}));
}
/** `<Dealer> Blackjack N`: N = bolagets spelbord med samma dealer och spel + 1, och aldrig ett namn som finns. */
export function roomName({catalog, operatorId, dealerId, dealerLabel, game = 'blackjack'}) {
  const own = companyRooms(catalog, operatorId), names = new Set(own.map(room => room.name));
  let n = own.filter(room => live(room) && (room.game ?? 'blackjack') === game && roomDealer(catalog, room) === dealerId).length + 1;
  const name = () => `${dealerLabel} ${GAMES[game] ?? 'Blackjack'} ${n}`.slice(0, 100).trim();
  while (names.has(name())) n++;
  return name();
}
/** One explicitly selected published standard; never company/array-order heuristics. */
export function quickCreateDefaults({catalog, project, operatorId}) {
  const standardAppearance=project.standardAppearance,standard=project.lanes?.find(row=>row.id===standardAppearance?.presentationLaneId);
  const dealerId=standard&&project.dealers.some(row=>row.id===standard.layers.dealer.default)?standard.layers.dealer.default:'';
  const dealerLabel = project.dealers.find(row => row.id === dealerId)?.label ?? dealerId;
  return {game:'blackjack', dealerId, laneId:standard?.id??'', ...(standardAppearance?{standardAppearance:structuredClone(standardAppearance)}:{}), ...ROOM_GAME_DEFAULTS,
    name:dealerId ? roomName({catalog, operatorId, dealerId, dealerLabel}) : ''};
}
/** Språket på bolagets senaste blackjackbord (publicerat, annars utkast); annars `en`. */
export async function defaultLanguage({catalog, operatorId}, {fetchImpl = fetch, gameClient = createRoomGameConfigClient({fetchImpl}), signal} = {}) {
  const room = companyRooms(catalog, operatorId).filter(row => live(row) && row.published && (row.game ?? 'blackjack') === 'blackjack').at(-1);
  if (!room) return ROOM_GAME_DEFAULTS.language;
  try { const value = await gameClient.read({operatorId, roomId:room.id}, {signal}); return value.published?.gameConfig.language ?? value.draft?.gameConfig.language ?? ROOM_GAME_DEFAULTS.language; }
  catch { return ROOM_GAME_DEFAULTS.language; }
}

// Samma bedömning som servern (presentation-room-api.mjs roomEnvironment): fast miljö eller inte.
export function laneEnvironmentFixed(project, lane) {
  const background = lane.layers.background, dealers = new Set([...(lane.dealers ?? []), ...lane.layers.dealer.allowed]);
  if (background.mode === 'baked' && !background.allowed.length && background.default === null) return dealers.size === 1;
  const asset = (project.layerAssets ?? []).some(row => row.id === background.default && row.role === 'background');
  return background.enabled && ['image','video'].includes(background.mode) && background.allowed.length === 1 && background.allowed[0] === background.default
    && asset && (lane.backgroundPlayback?.rules ?? []).every(rule => rule.assetId === background.default);
}
/** Låser miljön till en bakgrund (och en dealer i en inbakad miljö); null när ingen standardbakgrund finns. */
function lockLane(project, lane, dealerId) {
  const next = structuredClone(lane), background = next.layers.background;
  if (background.mode === 'baked' && !background.allowed.length && background.default === null) {
    next.dealers = [dealerId]; next.layers.dealer = {...next.layers.dealer, default:dealerId, allowed:[dealerId]};
  } else if (['image','video'].includes(background.mode) && background.enabled && (project.layerAssets ?? []).some(row => row.id === background.default && row.role === 'background')) {
    background.allowed = [background.default];
    if (next.backgroundPlayback) next.backgroundPlayback = {...next.backgroundPlayback, rules:next.backgroundPlayback.rules.filter(rule => rule.assetId === background.default)};
      if(next.backgroundExperience&&next.backgroundExperience.backgroundId!==background.default)delete next.backgroundExperience;
  } else return null;
  return next;
}
export const newLaneId = (project, label, newKey) => {
  const normalized = label.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const stem = ((/^[a-z]/.test(normalized) ? normalized : 'miljo-' + normalized).slice(0, 26).replace(/-+$/g, '')) || 'miljo';
  for (let attempt = 0; attempt < 8; attempt++) { const id = stem + '-' + newKey(); if (!project.lanes?.some(lane => lane.id === id)) return id; }
  throw Error('Ett unikt id för miljön kunde inte skapas.');
};
/**
 * Vad miljösteget gör: använder en fast miljö som den är, låser en miljö som inget spelbord använder,
 * kopierar en delad miljö (andra spelbord rörs inte) eller skapar dealerns standardmiljö.
 * @returns {{action:'use'|'lock'|'copy'|'create', laneId:string, project:object|null} | {stop:string, laneId:string}}
 */
export function planEnvironment({catalog, project, dealerId, laneId, operatorId = '', dealerLabel = project.dealers.find(row => row.id === dealerId)?.label ?? dealerId, roomLabel = '', forceCopy = false, newKey = () => crypto.randomUUID()}) {
  const lane = (project.lanes ?? []).find(row => row.id === laneId);
  const add = next => ({...structuredClone(project), lanes:[...(project.lanes ?? []), next]});
  if (!lane) {
    const next = defaultPresentationLane(dealerId); next.label = `${dealerLabel} standard`.slice(0, 80); next.id = newLaneId(project, next.label, newKey);
    return {action:'create', laneId:next.id, project:add(next)};
  }
  if (lane.layers.dealer.default !== dealerId) return {stop:'environment_dealer', laneId};
  if (laneEnvironmentFixed(project, lane) && !forceCopy) return {action:'use', laneId, project:null};
  const locked = lockLane(project, lane, dealerId);
  if (!locked) return {stop:'environment_choice', laneId};
  // Delad: ett spelbord (vilket bolag som helst) använder miljön, eller ett annat bolags tilldelning har den.
  const shared = forceCopy || (catalog?.administration.rooms ?? []).some(room => room.compositionId === laneId)
    || (catalog?.administration.operators ?? []).some(row => row.id !== operatorId && row.packageLanes?.includes(laneId));
  if (!shared) return {action:'lock', laneId, project:{...structuredClone(project), lanes:project.lanes.map(row => row.id === laneId ? locked : row)}};
  locked.label = `${lane.label} · ${roomLabel || dealerLabel}`.slice(0, 80); locked.id = newLaneId(project, locked.label, newKey);
  return {action:'copy', laneId:locked.id, project:add(locked)};
}

const dealerHref = (dealerId, flik) => `/admin/dealers/${encodeURIComponent(dealerId)}?flik=${flik}`;
const roomHref = (roomId, flik) => `/admin/rooms/${encodeURIComponent(roomId)}?flik=${flik}`;
// Dialogens stopp som spärrkoder i blocker-view.mjs: förhandsvisningens skäl saknar prefixet studio_.
const stopBlockers = Object.freeze({environment_choice:'studio_presentation_room_environment_required',
  material:'studio_room_game_material_unavailable', conflict:'studio_conflict'});
/**
 * En mening och en knapp per stopp (#642/#655). Spärrarna har sin text i blocker-view.mjs; `href` öppnar
 * platsen där det rättas, `action` gör om kedjan ('retry', samma spelbord) eller läser in allt igen ('reload').
 * @returns {{text:string, href?:string, label?:string, action?:'retry'|'reload'}}
 */
export function stopView(code, {operatorId = '', dealerId = '', laneId = '', detail = '', details = null} = {}) {
  const material = /^native_material_/.test(String(code));
  const blocker = material ? 'studio_room_game_material_unavailable' : stopBlockers[code] ?? (/^presentation_/.test(String(code)) ? 'studio_' + code : code);
  if (BLOCKER_CODES.includes(blocker)) {
    const {text, action} = blockerView(blocker, {operatorId, dealerId, compositionId:laneId, details, ...(material ? {materialReason:code} : {})});
    if (action?.run === 'reload') return {text, action:'reload', label:action.label};
    return action?.href ? {text, href:action.href, label:action.label} : {text};
  }
  const retry = {action:'retry', label:'Försök igen'};
  switch (code) {
    case 'standard_appearance_existing_games': return {text:'Standardmaterialvalet skulle ändra bolagets befintliga spel. Skapandet är stoppat; ett sådant byte måste hanteras separat.'};
    case 'standard_required':
    case 'standard_appearance_unavailable': return {text:'Standardmaterialvalet saknas eller behöver väljas om från ett publicerat spel.',href:'/admin/companies',label:'Välj standardmaterialval'};
    case 'measure_failed': return {text:`${detail} kunde inte mätas.`, href:dealerHref(dealerId, 'klipp'), label:'Öppna Klippkartan'};
    case 'uncertain': return {text:'Svaret kom inte fram; försök igen så används samma spelbord.', ...retry};
    case 'aborted': return {text:'Avbrutet. Det som hann bli klart står kvar.', ...retry};
    default: return {text:detail || 'Åtgärden kunde inte bekräftas.', ...retry};
  }
}

/**
 * Kedjan. `memo` lever mellan försök i samma dialog (även efter Läs in igen): miljön (memo.laneId) och
 * mätningen görs en gång, och ett osäkert svar (memo.uncertain) försöks igen med samma idempotensnyckel och
 * samma spelinställningar (servern svarar duplicate). Ett bekräftat nej skapade inget: nästa försök får en ny
 * nyckel. `onStep(id, status, text)` ritar raderna.
 * @returns {Promise<{ok:true, room:object, playUrl:string, roomHref:string} | {ok:false, step:string, text:string, href?:string, label?:string, action?:string}>}
 */
export async function runQuickCreate(choice, {operator, memo = {}, onStep = () => {}, signal, fetchImpl = fetch, newKey = () => crypto.randomUUID(),
  studio = createStudioClient({fetchImpl}), rooms = createPresentationRoomClient({fetchImpl})} = {}) {
  const {dealerId, game = 'blackjack', name} = choice, refs = {operatorId:operator.id, dealerId, laneId:memo.laneId || choice.laneId};
  const standardPath = game === 'blackjack' && !choice.ownScene;
  const gameConfig = game === 'blackjack' ? {language:choice.language, limitPreset:choice.limitPreset} : null;
  const retrying=()=>Boolean(memo.uncertain&&memo.payload&&memo.payload.operatorId===operator.id&&memo.payload.presentationLaneId===refs.laneId
    &&memo.payload.name===name&&(memo.payload.game??'blackjack')===game&&JSON.stringify(memo.payload.gameConfig??null)===JSON.stringify(gameConfig));
  const stop = (step, code, detail = '', details = null) => { const view = stopView(signal?.aborted ? 'aborted' : code, {...refs, detail, details}); onStep(step, 'stopped', view.text); return {ok:false, step, ...view}; };
  if(standardPath&&!choice.standardAppearance)return stop('miljo','standard_required');
  // Ett öppet utseendeutkast stoppar inte: servern för det vidare till den nya paketversionen (plan L3 PR 3).
  if (!dealerId) return stop('miljo', 'no_dealer');
  let workspace, project, forceCopy = false;
  async function environment(replan = false) {
    onStep('miljo', 'running', 'Kontrollerar miljön…');
    try { workspace = await studio.load(signal); } catch (error) { return stop('miljo', error?.statusCode === 409 ? 'conflict' : 'failed', error?.message); }
    project = workspace.project;
    if(standardPath) {
      if(!retrying()&&(!sameStandard(project.standardAppearance,choice.standardAppearance)
        ||choice.laneId!==project.standardAppearance?.presentationLaneId))return stop('miljo','conflict');
      refs.laneId=memo.laneId=choice.laneId;
      onStep('miljo','done','Det publicerade standardmaterialvalet används.');return null;
    }
    // Miljön från ett tidigare försök används som den är: ingen ny kopia.
    const kept = !replan && memo.laneId && project.lanes?.find(row => row.id === memo.laneId);
    if (kept) { onStep('miljo', 'done', `${kept.label} används (klar sedan förra försöket).`); return null; }
    if (!replan) { delete memo.laneId; refs.laneId = choice.laneId; }
    const dealerLabel = project.dealers.find(row => row.id === dealerId)?.label ?? dealerId;
    const plan = planEnvironment({catalog:workspace.catalog, project, dealerId, laneId:refs.laneId, operatorId:operator.id, dealerLabel, roomLabel:name, forceCopy, newKey});
    if (plan.stop) return stop('miljo', plan.stop);
    if (plan.project) {
      try { project = await studio.save(plan.project, signal); } catch (error) { return stop('miljo', error?.statusCode === 409 ? 'conflict' : 'failed', error?.message); }
    }
    refs.laneId = memo.laneId = plan.laneId;
    const label = project.lanes.find(row => row.id === plan.laneId)?.label ?? plan.laneId;
    onStep('miljo', 'done', {use:`${label} används som den är.`, lock:`${label} låstes till en bakgrund.`, copy:`${label} skapades som kopia, så andra spelbord rörs inte.`, create:`${label} skapades.`}[plan.action]);
    return null;
  }
  const stopped = await environment(); if (stopped) return stopped;
  if(standardPath)onStep('matning','done','Den publicerade standardens godkända klipp återanvänds.');
  else onStep('matning', 'skipped', game === 'blackjack' ? 'Servern prövar klippen när spelbordet skapas.' : 'Behövs inte för roulette.');
  let created;
  for (;;) {
    onStep('spelbord', 'running', gameConfig ? 'Skapar spelbordet och publicerar spelinställningarna…' : 'Skapar spelbordet…');
    const lane = project.lanes.find(row => row.id === refs.laneId);
    const context = {operator:{id:operator.id, slug:operator.slug, name:operator.name}, presentation:{id:refs.laneId, label:lane?.label ?? refs.laneId}, projectRevision:project.revision};
    // Bara ett osäkert svar kan ha skapat spelbordet: då samma nyckel och samma inställningar.
    const retry=retrying();
    let prepared;
    if(retry)prepared={...memo.payload,ready:true};
    else try { prepared = await rooms.read(context, {signal, game}); } catch (error) { return stop('spelbord', error?.status === 409 ? 'conflict' : 'failed', error?.message); }
    if(standardPath&&!retry&&!sameStandard(prepared.standardAppearance,choice.standardAppearance))return stop('spelbord','standard_required');
    if (!prepared.ready && !retry) {
      // En publicerad miljö som ändrats sedan: kopian får den nya bakgrunden, de gamla spelborden behåller sin (en gång).
      if (!standardPath&&prepared.conflictCode === 'presentation_room_environment_conflict' && !forceCopy) { forceCopy = true; const again = await environment(true); if (again) return again; continue; }
      return stop('spelbord', prepared.conflictCode ?? prepared.reason ?? 'failed', '', prepared.details ?? null);
    }
    const payload = retry?structuredClone(memo.payload):{operatorId:operator.id, presentationLaneId:refs.laneId, name, idempotencyKey:newKey(), ...(game === 'roulette' ? {game} : {}),
      expectedProjectRevision:prepared.projectRevision, expectedAdministrationRevision:prepared.administrationRevision, expectedPackageRevision:prepared.packageRevision,
      ...(gameConfig ? {gameConfig} : {})};
    memo.payload = payload;
    try { created = await rooms.create(context, payload, {signal}); }
    catch (error) {
      memo.uncertain = Boolean(error?.uncertain);
      if (error?.uncertain) return stop('spelbord', 'uncertain', error?.message);
      // Bekräftade nej: inget skrevs (servern rullar tillbaka spelbordet med inställningarna).
      if (error?.status === 422 && error.code === 'studio_room_game_material_unavailable') return stop('spelbord', error.materialReason ?? 'material');
      return stop('spelbord', error?.status === 409 ? 'conflict' : 'failed', error?.message);
    }
    break;
  }
  memo.uncertain = false; memo.room = created.room; refs.roomId = created.room.id;
  const settings = created.published ? ` Språk ${created.published.gameConfig.language === 'sv' ? 'svenska' : 'engelska'}, insatsprofil ${roomLimitProfiles().find(row => row.id === created.published.gameConfig.limitPreset)?.label ?? created.published.gameConfig.limitPreset}.` : '';
  onStep('spelbord', 'done', `${created.room.name} är öppet och publicerat (version ${created.packageRevision}).${settings}`);
  return {ok:true, room:created.room, playUrl:created.playUrl, roomHref:roomHref(created.room.id, 'spel')};
}
