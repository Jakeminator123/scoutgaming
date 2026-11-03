import test from 'node:test';import assert from 'node:assert/strict';
import {createSeedProject,defaultPresentationLane} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
import {layerAssetReferences,removeLayerAsset,restoreLayerAsset} from '../../../lib/layer-asset-removal.mjs';
import {lifecycleProject} from '../../../lib/dealers/dealer-lifecycle.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry} from '../../../../../packages/presentation/contracts/composition-settings.mjs';
function fixture(){const project=createSeedProject();const asset={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',role:'background',label:'Testbakgrund',sha256:'a'.repeat(64),size:128,contentType:'image/png',width:100,height:100};asset.pathname=layerAssetPath(asset);project.layerAssets=[asset];project.lanes=[defaultPresentationLane('astrid')];return {project,asset};}
test('unused layer can be removed and restored without mutating source or published snapshot',()=>{
  const {project,asset}=fixture(),published=structuredClone(project),next=removeLayerAsset(project,asset.id);
  assert.equal(next.layerAssets.length,0);assert.deepEqual(project,published);
  const restored=restoreLayerAsset(next,asset);assert.deepEqual(restored.layerAssets,[asset]);
  assert.equal(restoreLayerAsset(restored,asset),restored);
});
test('removal detaches default and allowed references even on disabled layers',()=>{
  for(const reference of ['default','allowed']){const {project,asset}=fixture(),lane=project.lanes[0];lane.layers.background.enabled=false;
    if(reference==='default')lane.layers.background.default=asset.id;else lane.layers.background.allowed=[asset.id];
    assert.equal(layerAssetReferences(project,asset.id).length,1);assert.equal(layerAssetReferences(removeLayerAsset(project,asset.id),asset.id).length,0);assert.equal(project.layerAssets.length,1);
  }
});
test('removal detaches archived dealer compositions in the same project change',()=>{
  const {project,asset}=fixture(),lane=project.lanes[0];lane.layers.background.allowed=[asset.id];
  const archived=lifecycleProject(project,{dealerId:'astrid',archived:true,records:[]});
  assert.deepEqual(layerAssetReferences(archived,asset.id),[{id:lane.id,label:lane.label}]);
  assert.equal(layerAssetReferences(removeLayerAsset(archived,asset.id),asset.id).length,0);
});

test('removal clears residual geometry in active and archived compositions',()=>{
  for(const archived of [false,true]){
    const {project,asset}=fixture(),lane=project.lanes[0];asset.role='table';asset.pathname=layerAssetPath(asset);lane.layers.table.allowed=[asset.id];
    lane.composition={...defaultCompositionSettings(),blackjackTables:[defaultBlackjackTableGeometry(asset.id)]};
    const input=archived?lifecycleProject(project,{dealerId:'astrid',archived:true,records:[]}):project;
    assert.equal(layerAssetReferences(input,asset.id).length,1);assert.equal(layerAssetReferences(removeLayerAsset(input,asset.id),asset.id).length,0);
  }
});

test('legacy lane names display as compositions while stored identities and snapshots stay intact',()=>{
  const {project,asset}=fixture();project.lanes[0].label='Mobile Phone Lane';project.lanes[0].layers.background.allowed=[asset.id];
  assert.deepEqual(layerAssetReferences(project,asset.id),[{id:'mobile-phone',label:'Standardmiljö'}]);
  assert.equal(project.lanes[0].label,'Mobile Phone Lane');assert.equal(defaultPresentationLane('astrid').label,'Standardsammansättning');
});

test('removal clears an illustration in an active or archived environment',()=>{
  for(const archived of [false,true]){
    const {project,asset}=fixture(),lane=project.lanes[0];asset.role='illustration';asset.label='Miljö · miljöbild v1';asset.pathname=layerAssetPath(asset);lane.illustration=asset.id;
    const input=archived?lifecycleProject(project,{dealerId:'astrid',archived:true,records:[]}):project;
    assert.deepEqual(layerAssetReferences(input,asset.id),[{id:lane.id,label:lane.label}]);
    assert.equal(layerAssetReferences(removeLayerAsset(input,asset.id),asset.id).length,0);assert.equal(project.layerAssets.length,1);
  }
});
