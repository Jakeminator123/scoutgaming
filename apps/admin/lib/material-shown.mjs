// Vad ett publicerat spelbord gör med materialen i sin scen. En regel för Ta bort på material: servern
// (layer-asset-deletion.mjs) och korten i Admins Material (katalogen i design-preview-catalog.mjs, som ger varje
// publicerat spelbord dessa listor) läser samma funktion, så att kortet visar Ta bort exakt när servern tillåter.
import {resolveRoomBranding} from '../../../packages/operators/contracts/branding.mjs';
import {detailAssetIds} from '../../../packages/presentation/contracts/scene-details.mjs';
import {backgroundExperienceAssetIds} from '../../../packages/presentation/contracts/background-experience.mjs';
import {laneMaterialIds} from '../../../packages/presentation/contracts/presentation-layers.mjs';

/**
 * `carries`: allt spelbordets scen har i bolagets publicering (tillåtna val, detaljer, lobbybild, rörelse).
 * `shows`: det spelbordet visar av det: dess val (bolagets eller spelbordets eget) eller scenens förval i ett påslaget
 * lager, ett händelseklipp i lagrets regler, scenens lobbybild, detalj eller rörelse. Ett tillåtet val som inget av det
 * pekar på visas inte. Andra spel än blackjack visar allt scenen har (deras byte saknar ett verifierat kontrakt), och
 * ett val som inte går att läsa räknas också som visat.
 */
export function roomMaterialUse(pack,presentation,room){
 const lane=presentation?.lanes?.find(row=>row.id===room?.presentationLaneId);
 if(!lane)return {carries:new Set(),shows:new Set()};
 const carries=new Set(laneMaterialIds(lane)),all={carries,shows:new Set(carries)};
 if((room.game??'blackjack')!=='blackjack')return all;
 const shown=new Set([lane.illustration,...detailAssetIds(lane.composition),...backgroundExperienceAssetIds(lane.backgroundExperience)]);
 let branding;try{branding=resolveRoomBranding({lane:presentation.lanes[0].id,...pack.branding},room.id,lane.id);}catch{return all;}
 for(const role of ['background','table']){
  const layer=lane.layers[role];if(!layer?.enabled)continue;
  shown.add(branding[role]);shown.add(layer.default);
  for(const rule of lane[`${role}Playback`]?.rules??[])shown.add(rule.assetId);
 }
 return {carries,shows:new Set([...shown].filter(id=>carries.has(id)))};
}

/**
 * Katalogens listor för ett publicerat spelbord (Admins Material läser dem): `shownMaterials` är det spelbordet visar
 * (Ta bort kräver Ersätt först), `pausedMaterials` det scenen har när spelbordet är pausat med publicerade
 * spelinställningar i ett aktivt bolag (Ta bort kräver att det öppnas eller tas bort först, eftersom ompubliceringen
 * annars ändrar det inställningarna prövades mot). `room` är paketets rad, `paused` administrationens läge.
 */
export function roomMaterialLists(pack,presentation,room,{paused=false,companyActive=true}={}){
 const {carries,shows}=roomMaterialUse(pack,presentation,room),bindings=pack?.branding?.roomGameConfigVersions;
 const bound=Boolean(bindings&&typeof bindings==='object'&&Object.hasOwn(bindings,room.id));
 return {shownMaterials:[...shows].sort(),pausedMaterials:paused&&bound&&companyActive?[...carries].sort():[]};
}
