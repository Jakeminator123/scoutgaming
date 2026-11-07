import {detailAssetIds} from '../contracts/scene-details.mjs';
import {requestedOperator} from '../../navigation/operator-entry.mjs';
import { isPresentationRoomLaneCompatible } from './frozen-presentation-capture.mjs';
import { isActiveDealerId, isRegisteredDealer } from '../contracts/dealer-identity.mjs';
import { validateFrozenRegisteredDealers } from './frozen-dealer-idle.mjs';
import {materialLabel} from '../contracts/material-catalog.mjs';
import {backgroundExperienceAssetIds} from '../contracts/background-experience.mjs';
// Server-owned /blackjack selection in an operator's published package. Without
// ?operator= there is no game (L1, O02): the saved, unpublished project is never
// a player path, also not with ?dealer=. A package and a presentation lane only
// narrow lanes and dealers the catalogue already renders; they never add a lane,
// dealer or renderer. Wallet, cards, shoe and payouts are not read or written here.
import { gameLaneConfiguration } from '../contracts/game-lanes.mjs';
import {gamePresentationForDealer, gameChoicesForLane, gameLaneSelection, packageLaneIds} from '../contracts/game-selection.mjs';
import {laneDealerSelection} from '../contracts/game-lanes.mjs';
import { isOperatorSlug } from '../../navigation/operator-slug.mjs';
import {readPackagePresentation, publicPackageBranding, resolvePackageRoomDealer} from './presentation-package.mjs';
import {resolvePackageRoom} from './package-rooms.mjs';
import {roomGame} from '../contracts/presentation-room.mjs';
import {resolveRoomBranding} from '../../operators/contracts/branding.mjs';
import {TABLE_LOOK_BRANDING_FIELDS} from '../contracts/table-look.mjs';

