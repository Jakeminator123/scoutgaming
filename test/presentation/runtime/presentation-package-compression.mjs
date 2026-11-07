import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync,brotliCompressSync,constants} from 'node:zlib';
import {createSeedProject,defaultPresentationLane} from '../../../packages/presentation/contracts/studio-model.mjs';
import {buildPresentationPackage,validatePresentationPackage,retainFrozenBackgroundExperiences} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {compactBackgroundExperience,validateBackgroundExperience} from '../../../packages/presentation/contracts/background-experience.mjs';
import {resolveBackgroundAnimationProfile} from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import {PRESENTATION_PACKAGE_LIMIT,PRESENTATION_PACKAGE_READ_LIMIT,PRESENTATION_PACKAGE_READ_NODE_LIMIT,PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT,PRESENTATION_PACKAGE_TOO_LARGE,presentationPackageSize,presentationPackageSizeText} from '../../../packages/presentation/contracts/presentation-package-size.mjs';
import {fullBackgroundExperienceFixture} from '../../fixtures/background-experience-full.mjs';
import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';
import {encodePresentationPackage,decodePresentationPackage,withPackagePresentation,readPackagePresentation,runWithPresentationMemo,
  runWithPresentationPackageLimits,presentationRewriteLimits,presentationPackageMeasure,LEGACY_WRITE_LIMITS,LARGE_WRITE_LIMITS} from '../../../packages/presentation/server/presentation-package.mjs';
import {filmedPresentationFixture} from '../../fixtures/filmed-presentation.mjs';
import { nativeRoomMaterialFixture } from '../../fixtures/native-room-game-material.mjs';
import { EXTENDED_PRESENTATION_FORMAT, EXTENDED_PRESENTATION_DATA_LIMIT, LARGE_BRANDING_LIMIT, PRESENTATION_BRANDING_READ_LIMIT, isExtendedPresentationEnvelope, validatePresentationBranding } from '../../../packages/presentation/server/presentation-storage.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const small=()=>{const project=createSeedProject();project.lanes=[defaultPresentationLane('astrid')];return buildPresentationPackage(project,[project.lanes[0].id],[]);};
const invalid=error=>error.statusCode===503;
const brotli=(bytes,mode)=>brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:11,[constants.BROTLI_PARAM_MODE]:mode}}).toString('base64url');
function boundaryPresentation(noteLength=36){
  const value=filmedPresentationFixture();
  // Preserve the historical codec-boundary package, before persona capture.
  // The ordinary filmed fixture above/below exercises the new persona fields.
  for(const row of value.registeredDealers){delete row.personaProfile;delete row.personaRevision;}
  // Deterministic synthetic source notes cross the text-mode boundary while
  // the alternative remains within it. No production publication is copied.
  value.playback.media.filter(row=>row.classification.kind==='action').forEach((row,index)=>{
    row.classification.notes+=' '+digest('codec-boundary:5:'+index).slice(0,noteLength);
  });
  return value;
}
test('old small gzip envelope remains byte-identical and decodes unchanged',()=>{
  const value=small(),bytes=Buffer.from(canonicalStudioJson(value)),expected={format:'croupier-lanes-v1',encoding:'gzip-base64url',sha256:digest(bytes),data:gzipSync(bytes).toString('base64url')};
  assert.deepEqual(encodePresentationPackage(value),expected);assert.deepEqual(decodePresentationPackage(expected),value);
});
test('35 exact filmed takes, idle, source facts and two layers fit without removing any field',()=>{
  const value=filmedPresentationFixture(),bytes=Buffer.from(canonicalStudioJson(value));
  assert.equal(value.playback.media.length,36);assert.equal(value.assets.length,2);
  assert.ok(gzipSync(bytes).toString('base64url').length>6500);
  const envelope=encodePresentationPackage(value);assert.equal(envelope.encoding,'br-base64url');assert.ok(envelope.data.length<=7400);
  assert.equal(envelope.data,brotli(bytes,constants.BROTLI_MODE_TEXT),'already valid Brotli packages retain their historical bytes');
  assert.equal(envelope.sha256,digest(bytes));assert.equal(canonicalStudioJson(decodePresentationPackage(envelope)),bytes.toString('utf8'));
  assert.ok(Buffer.byteLength(canonicalStudioJson(withPackagePresentation({name:'Fixture'},value)))<=8000);
});

