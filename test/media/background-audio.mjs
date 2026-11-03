import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,open,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {measureBackgroundAudio} from '../../packages/presentation/contracts/background-audio.mjs';
import {inspectVerifiedLayerFile} from '../../apps/studio/lib/layer-media-inspection.mjs';
import {backgroundWav as wav} from '../fixtures/background-audio.mjs';
test('WAV facts come from complete bounded PCM/float samples, including a sliced browser buffer',()=>{
  for(const bits of [16,24,32])for(const channels of [1,2]){
    const bytes=wav({bits,channels});assert.deepEqual(measureBackgroundAudio(bytes),{durationMs:250,sampleRate:8000,channels});
    const padded=new Uint8Array(bytes.length+8);padded.set(bytes,4);assert.equal(measureBackgroundAudio(padded.subarray(4,-4)).durationMs,250);
  }
  assert.equal(measureBackgroundAudio(wav({codec:3,bits:32})).durationMs,250);
});
test('truncation, duplicate format/data, mismatched sample layout and unsupported codecs are refused',()=>{
  const source=wav();
  for(const bytes of [source.subarray(0,-1),wav({codec:3,bits:16}),wav({codec:2}),wav({seconds:.05})])assert.throws(()=>measureBackgroundAudio(bytes));
  for(const [offset,value] of [[28,1],[32,1],[40,999999]]){const bytes=Buffer.from(source);bytes.writeUInt32LE(value,offset);assert.throws(()=>measureBackgroundAudio(bytes));}
  const duplicate=Buffer.concat([source,source.subarray(12,36)]);duplicate.writeUInt32LE(duplicate.length-8,4);assert.throws(()=>measureBackgroundAudio(duplicate));
  const trailing=Buffer.concat([source,Buffer.alloc(3)]);trailing.writeUInt32LE(trailing.length-8,4);assert.throws(()=>measureBackgroundAudio(trailing));
  const emptyData=Buffer.alloc(8);emptyData.write('data');const two=Buffer.concat([source.subarray(0,36),emptyData,source.subarray(36)]);two.writeUInt32LE(two.length-8,4);assert.throws(()=>measureBackgroundAudio(two));
});
test('the bounded server worker independently measures uploaded WAV bytes',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'scout-background-wav-')),path=join(directory,'fixture.wav'),bytes=wav({channels:2});
  let handle;
  try{
    await writeFile(path,bytes);handle=await open(path,'r');
    assert.deepEqual(await inspectVerifiedLayerFile(handle,{size:bytes.length,contentType:'audio/wav'}),{width:0,height:0,contentType:'audio/wav',audio:{durationMs:250,sampleRate:8000,channels:2}});
  }finally{await handle?.close();await rm(directory,{recursive:true,force:true});}
});
