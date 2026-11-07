import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {jsxRequire} from '../test/fixtures/jsx-require.mjs';
import {BACKGROUND_PAN_DEFAULTS,backgroundPanFromFields} from '../../../packages/presentation/contracts/background-pan.mjs';

const {BackgroundPanFields}=jsxRequire(import.meta.url)('./background-pan-fields.tsx');
function nodes(tree,predicate){if(Array.isArray(tree))return tree.flatMap(node=>nodes(node,predicate));if(!tree||typeof tree!=='object')return [];
  return [...(predicate(tree)?[tree]:[]),...nodes(tree.props?.children,predicate)];}
const inputs=tree=>nodes(tree,node=>node.type==='input');

test('Panorering has exactly three fields: on/off, Räckvidd (computer and phone) and Återcentrering; the zoom is text',()=>{
  const html=renderToStaticMarkup(React.createElement(BackgroundPanFields,{pan:BACKGROUND_PAN_DEFAULTS,onChange(){}}));
  assert.match(html,/<legend>Panorering<\/legend>/);
  for(const label of ['Aktiverad','Räckvidd på dator, %','Räckvidd i mobil, %','Återcentrering, sekunder'])assert.ok(html.includes(label),label);
  assert.match(html,/förstoras 1,20 gånger/);assert.match(html,/fjädrar den tillbaka direkt/);
  const tree=BackgroundPanFields({pan:BACKGROUND_PAN_DEFAULTS,onChange(){}}),fields=inputs(tree);
  assert.deepEqual(fields.map(row=>[row.props.type,row.props.type==='checkbox'?row.props.checked:row.props.value,row.props.min,row.props.max]),
    [['checkbox',true,undefined,undefined],['number',9,0,20],['number',72,0,80],['number',6,'0',30]]);
  assert.equal(fields.some(row=>/zoom/i.test(JSON.stringify(row.props))),false,'no zoom field');
});

test('a profile without pan shows the defaults switched off; each field reports one change for the editor to normalize',()=>{
  const changes=[],tree=BackgroundPanFields({onChange:value=>changes.push(value)}),[enabled,desktop,mobile,recenter]=inputs(tree);
  assert.equal(enabled.props.checked,false);assert.ok([desktop,mobile,recenter].every(row=>row.props.disabled),'ranges wait until it is on');
  enabled.props.onChange({target:{checked:true}});desktop.props.onChange({target:{valueAsNumber:8}});
  mobile.props.onChange({target:{valueAsNumber:50}});recenter.props.onChange({target:{valueAsNumber:0}});
  assert.deepEqual(changes,[{enabled:true},{desktopPercent:8},{mobilePercent:50},{recenterSeconds:0}]);
  // The editor folds the changes into the exact pan of the version 3 profile.
  const pan=changes.reduce((previous,fields)=>backgroundPanFromFields(previous,fields),undefined);
  assert.deepEqual(pan,{...BACKGROUND_PAN_DEFAULTS,rangeDesktop:.08,rangeMobile:.5,recenterMs:0});
  assert.match(renderToStaticMarkup(React.createElement(BackgroundPanFields,{pan,disabled:true,onChange(){}})),/<fieldset[^>]*disabled/);
});
