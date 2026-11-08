import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyProject,addDealer} from '../../../../packages/presentation/contracts/studio-model.mjs';
import * as coverage from '../../components/admin/lib/dealers/dealer-coverage.mjs';

// Menyns räknare ur katalogen (dealer-coverage.mjs). Gamla Admins meny, flikar och Hjälp-sida är borta.

const room=(id,extra={})=>({id,name:id,operatorId:'north',game:'blackjack',compositionId:'c',laneId:'g',state:'live',published:true,playable:true,dealerIds:[],dealers:[],dealerSource:'published',playUrl:null,...extra});
// The shape createStudioClient().load() returns: two dealers without clips, one playable, two unplayable and one archived spelbord.
const workspace=()=>({inventory:{videos:[]},project:addDealer(addDealer(createEmptyProject(),'dragan','Dragan'),'elin','Elin'),
  catalog:{source:'registered',administration:{revisions:{project:'p',administration:'a'},dealers:[],compositions:[],
    operators:[{id:'north',name:'North',slug:'north',status:'active',archivedAt:null,packageRevision:1}],
    rooms:[room('open'),room('paused',{state:'pending',playable:false}),room('draft',{published:false,playable:false}),room('gone',{state:'archived',playable:false})]}}});

test('the menu counts dealers missing clips and spelbord that cannot be played, from the catalog',()=>{
  assert.deepEqual(coverage.adminMenuCounts(workspace()),{'/admin/dealers':2,'/admin/companies':2});
  assert.deepEqual(coverage.adminMenuCounts(null),{});
});