test('alternate Brotli mode fits a text-overflow package without changing any frozen content',()=>{
  const value=boundaryPresentation(),before=structuredClone(value),bytes=Buffer.from(canonicalStudioJson(value));
  assert.ok(gzipSync(bytes).toString('base64url').length>6500);
  assert.ok(brotli(bytes,constants.BROTLI_MODE_TEXT).length>7400,'fixture must exercise text overflow');
  assert.ok(brotli(bytes,constants.BROTLI_MODE_FONT).length<=7400,'fixture must fit the existing decoder limit');
  const envelope=encodePresentationPackage(value),decoded=decodePresentationPackage(envelope);
  assert.equal(envelope.encoding,'br-base64url');assert.ok(envelope.data.length<=7400);assert.equal(envelope.sha256,digest(bytes));
  assert.deepEqual(decoded,value);assert.deepEqual(decoded.playback.media,before.playback.media);assert.deepEqual(decoded.assets,before.assets);
  assert.equal(canonicalStudioJson(decoded),bytes.toString('utf8'));assert.deepEqual(value,before,'encoding cannot mutate source content');
  assert.ok(Buffer.byteLength(canonicalStudioJson(withPackagePresentation({name:'Fixture'},value)))<=8000);
});

test('a package too large for both Brotli modes remains rejected without stripping content',()=>{
  const value=boundaryPresentation(64),before=structuredClone(value),bytes=Buffer.from(canonicalStudioJson(value));
  assert.ok(bytes.length<256*1024);assert.ok(gzipSync(bytes).toString('base64url').length>6500);
  for(const mode of [constants.BROTLI_MODE_TEXT,constants.BROTLI_MODE_FONT])assert.ok(brotli(bytes,mode).length>7400);
  assert.throws(()=>encodePresentationPackage(value),error=>error.statusCode===413);assert.deepEqual(value,before);
});
test('both codecs reject corruption, swapped encoding, wrong hash and oversized data',()=>{
  for(const original of [encodePresentationPackage(small()),encodePresentationPackage(filmedPresentationFixture())]){
    for(const patch of [{sha256:'0'.repeat(64)},{data:'not_valid_data'},{encoding:'unknown'},{data:original.data+'='},
      {encoding:original.encoding==='gzip-base64url'?'br-base64url':'gzip-base64url'},
      {data:'A'.repeat(original.encoding==='gzip-base64url'?6501:7401)}])assert.throws(()=>decodePresentationPackage({...original,...patch}),invalid);
  }
});
test('both codecs enforce bounded expansion, canonical JSON and full input consumption',()=>{
  for(const [encoding,compress]of [['gzip-base64url',gzipSync],['br-base64url',brotliCompressSync]]){
    const envelope=bytes=>({format:'croupier-lanes-v1',encoding,sha256:digest(bytes),data:compress(bytes).toString('base64url')});
    assert.throws(()=>decodePresentationPackage(envelope(Buffer.alloc(PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT+1,32))),invalid);
    assert.throws(()=>decodePresentationPackage(envelope(Buffer.from(JSON.stringify(small(),null,2)))),invalid);
    const valid=envelope(Buffer.from(canonicalStudioJson(small())));
    assert.throws(()=>decodePresentationPackage({...valid,data:Buffer.concat([Buffer.from(valid.data,'base64url'),Buffer.from('trailing')]).toString('base64url')}),invalid);
  }
});
test('total branding guard stays at 8000 bytes for either encoding',()=>{
  for(const presentation of [small(),filmedPresentationFixture(),boundaryPresentation()])assert.throws(()=>withPackagePresentation({name:'x'.repeat(8000)},presentation),error=>error.statusCode===413);
});

