import { createHash } from 'node:crypto';
import { nativeRoomMaterialFixture, measuredFixtureRecord } from './native-room-game-material.mjs';
import { resolveNativeRoomGameMaterial } from '../../packages/presentation/server/native-room-game-material.mjs';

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

// Synthetic publication exercising the real profile/media freezer and producer.
export function nativeRoomFilmedVariantPublicationFixture() {
  const dealerId='variant-test',eventId='deal.player.centre',videoId='77777777-7777-4777-8777-777777777777';
  const f=nativeRoomMaterialFixture({dealerId,copyOf:'standard',capture:false});
  const base=f.profile.takes.find(take=>take.target==='4'&&take.startPose==='VILA'&&take.endPose==='VILA');
  if(!base)throw Error('Synthetic standard pose unavailable');
  const sha256=createHash('sha256').update('synthetic independent measured style').digest('hex');
  const profile={schemaVersion:1,id:`studio-${dealerId}-a11ce001`,kind:'measured',plane:structuredClone(f.profile.plane),
    card:structuredClone(f.profile.card),positions:structuredClone(f.profile.positions),measuredAt:'2026-11-03T00:00:00.000Z',
    takes:{[base.key]:{sha256,frames:84,startPose:'VILA',endPose:'VILA',contactFrame:52,landFrame:55,clearFrame:60}}};
  const line=f.project.lines.find(row=>row.dealerId===dealerId&&row.eventId===eventId);
  const variant={id:`${dealerId}.${eventId}.own-style`,label:'Synthetic style',priority:50,triggerIds:['played.ulf'],
    assetId:line.variants[0].assetId,videoGenerationId:videoId,selection:{rules:true,model:false,random:false},filmedProfile:profile};
  line.variants.push(variant);
  const trigger={id:'played.ulf',label:'Played phrase',category:'social',path:'context.chat.playedDealerPhrases',op:'includes',value:'Ulf Lundell'};
  f.project.triggers.push(trigger);
  const row=structuredClone(f.records.find(row=>row.sha256===base.sha256));
  row.id=videoId;row.sha256=sha256;row.pathname=`croupier/media/dealers/${dealerId}/review/uploads/${videoId}/${sha256}.mp4`;
  measuredFixtureRecord(row,{frames:84});f.records.push(row);
  const capture=()=>{
    f.presentation.playback.lines=structuredClone(f.project.lines);f.presentation.playback.triggers=[structuredClone(trigger)];f.recapture();
  };
  const inventory=()=>({families:[],videos:f.records.map(record=>({...record,dealer:record.classification.dealerId,
    bytes:record.size,available:true,integrity:'verified'}))});
  return {...f,dealerId,eventId,videoId,line,variant,profile,row,base,capture,inventory,resolve:()=>resolveNativeRoomGameMaterial(f.input,{version:2})};
}
