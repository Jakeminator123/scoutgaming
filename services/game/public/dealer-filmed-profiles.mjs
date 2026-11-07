import {registeredFilmedProfile} from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {expandStudioFilmedProfile} from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {nativeRoomFilmedPlanning} from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
export {registeredFilmedProfile};

// The dealer's landings as the room's locked configuration carries them: the room
// material's frozen profile (film v2), else the package row's frozen profile
// (config.filmedProfile). The code register only when the package has none
// (the code dealer dragan), so its layout is unchanged. Never a new or live read.
export function frozenFilmedProfile(dealerId,{filmedMaterial=null,filmedProfile=null}={}) {
  const compact=filmedMaterial?.dealerId===dealerId&&[2,3].includes(filmedMaterial.film?.schemaVersion)?filmedMaterial.film.profile:filmedProfile;
  return compact?expandStudioFilmedProfile(compact,{dealerId}):registeredFilmedProfile(dealerId);
}
export function frozenFilmedVariants(dealerId,{filmedMaterial=null}={}) {
  if(filmedMaterial?.dealerId!==dealerId||filmedMaterial.film?.schemaVersion!==3)return [];
  return nativeRoomFilmedPlanning(filmedMaterial)?.variants??[];
}