test('extended v2 is explicit, lossless and bounded; legacy limits never grow',()=>{
  const {presentation}=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
  assert.throws(()=>encodePresentationPackage(presentation),error=>error.statusCode===413);
  assert.throws(()=>encodePresentationPackage(presentation,{allowExtended:'true'}),error=>error.statusCode===413);
  const envelope=encodePresentationPackage(presentation,{allowExtended:true});
  assert.equal(envelope.format,EXTENDED_PRESENTATION_FORMAT);assert.equal(envelope.encoding,'br-base64url');
  assert.ok(envelope.data.length>7400&&envelope.data.length<=EXTENDED_PRESENTATION_DATA_LIMIT);
  assert.deepEqual(decodePresentationPackage(envelope),presentation);
  assert.deepEqual(encodePresentationPackage(small(),{allowExtended:true}),encodePresentationPackage(small()));
  for(const patch of [{format:'croupier-lanes-v1'},{encoding:'gzip-base64url'},{sha256:'0'.repeat(64)},
    {data:'A'.repeat(PRESENTATION_PACKAGE_READ_LIMIT+1)},
    {data:Buffer.concat([Buffer.from(envelope.data,'base64url'),Buffer.from('trailing')]).toString('base64url')}])
    assert.throws(()=>decodePresentationPackage({...envelope,...patch}),invalid);
  const branding=withPackagePresentation({name:'Synthetic'},presentation,{allowExtended:true});
  assert.deepEqual(validatePresentationBranding(branding),branding);
  assert.throws(()=>withPackagePresentation({name:'x'.repeat(8000)},presentation,{allowExtended:true}),error=>error.statusCode===413);
  // The reader bound is the engine's v51 packageLimit; past it the envelope is not extended and 8000 bytes apply.
  assert.deepEqual(validatePresentationBranding({...branding,_scoutPresentation:{...envelope,data:'A'.repeat(PRESENTATION_PACKAGE_READ_LIMIT)},name:'x'.repeat(2500)}).name,'x'.repeat(2500));
  assert.throws(()=>validatePresentationBranding({...branding,_scoutPresentation:{...envelope,data:'A'.repeat(PRESENTATION_PACKAGE_READ_LIMIT+1)},name:'x'.repeat(2500)}));
  assert.throws(()=>validatePresentationBranding({name:'x'.repeat(8000)}));
});

test('frozen studio landings cost little and a package with three new dealers still fits the extended envelope',()=>{
  const dealers=['jakob-2','jakob-3','jakob-4'].map((dealerId,index)=>nativeRoomMaterialFixture({dealerId,copyOf:'standard',capture:false,idOffset:1000*(index+1)}));
  const [primary]=dealers,lane=primary.presentation.lanes[0];
  lane.dealers=dealers.map(f=>f.presentation.registeredDealers[0].id);lane.layers.dealer.allowed=[...lane.dealers];
  for(const f of dealers.slice(1)){
    primary.presentation.registeredDealers.push(...f.presentation.registeredDealers);
    primary.presentation.playback.lines.push(...f.presentation.playback.lines);primary.records.push(...f.records);
  }
  const value=primary.presentation,envelope=encodePresentationPackage(value,{allowExtended:true});
  assert.equal(envelope.format,EXTENDED_PRESENTATION_FORMAT);assert.ok(envelope.data.length<=EXTENDED_PRESENTATION_DATA_LIMIT);
  assert.deepEqual(decodePresentationPackage(envelope).registeredDealers.map(row=>row.filmedProfile.id),value.registeredDealers.map(row=>row.filmedProfile.id));
  const without=structuredClone(value);for(const row of without.registeredDealers)delete row.filmedProfile;
  // The profile repeats its clips' hashes, which the package already carries.
  assert.ok(envelope.data.length-encodePresentationPackage(without,{allowExtended:true}).data.length<1500);
});

// Synthetic packages for the size and read measurements below: registered dealers copied from
// PAOW's landings (no real media) and environments with a full background experience each.
const chars=value=>brotli(Buffer.from(typeof value==='string'?value:canonicalStudioJson(value)),constants.BROTLI_MODE_TEXT).length;
function syntheticPackage({dealers=2,experiences=0,compact=false}={}){
  const banks=Array.from({length:dealers},(_,index)=>nativeRoomMaterialFixture({dealerId:'jakob-'+(index+2),copyOf:'standard',capture:false,idOffset:1000*(index+1)}));
  const [primary]=banks,value=primary.presentation,lane=value.lanes[0];
  lane.dealers=banks.map(f=>f.presentation.registeredDealers[0].id);lane.layers.dealer.allowed=[...lane.dealers];
  for(const f of banks.slice(1)){value.registeredDealers.push(...f.presentation.registeredDealers);value.playback.lines.push(...f.presentation.playback.lines);primary.records.push(...f.records);}
  value.playback.media=primary.records;
  for(let index=0;index<experiences;index++){
    const {experience,assets,background}=fullBackgroundExperienceFixture({seed:'miljo-'+index});
    value.lanes.push({...structuredClone(lane),id:'miljo-'+index,label:'Miljö '+(index+1),
      layers:{...structuredClone(lane.layers),background:{enabled:true,mode:'image',default:background.id,allowed:[background.id]}},
      backgroundExperience:compact?compactBackgroundExperience(experience):experience});
    value.assets.push(...assets);
  }
  return validatePresentationPackage(value);
}

