import test from 'node:test';
import assert from 'node:assert/strict';
import {assertPresentationRoomMaterials} from '../../../packages/presentation/contracts/presentation-material-game.mjs';
import {materialSource} from '../../../packages/presentation/contracts/material-catalog.mjs';
import {defaultPresentationLane} from '../../../packages/presentation/contracts/studio-model.mjs';
import {retainAvailableLaneMaterials} from '../../../packages/presentation/contracts/material-availability.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry} from '../../../packages/presentation/contracts/composition-settings.mjs';
const source=materialSource('blackjack-green-felt');
const asset={id:'uploaded-layer',role:'table',...source};
const fixture=()=>({assets:[structuredClone(asset)],lanes:[{id:'scene',layers:{background:{allowed:[],default:null},table:{allowed:[asset.id],default:asset.id}}}]});
const room={presentationLaneId:'scene',game:'blackjack'};
const mismatch=error=>error.code==='studio_presentation_game_material_mismatch'&&error.statusCode===422;

test('retired table only falls back to an allowed asset with its own saved geometry',()=>{
 const lane=defaultPresentationLane('paow');lane.layers.table={enabled:true,default:'old',allowed:['old','unmeasured','ready']};
 lane.composition={...defaultCompositionSettings(),blackjackTables:[defaultBlackjackTableGeometry('old'),defaultBlackjackTableGeometry('ready')]};
 retainAvailableLaneMaterials(lane,[{id:'foreign',role:'table'},{id:'unmeasured',role:'table'},{id:'ready',role:'table'}]);
 assert.equal(lane.layers.table.default,'ready');assert.deepEqual(lane.composition.blackjackTables.map(row=>row.tableId),['ready']);
 retainAvailableLaneMaterials(lane,[{id:'foreign',role:'table'},{id:'unmeasured',role:'table'}]);
 assert.equal(lane.layers.table.default,null);assert.equal(lane.layers.table.enabled,false);
});
test('missing scoped base, motion or audio removes the whole background experience without changing the frozen source',()=>{
 const frozen=defaultPresentationLane('paow');frozen.backgroundExperience={backgroundId:'base',media:[{assetId:'motion'},{assetId:'audio'}]};
 const assets=[{id:'base',role:'background'},{id:'motion',role:'background'},{id:'audio',role:'audio'}];
 for(const removed of assets){const lane=structuredClone(frozen);retainAvailableLaneMaterials(lane,assets.filter(row=>row!==removed));assert.equal(lane.backgroundExperience,undefined);}
 const lane=structuredClone(frozen);retainAvailableLaneMaterials(lane,assets);assert.deepEqual(lane.backgroundExperience,frozen.backgroundExperience);assert.equal(frozen.backgroundExperience.media.length,2);
});
test('the same supplied table is allowed for blackjack and rejected for roulette',()=>{
  const presentation=fixture(),before=structuredClone(presentation);assertPresentationRoomMaterials(presentation,room);
  assert.throws(()=>assertPresentationRoomMaterials(presentation,{...room,game:'roulette'}),mismatch);assert.deepEqual(presentation,before);
});
test('a disallowed table in the choice pool cannot bypass the default check',()=>{
  const presentation=fixture();presentation.lanes[0].layers.table.default=null;
  assert.throws(()=>assertPresentationRoomMaterials(presentation,{...room,game:'roulette'}),mismatch);
});
test('forged metadata or relabelling cannot remove the game binding of known bytes',()=>{
  for(const patch of [{label:'Roulette table'},{width:1920},{size:source.size-1},{contentType:'image/jpeg'},{role:'background'}]){
    const presentation=fixture();Object.assign(presentation.assets[0],patch);
    assert.throws(()=>assertPresentationRoomMaterials(presentation,{...room,game:'roulette'}),mismatch);
  }
});
test('a table cannot become a background by moving its reference',()=>{
  const presentation=fixture();presentation.assets[0].role='background';presentation.lanes[0].layers.background={allowed:[asset.id],default:asset.id};presentation.lanes[0].layers.table={allowed:[],default:null};
  assert.throws(()=>assertPresentationRoomMaterials(presentation,room),mismatch);
});
test('unknown historical tables remain blackjack-only without name inference',()=>{
  const presentation=fixture();presentation.assets[0].sha256='0'.repeat(64);presentation.assets[0].label='Blackjack · grön filt';
  assert.doesNotThrow(()=>assertPresentationRoomMaterials(presentation,room));
  assert.throws(()=>assertPresentationRoomMaterials(presentation,{...room,game:'roulette'}),mismatch);
});
test('explicit table game isolates unknown videos while shared backgrounds remain reusable',()=>{
  for(const contentType of ['video/mp4','video/webm']){
    const presentation=fixture();Object.assign(presentation.assets[0],{sha256:'0'.repeat(64),contentType,game:'roulette'});
    assert.doesNotThrow(()=>assertPresentationRoomMaterials(presentation,{...room,game:'roulette'}));
    assert.throws(()=>assertPresentationRoomMaterials(presentation,room),mismatch);
    presentation.assets.push({id:'background',role:'background',sha256:'1'.repeat(64),contentType});
    presentation.lanes[0].layers.background={default:'background',allowed:['background']};
    assert.doesNotThrow(()=>assertPresentationRoomMaterials(presentation,{...room,game:'roulette'}));
  }
});
test('a known blackjack hash cannot be reclassified by a forged roulette tag',()=>{
  const presentation=fixture();presentation.assets[0].game='roulette';
  for(const game of ['blackjack','roulette'])assert.throws(()=>assertPresentationRoomMaterials(presentation,{...room,game}),mismatch);
});
