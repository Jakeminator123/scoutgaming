import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyProject,addDealer,defaultPresentationLane} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {setTemplateDealers,dealerIdFromName} from './dealer-directory.mjs';

// The dealer list's rules (dealer-directory.mjs). Old Admin's dealer list and dealer page are gone; new Admin's
// dealer pages are tested in apps/studio/test/admin.
test('the id is made from the name by the validation rule and never clashes with active or trashed dealers',async()=>{
  const active=addDealer(addDealer(createEmptyProject(),'nora','Nora'),'ake','Åke');
  const project={...active,dealerTrash:[{dealer:{id:'bjorn-ostlund',label:'Björn Östlund'}}]};
  assert.equal(dealerIdFromName(project,'Nora'),'nora-2');assert.equal(dealerIdFromName(project,'Åke'),'ake-2');
  assert.equal(dealerIdFromName(project,'Björn Östlund'),'bjorn-ostlund-2','the trash keeps its ids');
  assert.equal(dealerIdFromName(project,'Märta Ödman'),'marta-odman');assert.equal(dealerIdFromName(project,'7even'),'dealer-7even');
  assert.equal(dealerIdFromName(project,'Admin'),'admin-2','reserved names get a suffix');assert.equal(dealerIdFromName(project,'Vera'),'vera-2','retired names get a suffix');
  assert.equal(dealerIdFromName(project,'!!!'),'dealer');assert.equal(dealerIdFromName(project,'x'.repeat(80)).length,40);
  for(const name of ['Nora','Åke','Admin','Vera','7even','x'.repeat(80)])assert.doesNotThrow(()=>addDealer(active,dealerIdFromName(active,name),name));
});
test('template dealer choices remain explicit, preserve unrelated state and require a valid default',()=>{
  let project=addDealer(addDealer(createEmptyProject(),'dragan','Dragan'),'nora','Nora');project.lanes=[defaultPresentationLane('nora')];
  const before=structuredClone(project),id=project.lanes[0].id;
  const next=setTemplateDealers(project,id,['nora','dragan'],'nora');
  assert.deepEqual(project,before);assert.deepEqual(next.lanes[0].dealers,['nora','dragan']);assert.equal(next.lanes[0].layers.dealer.default,'nora');
  assert.deepEqual(next.lines,before.lines);assert.deepEqual(next.lanes[0].layers.background,before.lanes[0].layers.background);
  for(const [ids,defaultId] of [[[],'nora'],[['missing'],'missing'],[['nora'],'dragan'],[['nora','nora'],'nora']])assert.throws(()=>setTemplateDealers(project,id,ids,defaultId));
});
