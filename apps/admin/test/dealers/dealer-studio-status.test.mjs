import test from 'node:test';
import assert from 'node:assert/strict';
import {studioCheckSummary,studioVersionStatus} from '../../components/admin/lib/dealers/dealer-version-status.mjs';
import {studioVersionCompatibility} from '../../lib/dealers/dealer-studio-versions.mjs';

test('a saved environment version is a candidate: the data has no approval and no spelbord binding',()=>{
  assert.equal(studioVersionStatus.id,'candidate');
  assert.ok(Object.isFrozen(studioVersionStatus));
});

test('a version is as measured as its worst part: one deviation is a deviation, an unbound part is not verified',()=>{
  const report=status=>({status,checks:[]});
  assert.equal(studioCheckSummary({source:report('passed'),background:report('unverified'),table:report('failed')}).status,'failed');
  assert.equal(studioCheckSummary({source:report('passed'),background:report('unverified')}).status,'unverified');
  assert.equal(studioCheckSummary({source:report('passed'),background:report('passed')}).status,'passed');
  assert.equal(studioCheckSummary({source:report('passed'),background:{status:'unknown'}}).status,'unverified');
  assert.equal(studioCheckSummary({}).status,'unverified');assert.equal(studioCheckSummary(null).status,'unverified');
  assert.equal(studioCheckSummary({source:report('failed')}).tone,'danger');
});

test('a version without bound materials is not verified',()=>{
  assert.equal(studioCheckSummary(studioVersionCompatibility({source:null,background:null,table:null,chair:null,manifests:{}})).status,'unverified');
});
