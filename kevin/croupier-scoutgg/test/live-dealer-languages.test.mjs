import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {classifyManifest} from '../server/media-registry.mjs';
import {createSharedTable} from '../server/shared-table.mjs';
const {manifest}=classifyManifest(JSON.parse(readFileSync(new URL('../public/media/manifest.json',import.meta.url))));

// Kevin 24 Nov ("no swedish on these dealers english and spanish"): a room whose dealer has table calls of his own
// (server.mjs languagesFor: the live dealers' repliker/<lang>/) speaks exactly those languages; every other room the game's
// own Swedish and English, as before.
test('a live dealer\'s table speaks English and Spanish, never Swedish; other tables keep Swedish and English',()=>{
  const dir=mkdtempSync(join(tmpdir(),'live-langs-'));let now=100000;
  const table=createSharedTable(join(dir,'table.db'),{manifest,now:()=>now,languagesFor:room=>room==='dam'?['en','es']:null});
  const state=(who,session)=>table.run(who,{session,op:'state'});
  const send=(who,session,op,args={})=>table.run(who,{session,op,requestId:crypto.randomUUID(),...args});
  try{
    assert.deepEqual(state('kevin','dam').availableLanguages,['en','es']);assert.equal(state('kevin','dam').language,'en');
    assert.deepEqual(state('kevin','room').availableLanguages,['sv','en']);
    send('kevin','dam','join',{name:'Kevin',seats:[3]});send('kevin','room','join',{name:'Kevin',seats:[3]});
    assert.throws(()=>send('kevin','dam','language',{language:'sv'}),/available/,'no Swedish at her table');
    send('kevin','dam','language',{language:'es'});
    assert.equal(state('kevin','dam').language,'es');
    assert.throws(()=>send('kevin','room','language',{language:'es'}),/available/,'Spanish only where the dealer has it');
    send('kevin','room','language',{language:'sv'});assert.equal(state('kevin','room').language,'sv');
    // the round is planned in Spanish: the dealer's own Spanish calls are picked by it (rorlig-lipsync.mjs line)
    send('kevin','dam','bet',{seat:3,field:'main',chip:5});send('kevin','dam','ready');
    assert.equal(state('kevin','dam').plan.language,'es');
  }finally{table.close();rmSync(dir,{recursive:true,force:true});}
});