test('a full background experience keeps its meaning with four-decimal geometry and costs fewer characters',t=>{
  const {experience,assets,background}=fullBackgroundExperienceFixture(),compact=compactBackgroundExperience(experience);
  const before=Buffer.from(canonicalStudioJson(experience)),after=Buffer.from(canonicalStudioJson(compact));
  // Today's format: 12 zones, 12 effects and 4 motion clips, about 10 282 bytes.
  assert.equal(experience.profile.zones.length,12);assert.equal(experience.profile.effects.length,12);
  assert.equal(experience.profile.effects.filter(row=>row.clip).length,4);assert.ok(before.length>10000&&before.length<10600);
  t.diagnostic(`upplevelse: ${before.length} → ${after.length} byte JSON, ${chars(before.toString())} → ${chars(after.toString())} komprimerade tecken`);
  assert.ok(after.length<=before.length*.87);assert.ok(chars(after.toString())<=chars(before.toString())*.85);
  validateBackgroundExperience(compact,{assets,allowed:[background.id]});
  assert.ok(resolveBackgroundAnimationProfile(compact.profile,compact.profile.source).effects.every(row=>row.status==='ready'));
  // Only zone geometry changes: identities, texts, effects, clips, triggers and media are the same.
  const withoutGeometry=value=>{
    const copy=structuredClone(value);
    for(const zone of copy.profile.zones){delete zone.rect;delete zone.anchor;zone.mask=Boolean(zone.mask);}
    for(const effect of copy.profile.effects)if(effect.clip)delete effect.clip.zoneRect;
    return copy;
  };
  assert.deepEqual(withoutGeometry(compact),withoutGeometry(experience));
  for(const [index,zone] of compact.profile.zones.entries()){
    const was=experience.profile.zones[index];
    const pairs=[...zone.rect.map((n,i)=>[n,was.rect[i]]),...zone.anchor.map((n,i)=>[n,was.anchor[i]]),
      ...(zone.mask?.polygons.flatMap((points,p)=>points.flatMap((point,q)=>point.map((n,k)=>[n,was.mask.polygons[p][q][k]]))) ?? [])];
    for(const [n,original] of pairs){assert.match(JSON.stringify(n),/^(0|1)(\.\d{1,4})?$/);assert.ok(Math.abs(n-original)<=1e-4);}
  }
  for(const effect of compact.profile.effects)if(effect.clip)assert.deepEqual(effect.clip.zoneRect,compact.profile.zones.find(zone=>zone.id===effect.zoneId).rect);
  assert.equal(canonicalStudioJson(compactBackgroundExperience(compact)),after.toString(),'compaction is idempotent');
  // Rounding that the validator would refuse keeps the exact input.
  const tiny=structuredClone(experience),zone=tiny.profile.zones.find(row=>row.mask);
  zone.mask.polygons=[[[0,0],[1,0],[.5,.00012]]];
  assert.equal(compactBackgroundExperience(tiny),tiny);
});

