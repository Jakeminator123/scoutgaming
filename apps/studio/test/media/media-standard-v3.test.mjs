import test from 'node:test';
import assert from 'node:assert/strict';
import {MEDIA_STANDARD_V3,validateMediaStandardV3,checkMediaStandardV3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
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