export function createGameEntrySelector({ policy, packages = null, log = console.warn, game = 'blackjack' } = {}) {
  if (!['blackjack','roulette','any'].includes(game)) throw TypeError('Invalid game');
  if (typeof policy?.readGameConfiguration !== 'function' || typeof policy?.readSaved !== 'function') throw new TypeError('Invalid game policy');
  if (packages !== null && typeof packages?.resolve !== 'function') throw new TypeError('Invalid operator package reader');
  if (typeof log !== 'function') throw new TypeError('Invalid game entry log');
  function withChoices(selection, saved, gameLanes, presentationLaneId = selection.lane, registry = saved.project?.dealers, portraitDealerIds = []) {
    const serverLane = gameLanes.find(row => row.id === selection.lane);
    if (!isActiveDealerId(selection.dealer)) throw Object.assign(Error('presentation_dealer_unavailable'), {statusCode:503});
    if ((!isRegisteredDealer({ dealers: registry }, selection.dealer) || serverLane?.renderer !== 'portrait-video' || serverLane.dealer !== selection.dealer && !portraitDealerIds.includes(selection.dealer))) {
      throw Object.assign(Error('presentation_dealer_unavailable'), { statusCode: 503 });
    }
    const presentation = serverLane ? gamePresentationForDealer(selection.dealer, serverLane.renderer) : selection.presentation;
    const choices = gameChoicesForLane(saved?.project?.lanes, presentationLaneId, serverLane, { portraitDealerIds });
    if (!choices.dealers.includes(selection.dealer)) throw Object.assign(Error('presentation_dealer_not_configured'), {statusCode:503});
    const allowed = new Set([...choices.dealers, selection.dealer]);
    const registeredDealers = (registry ?? []).filter(row => isActiveDealerId(row.id) && allowed.has(row.id)).map(({ id, label }) => ({ id, label }));
    return { ...selection, presentation, ...(presentation === 'local' ? { localDealer: selection.dealer } : {}),
      ...(registeredDealers.length ? { registeredDealers } : {}), choices };
  }
  // { status: 200, selection } or { status: 404 }. Policy failures reject, as today.
  return async function selectGameEntry(query) {
    const params = new URLSearchParams(query);
    if (params.has('dealer') && (params.getAll('dealer').length !== 1 || !isActiveDealerId(params.get('dealer')))) return {status:404};
    const tables = params.getAll('table');
    const explicitTable = tables.length > 0;
    if (explicitTable && (tables.length !== 1 || !/^[a-z][a-z0-9-]{0,63}$/.test(tables[0]))) return { status: 404 };
    const slug = requestedOperator(params);
    // No company, no game: neither storage is read before a valid operator.
    if (slug === undefined || slug === null) return { status: 404 };
    const [saved, context] = await Promise.all([policy.readSaved(), packages ? packages.resolve(slug) : null]);
    const { gameLane, gameLanes } = gameLaneConfiguration(saved.administration);

    // Unreadable operator storage: today's entry, no guess about the slug.
    if (context === null) {
      throw Object.assign(Error('presentation_room_unavailable'), {statusCode:503});
    }
    if (!context.operator || explicitTable && context.operator.status === 'suspended') return { status: 404 };
    const current = context.package;
    if (!current) return {status:404};
    const room = explicitTable ? resolvePackageRoom({ administration: saved.administration, package: current, roomAuthorityPackage: context.roomAuthorityPackage, operatorId: context.operator.id, roomId: tables[0] }) : null;
    if (room && game !== 'any' && roomGame(room) !== game || game === 'roulette' && (!room || !current.games?.includes('roulette'))) return {status:404};
    if (explicitTable && (!room || room.state !== 'live' || !gameLanes.some(lane => lane.id === room.gameLaneId))) return { status: 404 };
    if (room) params.set('lane', room.gameLaneId);
    let selection;
    const frozen = readPackagePresentation(current);
    if ([2,3].includes(frozen?.schemaVersion)) validateFrozenRegisteredDealers(frozen.registeredDealers, { dealerIds: [...new Set(frozen.lanes.flatMap(lane => [...lane.dealers, ...lane.layers.dealer.allowed]))] });
    if (room) selection = gameLaneSelection(params, gameLane, gameLanes, [room.gameLaneId]);
    else if (packageLaneIds(current.lanes, gameLanes).length) selection = gameLaneSelection(params, gameLane, gameLanes, current.lanes);
    else throw Object.assign(Error('presentation_lane_unavailable'), {statusCode:503});
    const lane = gameLanes.find(row => row.id === selection.lane);
    if (room && selection.lane !== room.gameLaneId) throw Object.assign(Error('presentation_room_unavailable'), { statusCode: 503 });
    const presentationLane = (frozen?.lanes ?? saved.project?.lanes)?.find(row => row?.id === (room?.presentationLaneId ?? selection.lane));
    if(frozen && !presentationLane) throw Object.assign(new Error('presentation_lane_unavailable'),{statusCode:503});
    if (room && !isPresentationRoomLaneCompatible(lane, presentationLane, frozen,roomGame(room))) throw Object.assign(Error('presentation_dealer_mismatch'),{statusCode:503});
    const portraitDealerIds = room && frozen?.schemaVersion === 3 && lane?.renderer === 'portrait-video'
      ? frozen.registeredDealers.filter(row=>roomGame(room)!=='roulette'
        ||!frozen.registeredDealers.find(item=>item.id===presentationLane.layers.dealer.default)?.rouletteIdle||row.rouletteIdle?.base).map(row => row.id).filter(isActiveDealerId) : [];
    if (presentationLane) {
      const dealerQuery = new URLSearchParams(params);
      const configuredRoom = room && Object.hasOwn(current.branding?.roomGameConfigVersions ?? {}, room.id);
      // V2 portrait rooms retain their single runtime dealer even when the
      // older frozen layer default names another allowed identity. V3 and J08
      // rooms can bind the effective room choice before client bootstrap.
      if (room && frozen && (frozen.schemaVersion === 3 || configuredRoom)) {
        const roomDealer = resolvePackageRoomDealer(current, room, frozen);
        if (!roomDealer) throw Object.assign(Error('presentation_dealer_mismatch'), {statusCode:503});
        // A published shared-room config binds its material dealer. Older rooms
        // retain their explicit allowed query choices until they publish one.
        if (configuredRoom && dealerQuery.has('dealer') && dealerQuery.get('dealer') !== roomDealer) return {status:404};
        if (!dealerQuery.has('dealer')) dealerQuery.set('dealer', roomDealer);
      }
      const dealer = laneDealerSelection(dealerQuery, lane, presentationLane.layers?.dealer, { portraitDealerIds });
      if (dealer) selection = { ...selection, dealer };
      else if (params.has('dealer')) return {status:404};
      else throw Object.assign(Error('presentation_dealer_mismatch'), {statusCode:503});
    }
    const storedBranding=publicPackageBranding(current.branding);
    // N1 owns the lane for a room. Defaults apply only to their presentation;
    // the matching room override then wins, without leaking another room's data.
    // Spelkonsolen (console, chips) follows the same rule but is lane-independent (branding.mjs).
    const branding={...storedBranding};
    if(frozen) {
      const resolved=resolveRoomBranding({lane:frozen.lanes[0].id,...storedBranding},room?.id,presentationLane.id);
      for(const key of ['lane','dealer','table','background','color',...TABLE_LOOK_BRANDING_FIELDS,'roomOverrides'])delete branding[key];
      if((storedBranding.lane??frozen.lanes[0].id)!==presentationLane.id)delete branding.tableColor;
      Object.assign(branding,resolved);
    }
    const next=withChoices({ ...selection, operator: slug, packageRevision: current.revision, branding },
      frozen?{project:{...saved.project,lanes:frozen.lanes}}:saved,gameLanes,room?.presentationLaneId ?? selection.lane,
      [2,3].includes(frozen?.schemaVersion) ? frozen.registeredDealers : saved.project?.dealers, portraitDealerIds);
    if(frozen) {
      const layers=presentationLane.layers;
      next.composition={schemaVersion:1,
        background:{enabled:layers.background.enabled,mode:layers.background.mode,allowed:layers.background.allowed,default:layers.background.default},
        table:{enabled:layers.table.enabled,allowed:layers.table.allowed,default:layers.table.default},
        dealer:{enabled:layers.dealer.enabled,compatibility:next.presentation !== 'original' && presentationLane.composition?'per-clip':'full-frame'},
        ...(presentationLane.composition?{settings:structuredClone(presentationLane.composition)}:{}),
        ...(presentationLane.backgroundPlayback?{backgroundPlayback:structuredClone(presentationLane.backgroundPlayback)}:{}),
        ...(presentationLane.tablePlayback?{tablePlayback:structuredClone(presentationLane.tablePlayback)}:{}),
        ...(presentationLane.backgroundExperience?{backgroundExperience:structuredClone(presentationLane.backgroundExperience)}:{}),
        assets:frozen.assets.filter(asset=>layers[asset.role]?.allowed.includes(asset.id)||detailAssetIds(presentationLane.composition).includes(asset.id)||backgroundExperienceAssetIds(presentationLane.backgroundExperience).includes(asset.id)).map(asset=>({id:asset.id,role:asset.role,label:materialLabel(asset),contentType:asset.contentType,src:`/api/presentation/layers/${slug}/${asset.id}`,
          ...(presentationLane.backgroundExperience?Object.fromEntries(['sha256','size','width','height','video','audio'].filter(key=>Object.hasOwn(asset,key)).map(key=>[key,asset[key]])):{} )}))};
    }
    if (room) next.roomId = room.id;
    return {status:200,selection:next,...(game === 'roulette' ? {room:structuredClone(room)} : {})};
  };
}