test('the writer freezes the compact experience and old full-precision packages read exactly as before',()=>{
  const {experience,assets,background}=fullBackgroundExperienceFixture({seed:'writer'});
  const project=createSeedProject(),lane=defaultPresentationLane(project.dealers[0].id);
  lane.layers.background={enabled:true,mode:'image',default:background.id,allowed:[background.id]};lane.backgroundExperience=experience;
  project.lanes=[lane];project.layerAssets=assets;
  const saved=structuredClone(project),pack=buildPresentationPackage(project,[lane.id],assets);
  assert.deepEqual(pack.lanes[0].backgroundExperience,compactBackgroundExperience(experience));
  assert.deepEqual(project,saved,'the saved environment keeps its exact values');
  const envelope=encodePresentationPackage(pack,{allowExtended:true});
  assert.deepEqual(decodePresentationPackage(envelope),pack);
  // A package frozen before this change carries the exact experience; its envelope and reading are unchanged.
  const old=validatePresentationPackage({...pack,lanes:[{...pack.lanes[0],backgroundExperience:experience}]});
  const bytes=Buffer.from(canonicalStudioJson(old)),stored=encodePresentationPackage(old,{allowExtended:true}),read=decodePresentationPackage(stored);
  assert.equal(stored.sha256,digest(bytes));assert.deepEqual(read,old);assert.deepEqual(read.lanes[0].backgroundExperience,experience);
  // The old experience and the new capture are the same environment for a new room in the lane.
  assert.deepEqual(compactBackgroundExperience(read.lanes[0].backgroundExperience),pack.lanes[0].backgroundExperience);
  // A new capture of the unchanged experience keeps the frozen bytes, so the presentation is unchanged.
  assert.equal(canonicalStudioJson(retainFrozenBackgroundExperiences(pack,read)),canonicalStudioJson(old));
  assert.equal(retainFrozenBackgroundExperiences(pack,null),pack);
  const edited=structuredClone(project);edited.lanes[0].backgroundExperience.profile.zones[0].label='Ny lampa';
  const next=retainFrozenBackgroundExperiences(buildPresentationPackage(edited,[lane.id],assets),read);
  assert.deepEqual(next.lanes[0].backgroundExperience,compactBackgroundExperience(edited.lanes[0].backgroundExperience),'an edit freezes compact');
});

test('a publication that does not fit names its code, current size and limit',()=>{
  const tooLarge=(measure,limit)=>error=>{
    assert.equal(error.statusCode,413);assert.equal(error.code,PRESENTATION_PACKAGE_TOO_LARGE);
    assert.equal(error.details.measure,measure);assert.equal(error.details.limit,limit);assert.ok(error.details.size>limit);
    assert.deepEqual(presentationPackageSize(error.details),error.details);
    return true;
  };
  // Compressed: incompressible synthetic notes on the action takes.
  const {presentation}=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
  presentation.playback.media.filter(row=>row.classification.kind==='action').forEach((row,index)=>{
    row.classification.notes=Array.from({length:16},(_,part)=>digest(`size-limit:${index}:${part}`)).join(' ');
  });
  // The writer's limit is explicit: 30 720 (020 storage, engine without packageLimit) refuses
  // what the engine's 122 880 accepts (presentation-runtime-readiness.mjs chooses which applies).
  assert.throws(()=>encodePresentationPackage(presentation,{allowExtended:true,limit:EXTENDED_PRESENTATION_DATA_LIMIT}),tooLarge('compressed',EXTENDED_PRESENTATION_DATA_LIMIT));
  assert.ok(encodePresentationPackage(presentation,{allowExtended:true,limit:PRESENTATION_PACKAGE_LIMIT}).data.length>EXTENDED_PRESENTATION_DATA_LIMIT);
  // Without an explicit limit or a limit context nobody gets more than 30 720.
  assert.throws(()=>encodePresentationPackage(presentation,{allowExtended:true}),tooLarge('compressed',EXTENDED_PRESENTATION_DATA_LIMIT));
  assert.throws(()=>encodePresentationPackage(presentation),tooLarge('compressed',7400));
  // Uncompressed: three registered dealers and one environment pass 256 KiB of JSON.
  assert.throws(()=>encodePresentationPackage(syntheticPackage({dealers:3,experiences:1}),{allowExtended:true}),tooLarge('uncompressed',256*1024));
  // The whole branding: the company's own fields are bounded to 8000 bytes.
  assert.throws(()=>withPackagePresentation({name:'x'.repeat(8000)},small()),tooLarge('branding',8000));
  assert.equal(presentationPackageSizeText({size:30812,limit:30720,measure:'compressed'}),'Den publicerade versionen blir för stor: 30\u00a0812 av högst 30\u00a0720 tecken.');
  for(const value of [null,{size:1,limit:2,measure:'compressed'},{size:3,limit:2,measure:'other'},{size:'3',limit:2,measure:'branding'}])assert.equal(presentationPackageSize(value),null);
});

