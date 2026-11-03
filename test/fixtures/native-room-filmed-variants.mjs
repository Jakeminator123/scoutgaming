import { createHash } from 'node:crypto';

// Synthetic measurements only. These fixtures never approve or publish media.
export function nativeRoomFilmedVariantsFixture() {
  const dealerId = 'test-dealer', positions = Object.fromEntries(['1','2','3','4','5','6','7','dealer']
    .map((key,index) => [key,{cx:100+index*100,cy:1000}]));
  const takes = {}, media = [];
  const digest = value => createHash('sha256').update(value).digest('hex');
  for (const target of ['1','2','3','4','5','6','7','dealer','hole','flip']) {
    for (const [variant,startPose,endPose] of [['base','REDO','REDO'],['i','VILA','REDO'],['u','REDO','VILA'],['iu','VILA','VILA']]) {
      const key=`${target}:${variant}`,sha256=digest(`standard:${key}`);
      takes[key]={sha256,frames:48,startPose,endPose,contactFrame:28,landFrame:30,clearFrame:36};
      media.push({id:`standard-${target}-${variant}`,sha256});
    }
  }
  const profile={schemaVersion:1,id:`studio-${dealerId}-aaaa1111`,kind:'measured',plane:{width:1080,height:1920,fps:24},
    card:{width:100,height:140},positions,takes,measuredAt:'2026-11-03T00:00:00.000Z'};
  const alternative={...structuredClone(profile),id:`studio-${dealerId}-bbbb2222`,takes:{'4:iu':{
    sha256:digest('synthetic-lob'),frames:84,startPose:'VILA',endPose:'VILA',contactFrame:52,landFrame:55,clearFrame:60}}};
  const variant={id:'deal-player-centre-ulf',profile:alternative};
  const alternativeId='11111111-1111-4111-8111-111111111111';
  media.push({id:alternativeId,sha256:alternative.takes['4:iu'].sha256});
  const material={revision:`native-film-v2-${digest('synthetic-material')}`,dealerId,language:'sv',leadMs:700,cardMs:4000,media,
    film:{schemaVersion:3,profileId:profile.id,profile,transitions:{toShoe:null,fromShoe:null},variants:[variant]}};
  const event={type:'deal',to:'box',box:3,shoeDraw:5,faceDown:false,card:{r:'7',s:'♠'},handIndex:0,clip:{action:'deal-centre',fallback:'slide'}};
  const choice={eventIndex:0,type:'deal',shoeDraw:5,box:3,variantId:variant.id,profileId:alternative.id,
    takeKey:'4:iu',id:alternativeId,sha256:alternative.takes['4:iu'].sha256};
  return {material,event,choice};
}
