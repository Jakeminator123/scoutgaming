import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDealerPlaybackCondition } from '../../../game/speech/moving/dealer-playback-condition.mjs';
import { dealerPersonaProfileView } from '../../../../packages/presentation/contracts/dealer-chat-persona.mjs';
import { dealerPersonaRevision } from '../../../../packages/director/engine.mjs';
import { CHAT_CLIP_PATHS, CHAT_CLIP_LIMITS } from '../../../../packages/presentation/contracts/chat-clip-conditions.mjs';
const digest = text => createHash('sha256').update(text).digest('hex');
function fixture() {
  let time = 1000; const calls = [], checks = [];
  const dealer = { id: 'linnea', label: 'Linnea', personaProfile: dealerPersonaProfileView({id:'linnea'}).profile };
  const trigger = (id,path) => ({ id, path, op:'includes', value:'Ulf Lundell' });
  const input = { context:{operatorSlug:'operator',roomId:'room-a',dealerId:dealer.id,packageRevision:3},
    playbackScope:{operatorId:'operator-id',configVersion:'room-config-00000000-0000-4000-8000-000000000001',personaRevision:dealerPersonaRevision(dealer.label,dealer.personaProfile)},
    project:{dealers:[dealer],triggers:[trigger('own',CHAT_CLIP_PATHS.playedDealer),trigger('other',CHAT_CLIP_PATHS.playedDealer),trigger('incoming',CHAT_CLIP_PATHS.player)],
      lines:[{dealerId:'linnea',variants:[{triggerIds:['own','incoming']}]},{dealerId:'other',variants:[{triggerIds:['other']}]}]},
    exactText:'Jag sa ULF LUNDELL!',eventId:'broadcast-1',issuedAt:1000,now:()=>time,
    assertCurrent:async()=>checks.push('current'),onPlayed:async evidence=>{calls.push(evidence);return{accepted:true,reason:'recorded'};} };
  return {input,calls,checks,time:value=>{time=value;}};
}
test('generated transcript prepares nothing durable until playback acknowledgement and scopes matches to own frozen dealer',async()=>{
  const f=fixture(),publish=createDealerPlaybackCondition(f.input);assert.equal(typeof publish,'function');assert.equal(f.calls.length,0);
  f.time(2000);await publish();assert.equal(f.checks.length,1);assert.equal(f.calls.length,1);
  const evidence=f.calls[0];assert.deepEqual(evidence.triggerIds,['own']);assert.equal(evidence.textSha256,digest(f.input.exactText));
  assert.equal(evidence.issuedAt,1000);assert.equal(evidence.acknowledgedAt,2000);assert.equal(evidence.expiresAt,1000+CHAT_CLIP_LIMITS.lifetimeMs);
  assert.equal(Object.hasOwn(evidence,'exactText'),false);assert.equal(Object.hasOwn(evidence,'request'),false);
  evidence.triggerIds.push('tampered');f.time(4000);await publish();
  assert.deepEqual(f.calls[1].triggerIds,['own']);assert.equal(f.calls[1].acknowledgedAt,2000);assert.equal(f.calls[1].eventId,'broadcast-1');
});
test('missing profile, incoming text, other-dealer rules and changed persona never arm the played condition',()=>{
  for(const change of [input=>{input.project.dealers[0].personaProfile=undefined;},input=>{input.exactText='Vanlig replik';},
    input=>{input.project.lines[0].variants[0].triggerIds=['incoming'];},input=>{input.playbackScope.personaRevision='b'.repeat(64);},
    input=>{input.onPlayed=undefined;},input=>{input.playbackScope.configVersion=3;}]){
    const f=fixture();change(f.input);assert.equal(createDealerPlaybackCondition(f.input),null);assert.equal(f.calls.length,0);
  }
});
test('freshness failure, expiry and transaction retry preserve stable evidence without extending validity',async()=>{
  const f=fixture();let fresh=false,attempt=0;
  f.input.assertCurrent=async()=>{if(!fresh)throw Error('stale room');};
  f.input.onPlayed=async evidence=>{f.calls.push(evidence);if(++attempt===1)throw Error('rollback');return{accepted:true,reason:'recorded'};};
  const publish=createDealerPlaybackCondition(f.input);f.time(2000);
  await assert.rejects(publish(),/stale room/);assert.equal(f.calls.length,0);fresh=true;
  await assert.rejects(publish(),/rollback/);f.time(3000);await publish();assert.deepEqual(f.calls[0],f.calls[1]);
  f.time(1000+CHAT_CLIP_LIMITS.lifetimeMs);assert.deepEqual(await publish(),{accepted:false,reason:'stale'});assert.equal(f.calls.length,2);
});