test('package size per area and the engine read time at the uncompressed limit',t=>{
  const full=syntheticPackage({dealers:2,experiences:3}),compact=syntheticPackage({dealers:2,experiences:3,compact:true}),total=chars(full);
  const without=change=>{const copy=structuredClone(full);change(copy);return total-chars(copy);};
  const areas={
    'upplevelser (3)':without(value=>{for(const lane of value.lanes)delete lane.backgroundExperience;}),
    'klipp (playback.media)':without(value=>{value.playback.media=[];}),
    'repliker (playback.lines)':without(value=>{value.playback.lines=[];}),
    'dealers (registeredDealers)':without(value=>{value.registeredDealers=[];}),
    'material (assets)':without(value=>{value.assets=[];}),
  };
  t.diagnostic(`syntetiskt paket, 2 dealers och 3 miljöer med upplevelse: ${Buffer.byteLength(canonicalStudioJson(full))} byte JSON, ${total} tecken; kompakt: ${chars(compact)} tecken`);
  for(const [area,cost] of Object.entries(areas))t.diagnostic(`  ${area}: ${cost} tecken`);
  assert.ok(chars(compact)<total);
  // The writer bounds the unpacked JSON to 256 KiB whatever the compressed size: time a package near that bound.
  const largest=syntheticPackage({dealers:3}),bytes=Buffer.byteLength(canonicalStudioJson(largest));
  assert.ok(bytes>240*1024&&bytes<=256*1024);
  const pack={lanes:largest.lanes.map(lane=>lane.id),branding:{_scoutPresentation:encodePresentationPackage(largest,{allowExtended:true})}};
  const times=Array.from({length:5},()=>{const start=performance.now();assert.equal(readPackagePresentation(pack).lanes.length,1);return performance.now()-start;}).sort((a,b)=>a-b);
  t.diagnostic(`läsning (readPackagePresentation) av ${bytes} byte JSON, ${pack.branding._scoutPresentation.data.length} tecken: median ${times[2].toFixed(1)} ms`);
  assert.ok(times[2]<1000);
});

// v51: every reader (engine, Admin, worker) takes up to 1 048 576 bytes of JSON in an envelope of up to
// 262 144 characters, while the writer still refuses more than 262 144 bytes of JSON until Admin negotiates v51.
const readerEnvelope=value=>{
  const bytes=Buffer.from(canonicalStudioJson(value));
  return {bytes,envelope:{format:EXTENDED_PRESENTATION_FORMAT,encoding:'br-base64url',sha256:digest(bytes),data:brotli(bytes,constants.BROTLI_MODE_TEXT)}};
};
test('the reader takes a package of up to 1 MiB of JSON that the writer still refuses, and refuses a larger one',t=>{
  const large=syntheticPackage({dealers:11}),{bytes,envelope}=readerEnvelope(large);
  assert.ok(bytes.length>PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT*.75&&bytes.length<=PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT,`fixture ${bytes.length} byte`);
  assert.ok(envelope.data.length>EXTENDED_PRESENTATION_DATA_LIMIT&&envelope.data.length<=PRESENTATION_PACKAGE_LIMIT);
  assert.equal(isExtendedPresentationEnvelope(envelope),true);
  const pack={lanes:large.lanes.map(lane=>lane.id),branding:{name:'Syntetisk',_scoutPresentation:envelope}};
  assert.deepEqual(validatePresentationBranding(pack.branding),pack.branding);
  const times=Array.from({length:3},()=>{const start=performance.now();assert.equal(readPackagePresentation(pack).registeredDealers.length,11);return performance.now()-start;}).sort((a,b)=>a-b);
  t.diagnostic(`läsning (readPackagePresentation) av ${bytes.length} byte JSON, ${envelope.data.length} tecken: median ${times[1].toFixed(1)} ms`);
  assert.ok(times[1]<4000);
  assert.equal(canonicalStudioJson(decodePresentationPackage(envelope)),bytes.toString('utf8'));
  // Without v51's limits the writer keeps 20 000 JSON values and 262 144 bytes (413 naming the one exceeded).
  assert.throws(()=>encodePresentationPackage(large,{allowExtended:true,limit:PRESENTATION_PACKAGE_LIMIT}),
    error=>error.statusCode===413&&error.details.measure==='nodes'&&error.details.limit===20000&&error.details.size>20000);
  const four=syntheticPackage({dealers:4}),fourBytes=Buffer.byteLength(canonicalStudioJson(four));
  assert.throws(()=>encodePresentationPackage(four,{allowExtended:true,limit:PRESENTATION_PACKAGE_LIMIT}),
    error=>error.statusCode===413&&error.details.measure==='uncompressed'&&error.details.limit===256*1024&&error.details.size===fourBytes);
  assert.deepEqual(decodePresentationPackage(readerEnvelope(four).envelope),four);
  // One package past the reader bound: the decoder stops at 1 MiB of output.
  // (Its text is plain JSON.stringify: the canonical form itself stops at 1 MiB.)
  const overBytes=Buffer.from(JSON.stringify(syntheticPackage({dealers:14})));
  const over={format:EXTENDED_PRESENTATION_FORMAT,encoding:'br-base64url',sha256:digest(overBytes),data:brotli(overBytes,constants.BROTLI_MODE_TEXT)};
  assert.ok(overBytes.length>PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT&&over.data.length<=PRESENTATION_PACKAGE_READ_LIMIT);
  assert.throws(()=>decodePresentationPackage(over),invalid);
});

