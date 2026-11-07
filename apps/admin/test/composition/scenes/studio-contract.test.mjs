import { PROBE_MODELS, validateProbePolicy } from '../../../../../packages/presentation/contracts/probe-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import contract from '../../../../../packages/presentation/contracts/policies/studio-contract.json' with { type: 'json' };
import schema from '../../../../../packages/presentation/contracts/schemas/video.schema.json' with { type: 'json' };
import seed from '../../../../../packages/presentation/contracts/policies/project.seed.json' with { type: 'json' };
import { validateVideoMetadata, videoFitsLine, videoFitsEvent } from '../../../../../packages/presentation/contracts/video-intake.mjs';
import {readClassifications} from '../../../lib/video-local-readers.mjs';
import { loadVideoRegistry } from '../../fixtures/local-video-registry.mjs';
import {ROULETTE_MEDIA_EVENTS} from '../../../../../packages/presentation/contracts/roulette-media.mjs';
import {blackjackMediaSlots,dealerMediaSlots,mediaClassification} from '../../../lib/dealers/dealer-media-library.mjs';
import {validateProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {isActiveDealerId} from '../../../../../packages/presentation/contracts/dealer-identity.mjs';

const metadata = { label:'QA left', dealerId:'astrid', eventId:'deal.player.left', kind:'action', role:'standard', situation:'box0', notes:'', playback:'once' };
test('canonical manifest, seed, schema and runtime classifications agree for every dealer/group/situation', async () => {
  const contractUrl = new URL('../../../../../packages/presentation/contracts/policies/studio-contract.json', import.meta.url);
  const projectSchemaUrl = new URL('../schemas/studio.schema.json', contractUrl);
  const projectSchema = JSON.parse(await readFile(projectSchemaUrl, 'utf8'));
  const probeSchema = JSON.parse(await readFile(new URL(contract.probe.schema, contractUrl), 'utf8'));
  assert.deepEqual(probeSchema, JSON.parse(await readFile(new URL(projectSchema.properties.probePolicy.$ref, projectSchemaUrl), 'utf8')));
  assert.deepEqual(probeSchema.properties.model.enum, PROBE_MODELS.map(model => model.id));
  const probeSeed = JSON.parse(await readFile(new URL(contract.probe.policy, contractUrl), 'utf8'));
  assert.deepEqual(validateProbePolicy(probeSeed), probeSeed);
  assert.deepEqual(contract.dealers.filter(isActiveDealerId), seed.dealers.map(d=>d.id));
  assert.deepEqual(contract.events.map(e=>({id:e.id,sourceType:e.sourceType})),seed.events.map(e=>({id:e.id,sourceType:e.sourceType})));
  assert.deepEqual(schema.properties.eventId.enum,[...contract.events.map(e=>e.id),...ROULETTE_MEDIA_EVENTS.map(e=>e.id)]);
  assert.equal(schema.properties.dealerId.pattern,'^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$');
  assert.doesNotThrow(()=>validateVideoMetadata({...metadata,dealerId:'nora'}));
  assert.deepEqual(schema.properties.kind.enum,Object.keys(contract.videoKinds));
  assert.deepEqual(schema.properties.role.enum,Object.keys(contract.roles));
  assert.deepEqual(schema.properties.playback.enum,contract.playback.supported);
  for(const event of contract.events) {
    const constraint=schema.allOf.find(c=>c.if.properties.eventId.const===event.id).then.properties;
    assert.deepEqual(constraint.situation.enum,event.situations.length?event.situations:['']);
    assert.equal(constraint.kind.const,contract.sourceTypes[event.sourceType].kind);
    for(const dealerId of contract.dealers) for(const situation of constraint.situation.enum) {
      const m=validateVideoMetadata({...metadata,dealerId,eventId:event.id,kind:constraint.kind.const,situation});
      assert.equal(videoFitsLine({classification:m},dealerId,event.id),true);
    }
  }
});
test('roulette intake has its own exact metadata and never widens canonical runtime lines or events',()=>{
  const before=structuredClone(seed),runtime=blackjackMediaSlots(seed),intake=dealerMediaSlots(seed);
  assert.deepEqual(intake.filter(slot=>!slot.eventId.startsWith('roulette.')),runtime);
  const slots=intake.filter(slot=>slot.eventId.startsWith('roulette.'));
  assert.deepEqual(slots.map(slot=>slot.id),['roulette.reference/VILA','roulette.idle/breathing','roulette.idle/glasses-clean','roulette.wheel-start/wheel-start']);
  for(const slot of slots){
    const value=mediaClassification(seed,{dealerId:'astrid',slotId:slot.id,label:'Roulette intake',contentType:slot.eventId==='roulette.reference'?'image/png':'video/webm'});
    assert.doesNotThrow(()=>validateVideoMetadata(value));
    for(const key of ['game','action','startPose','endPose']){const missing={...value};delete missing[key];assert.throws(()=>validateVideoMetadata(missing));}
    for(const event of seed.events){assert.equal(videoFitsLine({classification:value},'astrid',event.id),false);assert.equal(videoFitsEvent({classification:value},event),false);}
    assert.equal(videoFitsLine({classification:value},'astrid',slot.eventId),false);
    assert.equal(seed.events.some(event=>event.id===slot.eventId),false);
  }
  assert.deepEqual(seed,before);
  assert.throws(()=>validateProject({...structuredClone(seed),events:[...seed.events,{...seed.events[0],id:'roulette.wheel-start'}]}));
});
test('unknown, unclassified, wrong kind/dealer/group, imprecise and proposed loop metadata fail closed',()=>{
  assert.equal(videoFitsLine({},'astrid','idle.ready'),false);
  for(const patch of [{kind:'gesture'},{dealerId:'../other'},{eventId:'new.event'},{situation:''},{situation:'box5'},{playback:'loop'},{random:true}]) assert.throws(()=>validateVideoMetadata({...metadata,...patch}));
  assert.equal(videoFitsLine({classification:metadata},'vera',metadata.eventId),false);
  assert.equal(videoFitsLine({classification:metadata},'astrid','idle.ready'),false);
  assert.equal(videoFitsEvent({classification:metadata},{type:'deal',to:'box',box:1}),false);
  assert.equal(videoFitsEvent({classification:metadata},{type:'deal',to:'box',box:0}),true);
  assert.doesNotThrow(()=>validateVideoMetadata({...metadata,situation:''},{allowLegacySituation:true}));
  assert.equal(videoFitsLine({classification:{...metadata,situation:''}},'astrid',metadata.eventId),false);
});
test('corrupt classification overlay remains intact and cannot be overwritten by a new classification',async t=>{
  const root=await mkdtemp(join(tmpdir(),'croupier-classification-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const options={uploadDir:join(root,'uploads')};await mkdir(options.uploadDir);
  const path=join(options.uploadDir,'classifications.json');await writeFile(path,'broken');
  assert.deepEqual((await loadVideoRegistry(options)).videos,[]);
  await assert.rejects(readClassifications(options),e=>e.statusCode===503);
  assert.equal(await readFile(path,'utf8'),'broken');
});
