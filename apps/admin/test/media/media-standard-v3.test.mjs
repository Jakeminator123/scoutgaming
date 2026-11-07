import test from 'node:test';
import assert from 'node:assert/strict';
import {MEDIA_STANDARD_V3,validateMediaStandardV3,checkMediaStandardV3,tablePlacementFor} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {NORDIC_J3_MANIFEST,STANDARD_J3_MANIFEST,STANDARD_BANK,T2_V2_MANIFEST} from '../fixtures/table-standard-manifests.mjs';
const sample=()=>({schemaVersion:1,standard:{...MEDIA_STANDARD_V3},kind:'background',assetVersion:'background-1',sha256:'a'.repeat(64),size:1234,contentType:'image/png',width:1920,height:1080,binding:{sceneCanvas:{width:1920,height:1080}}});
test('the standard version, asset version and JSON schema have independent meanings',()=>{
  const one=sample(),two={...sample(),assetVersion:'background-2',sha256:'b'.repeat(64)};
  assert.deepEqual(validateMediaStandardV3(one),one);assert.deepEqual(validateMediaStandardV3(two),two);
  assert.deepEqual(one.standard,two.standard);assert.notEqual(one.assetVersion,two.assetVersion);
  for(const assetVersion of [null,undefined,42])assert.throws(()=>validateMediaStandardV3({...one,assetVersion}));
});
test('metadata alone never passes verification, and altered bytes fail the same declaration',()=>{
  const manifest=sample();assert.equal(checkMediaStandardV3(manifest).status,'unverified');
  assert.equal(checkMediaStandardV3(manifest,{...manifest,sha256:'b'.repeat(64)}).status,'failed');
  assert.equal(checkMediaStandardV3(manifest,manifest).status,'passed');
  assert.throws(()=>validateMediaStandardV3({...manifest,checks:[{status:'passed'}]}));
  assert.equal(checkMediaStandardV3(null,manifest).status,'unverified');
});
test('videos bind exact dealer versions and measured frame/audio facts, never dealer names',()=>{
  const manifest={...sample(),kind:'dealer-video',contentType:'video/mp4',width:720,height:1280,
    video:{fps:24,frames:120,durationMs:5000,hasAudio:false},binding:{sceneCanvas:{width:1920,height:1080},dealerVersion:'ref-a',calibrationId:'geometry-a'}};
  const links={dealerVersion:'ref-a',calibrationId:'geometry-a',requireSilent:true};
  assert.equal(checkMediaStandardV3(manifest,manifest,links).status,'passed');
  assert.equal(checkMediaStandardV3(manifest,manifest,{...links,dealerVersion:'ref-b'}).status,'failed');
  assert.equal(checkMediaStandardV3(manifest,{...manifest,video:undefined},links).status,'unverified');
  assert.equal(checkMediaStandardV3(manifest,{...manifest,video:{...manifest.video,hasAudio:true}},links).status,'failed');
  assert.throws(()=>validateMediaStandardV3({...manifest,video:{...manifest.video,frames:240}}));
});
test('table/chair format facts do not prove contact or accept incompatible table geometry',()=>{
  const manifest={...sample(),kind:'chair',binding:{sceneCanvas:{width:1920,height:1080},tableId:'table-a',calibrationId:'geometry-a',transform:[1,0,0,1,50,20]}};
  assert.equal(checkMediaStandardV3(manifest,manifest,{tableId:'table-a',calibrationId:'geometry-a'}).status,'unverified');
  assert.equal(checkMediaStandardV3(manifest,manifest,{tableId:'table-b',calibrationId:'geometry-a'}).status,'failed');
  assert.throws(()=>validateMediaStandardV3({...manifest,binding:{...manifest.binding,transform:[0,0,0,0,0,0]}}));
  assert.throws(()=>validateMediaStandardV3({...manifest,standard:{...MEDIA_STANDARD_V3,revision:2}}));
});
// Standardbord (2026-11-05): a table graphic's manifest carries its placement per film bank, exact and whitelisted.
const placed=()=>structuredClone(T2_V2_MANIFEST);
test('a table manifest may carry placements per film bank; absent placements change nothing',()=>{
  assert.deepEqual(validateMediaStandardV3(placed()),placed());
  const {placements:_omit,...plain}=placed();
  assert.deepEqual(validateMediaStandardV3(plain),plain);
  assert.deepEqual(checkMediaStandardV3(plain,plain,{filmBank:STANDARD_BANK}).checks.find(row=>row.id==='placement'),
    {id:'placement',status:'unverified',detail:'Placering och fysisk passning behöver granskas i den bundna scenen.'});
  for(const manifest of [STANDARD_J3_MANIFEST,NORDIC_J3_MANIFEST])assert.deepEqual(validateMediaStandardV3(structuredClone(manifest)),structuredClone(manifest));
});
test('placements are exact: unknown keys, other kinds, duplicate banks and out-of-range values are refused',()=>{
  const broken=[
    value=>{value.placements[0].extra=1;},
    value=>{value.placements[0].desktop.table.depth=1;},
    value=>{value.placements[0].geometry.desktop.seats.pop();},
    value=>{value.placements[0].geometry.mobile.autoScale.adjust.chips.dy=.9;},
    value=>{value.placements[0].mobile.table.width=9;},
    value=>{value.placements[0].measuredAt='2026-11-31';},
    value=>{value.placements[0].measuredAt='2026-11-05T10:00:00Z';},
    value=>{value.placements[0].method='godkänd';},
    value=>{value.placements[0].filmBank='Standard';},
    value=>{value.placements[0].dealerSplit={y:1};},
    value=>{value.placements[0].contactY=0;},
    value=>{value.placements[0].note='<b>';},
    value=>{value.placements.push(structuredClone(value.placements[0]));},
    value=>{value.placements=[];},
    value=>{value.kind='chair';},
    value=>{value.placements[0].geometry.desktop.tableId='00000000-0000-4000-8000-000000000000';},
  ];
  for(const [index,change] of broken.entries()){const value=placed();change(value);assert.throws(()=>validateMediaStandardV3(value),undefined,'case '+index);}
});
test('a placement measured for the dealer\'s film bank on these bytes is Uppmätt; a proposal or another bank is not',()=>{
  const manifest=placed(),bank={filmBank:STANDARD_BANK,filmBankLabel:'Standard'};
  const placement=report=>report.checks.find(row=>row.id==='placement');
  assert.deepEqual(placement(checkMediaStandardV3(manifest,manifest,bank)),{id:'placement',status:'passed',detail:'Uppmätt placering för filmbanken Standard (2026-11-05).'});
  assert.equal(tablePlacementFor(manifest,STANDARD_BANK).method,'uppmätt');
  assert.equal(placement(checkMediaStandardV3(manifest,manifest,{filmBank:'kevin-dragan-f15b2af1'})).status,'unverified');
  assert.equal(placement(checkMediaStandardV3(manifest,manifest)).status,'unverified');
  manifest.placements[0].method='förslag';
  assert.deepEqual(placement(checkMediaStandardV3(manifest,manifest,bank)),{id:'placement',status:'unverified',detail:'Föreslagen placering för filmbanken Standard (2026-11-05); den är inte uppmätt.'});
  // Bytes still decide: a placement never makes another file pass.
  assert.equal(checkMediaStandardV3(placed(),{...placed(),sha256:'b'.repeat(64)},bank).status,'failed');
});