// v51 writer: only under limits that carry the engine's packageOutputLimit and packageNodeLimit does the
// writer take more than 262 144 bytes or 20 000 values; an overflow those limits would take marks the preparation.
test('the writer takes up to 1 MiB of JSON only under v51 limits and marks a preparation that v51 would take',()=>{
  const large=syntheticPackage({dealers:11}),bytes=Buffer.byteLength(canonicalStudioJson(large));
  const wide={packageLimit:PRESENTATION_PACKAGE_LIMIT,brandingLimit:LARGE_BRANDING_LIMIT,outputLimit:PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT,nodeLimit:PRESENTATION_PACKAGE_READ_NODE_LIMIT};
  const written=runWithPresentationPackageLimits({limits:wide,overflowed:false},()=>withPackagePresentation({name:'Bolaget'},large,{allowExtended:true}));
  const envelope=written._scoutPresentation;
  assert.equal(envelope.format,EXTENDED_PRESENTATION_FORMAT);assert.equal(envelope.sha256,digest(Buffer.from(canonicalStudioJson(large))));
  assert.deepEqual(decodePresentationPackage(envelope),large);assert.ok(bytes>256*1024);
  // Under the legacy limits the same preparation is marked, so prepareWithinPackageLimit runs it again under v51's.
  const legacy={limits:LEGACY_WRITE_LIMITS,overflowed:false};
  assert.throws(()=>runWithPresentationPackageLimits(legacy,()=>encodePresentationPackage(large,{allowExtended:true})),error=>error.statusCode===413&&error.details.measure==='nodes');
  assert.equal(legacy.overflowed,true);
  // Without allowExtended nothing is marked and the limits stay 262 144 and 20 000 whatever is asked.
  const plain={limits:wide,overflowed:false};
  assert.throws(()=>runWithPresentationPackageLimits(plain,()=>encodePresentationPackage(large)),error=>error.statusCode===413&&error.details.limit===20000);
  assert.equal(plain.overflowed,false);
  // Past what v51 reads nothing helps: 413 without a mark. Limits outside the bounds are refused.
  for(const options of [{outputLimit:PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT+1},{nodeLimit:PRESENTATION_PACKAGE_READ_NODE_LIMIT+1},{outputLimit:1000},{nodeLimit:'20000'}])
    assert.throws(()=>encodePresentationPackage(small(),{allowExtended:true,...options}),error=>error.statusCode===422);
  // A rewrite of a published package over 262 144 bytes keeps v51's limits wherever it runs (presentationRewriteLimits).
  assert.deepEqual(presentationRewriteLimits(written),{...LARGE_WRITE_LIMITS,outputLimit:PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT,nodeLimit:PRESENTATION_PACKAGE_READ_NODE_LIMIT});
  const smallBranding=withPackagePresentation({name:'Bolaget'},filmedPresentationFixture());
  assert.deepEqual(presentationRewriteLimits(smallBranding),LEGACY_WRITE_LIMITS);
  // The measure that readiness compares with the engine's limits.
  assert.deepEqual(presentationPackageMeasure(large),{bytes,nodes:33906});
});

