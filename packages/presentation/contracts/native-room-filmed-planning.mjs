import { validateRoomGameMaterial } from './room-game-config.mjs';
import { filmedProfileOrStandard } from './filmed-profiles/registry.mjs';
import { expandStudioFilmedProfile } from './filmed-profiles/studio-profile.mjs';

export const NATIVE_ROOM_MATERIAL_V2_PREFIX = 'native-film-v2-';
export const isNativeRoomMaterial = material => typeof material?.revision === 'string' && material.revision.startsWith('native-film-');
export const nativeRoomMaterialVersion = material => material?.revision?.startsWith(NATIVE_ROOM_MATERIAL_V2_PREFIX) ? 2 : 1;

// The immutable config carries exact media and the selected shoe topology.
// This projection is shared by the pre-commit guard and browser timeline.
// It reads only the material's own frozen profile (film v2) or the code
// registry (v1), never guesses a filename or creates a media approval.
export function nativeRoomFilmedPlanning(material) {
  if (nativeRoomMaterialVersion(material)!==2) return null;
  validateRoomGameMaterial(material,{dealerId:material.dealerId,language:material.language});
  // The dealer's own frozen profile (film v2), else its code profile or the standard bank's (inherited).
  const profile=[2,3].includes(material.film.schemaVersion)?expandStudioFilmedProfile(material.film.profile,{dealerId:material.dealerId})
    :filmedProfileOrStandard(material.dealerId);
  if(!profile||profile.id!==material.film.profileId)throw Error('native_room_film_profile_mismatch');
  const dealerId=material.dealerId;
  const inventory={videos:material.media.map(row=>({...row,available:true,classification:{dealerId}}))};
  const variants=material.film.schemaVersion===3?material.film.variants.map(row=>{
    if(row.profile.kind!=='measured'||Object.values(row.profile.takes??{}).some(take=>
      !Number.isInteger(take?.contactFrame)||!Number.isInteger(take?.clearFrame)))throw Error('native_room_film_variant_unmeasured');
    return {id:row.id,profile:expandStudioFilmedProfile(row.profile,{dealerId})};
  }):[];
  const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
    ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  for(const variant of variants) {
    if(['plane','card','positions'].some(key=>canonical(variant.profile[key])!==canonical(profile[key]))
      ||variant.profile.takes.some(take=>take.frames>variant.profile.plane.fps*60||take.clearFrame>=take.frames-1
        ||!material.media.some(row=>row.sha256===take.sha256)))
      throw Error('native_room_film_variant_mismatch');
  }
  return {profile,inventory,dealerId,transitions:structuredClone(material.film.transitions),...(variants.length?{variants}:{})};
}