// The memo of decoded packages (runWithPresentationMemo) keeps at most 16 MiB of their JSON, so 1 MiB packages cannot fill a reader's memory.
test('the decoded-package memo drops the oldest packages past 16 MiB of JSON and keeps the newest',()=>{
  const value=filmedPresentationFixture(),envelope=encodePresentationPackage(value),pack={lanes:value.lanes.map(lane=>lane.id),branding:{_scoutPresentation:envelope}};
  const memo=new Map(Array.from({length:20},(_,index)=>['old-'+index,{envelope:{data:'x',encoding:'br-base64url',format:'croupier-lanes-v1'},presentation:{},size:1024*1024}]));
  const read=runWithPresentationMemo(memo,()=>readPackagePresentation(pack));
  assert.deepEqual(read,value);assert.ok(memo.has(envelope.sha256));assert.equal(memo.has('old-0'),false);
  const total=[...memo.values()].reduce((sum,entry)=>sum+entry.size,0);
  assert.ok(total<=16*1024*1024&&memo.size===16,`${memo.size} paket, ${total} byte`);
  assert.equal(runWithPresentationMemo(memo,()=>readPackagePresentation(pack)),read);
});

// The engine (readPackagePresentation/decodePresentationPackage) reads envelopes over the old
// 30 720 characters up to its advertised packageLimit (v51: 262 144) and refuses longer ones; old packages read as before.
test('the reader accepts envelopes up to packageLimit 262144 and refuses longer ones; old envelopes are unchanged',()=>{
  const {presentation}=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
  presentation.playback.media.filter(row=>row.classification.kind==='action').forEach((row,index)=>{
    row.classification.notes=Array.from({length:16},(_,part)=>digest(`reader-limit:${index}:${part}`)).join(' ');
  });
  const bytes=Buffer.from(canonicalStudioJson(presentation)),sha256=digest(bytes);
  // The writer's own envelope just over 30 720 characters, and a valid weaker Brotli stream of
  // the same bytes near 100 000 characters (the decoder accepts any exact stream of them).
  const written=encodePresentationPackage(presentation,{allowExtended:true,limit:PRESENTATION_PACKAGE_LIMIT});
  const weak=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:0,[constants.BROTLI_PARAM_LGWIN]:10}}).toString('base64url');
  assert.ok(written.data.length>EXTENDED_PRESENTATION_DATA_LIMIT&&weak.length>90000&&weak.length<=PRESENTATION_PACKAGE_LIMIT);
  for(const envelope of [written,{format:EXTENDED_PRESENTATION_FORMAT,encoding:'br-base64url',sha256,data:weak}]){
    assert.equal(isExtendedPresentationEnvelope(envelope),true);
    assert.deepEqual(decodePresentationPackage(envelope),presentation);
    const pack={lanes:presentation.lanes.map(lane=>lane.id),branding:{name:'Syntetisk',_scoutPresentation:envelope}};
    assert.deepEqual(readPackagePresentation(pack),presentation);assert.deepEqual(validatePresentationBranding(pack.branding),pack.branding);
  }
  // Exactly at the bound the envelope is extended; one character more is not, and the decoder refuses it.
  const at={...written,data:'A'.repeat(PRESENTATION_PACKAGE_READ_LIMIT)},over={...written,data:'A'.repeat(PRESENTATION_PACKAGE_READ_LIMIT+4)};
  assert.equal(isExtendedPresentationEnvelope(at),true);assert.equal(isExtendedPresentationEnvelope({...written,data:'A'.repeat(PRESENTATION_PACKAGE_READ_LIMIT+1)}),false);
  assert.throws(()=>decodePresentationPackage(over),invalid);
  // The whole branding is read up to 270 336 bytes with at most 8 000 of the company's own; 026 stores 131 072.
  assert.throws(()=>validatePresentationBranding({_scoutPresentation:at,name:'x'.repeat(8000)}));
  assert.equal(LARGE_BRANDING_LIMIT,131072);assert.equal(PRESENTATION_BRANDING_READ_LIMIT,270336);
  // Old envelopes keep their exact bytes and read unchanged.
  const old=encodePresentationPackage(filmedPresentationFixture());
  assert.deepEqual(encodePresentationPackage(filmedPresentationFixture(),{allowExtended:true}),old);
  assert.deepEqual(decodePresentationPackage(old),filmedPresentationFixture());
  // The writer's limit is a bounded integer: never above the reader bound or below the Brotli bound.
  for(const limit of [PRESENTATION_PACKAGE_LIMIT+1,7399,'30720',30720.5])assert.throws(()=>encodePresentationPackage(small(),{allowExtended:true,limit}),error=>error.statusCode===422);
});
