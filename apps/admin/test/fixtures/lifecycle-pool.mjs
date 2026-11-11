import assert from 'node:assert/strict';
import {EXTENDED_PRESENTATION_STORAGE_CHECKSUM,LARGE_PRESENTATION_STORAGE_CHECKSUM} from '../../../../packages/presentation/server/presentation-storage.mjs';
const clone=value=>structuredClone(value);
// extendedPresentationReady: false (no 020), true (020) or 'large' (020 and 026, the larger package limit).
export function combinedPool(scope,{extendedPresentationReady=false}={}) {
  let state = { documents: new Map(), media: new Map(), history: [], audits: [], operatorAudits: [], packages: [], drafts: [], roomConfigs: [], roomConfigHeads: [], roomStates: [], operators: [
    { environment_id: scope.environment, workspace_id: scope.workspaceId, operator_id: 'north', slug: 'north', name: 'North', status: 'active', created_at_ms: 1 },
    { environment_id: scope.environment, workspace_id: scope.workspaceId, operator_id: 'other', slug: 'other', name: 'Other', status: 'active', created_at_ms: 1 },
  ] }, tail = Promise.resolve(), clientId = 0, tick = 0;
  const trace = [], faults = new Set();
  const sameScope = (row, values) => row.environment_id === values[0] && row.workspace_id === values[1];
  const documentKey = values => JSON.stringify(values.slice(0, 3));
  const result = (rows = [], command = 'SELECT') => ({ rows: clone(rows), command });
  const pool = { trace, active: 0, setExtendedPresentationReady(value) { assert.equal(typeof value,'boolean'); extendedPresentationReady=value; }, setMedia(record, revision = 'media-1') { state.media.set(record.id, { environment_id: scope.environment, workspace_id: scope.workspaceId, id: record.id, revision, record: clone(record), updated_at: '2026-10-09T00:00:00.000Z' }); }, snapshot: () => clone(state), fail: marker => faults.add(marker), async connect() {
    const id = ++clientId; let working, unlock, readOnly = false;
    return { async query(sql, values = []) {
      const marker = /\/\* (?:studio|operator-store|presentation-room|standard-appearance|forge):([a-z-]+) \*\//.exec(sql)?.[1] ?? sql.split(/\s/)[0];
      trace.push({ client: id, marker, values: clone(values) });
      if (faults.delete(marker)) throw Error('private forced failure');
      if (sql.startsWith('BEGIN')) { pool.active++; readOnly = sql.includes('READ ONLY'); working = readOnly ? clone(state) : undefined; return result([], 'BEGIN'); }
      if (sql.startsWith('SET LOCAL')) return result([], 'SET');
      if (sql.includes('pg_advisory_xact_lock')) {
        if (working) return result(); // The repository already owns this synthetic transaction lock.
        const previous = tail; tail = new Promise(resolve => { unlock = resolve; }); await previous; working = clone(state); return result();
      }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') {
        pool.active--; if (sql === 'COMMIT' && !readOnly) state = working; working = undefined; unlock?.(); unlock = null; return result([], sql);
      }
      assert.ok(working, 'all domain queries use the repository transaction');
      if(marker==='runtime-retirements')return result([]);
      // Ingen Forge-migrering (008) i denna fixtur: Ta bort på en dealer har ingen rad i forge_dealers att tömma (dealer-remains.mjs).
      if(marker==='ready'&&sql.includes('forge_dealers'))return result([{ready:false}]);
      if(marker==='layer-tombstones')return result([...working.documents.values()].filter(row=>row.kind==='project'&&row.value.layerAssetDeletions)
        .map(row=>({environment_id:row.environment_id,workspace_id:row.workspace_id,deletions:row.value.layerAssetDeletions})).slice(0,101));
      if (marker === 'extended-presentation-ready') return result(extendedPresentationReady === 'large'
        ? [{checksum:EXTENDED_PRESENTATION_STORAGE_CHECKSUM,structure_checksum:'a'.repeat(64),matching_checks:0,large_checks:2,large_checksum:LARGE_PRESENTATION_STORAGE_CHECKSUM,large_structure_checksum:'b'.repeat(64)}]
        : extendedPresentationReady ? [{checksum:EXTENDED_PRESENTATION_STORAGE_CHECKSUM,structure_checksum:'a'.repeat(64),matching_checks:2}] : []);
      const packages = () => working.packages.filter(row => sameScope(row, values) && row.operator_id === values[2]);
      if (marker === 'lock-operator' || marker === 'operator-by-id') return result(working.operators.filter(row => sameScope(row, values) && row.operator_id === values[2]));
      if (marker === 'list-operators') return result(working.operators.filter(row=>sameScope(row,values)));
      if (marker === 'lifecycle-packages') return result(working.packages.filter(row=>sameScope(row,values)));
      if (marker === 'operator-status') {const row=working.operators.find(row=>sameScope(row,values)&&row.operator_id===values[2]&&row.status===values[4]);if(!row)return result();row.status=values[3];return result([row]);}
      if (marker === 'current-package-rooms') {
        const latest = new Map();
        for (const row of working.packages.filter(row => sameScope(row, values))) if (!latest.has(row.operator_id) || latest.get(row.operator_id).package_revision < row.package_revision) latest.set(row.operator_id,row);
        return result([...latest.values()].sort((a,b)=>a.operator_id.localeCompare(b.operator_id)));
      }
      if (marker === 'current-package') return result(packages().sort((a, b) => b.package_revision - a.package_revision).slice(0, 1).map(row=>({...row,branding_draft:working.drafts.some(draft=>sameScope(draft,values)&&draft.operator_id===values[2])})));
      if (marker === 'current-branding-draft') return result(working.drafts.filter(row=>sameScope(row,values)&&row.operator_id===values[2]).sort((a,b)=>b.draft_revision-a.draft_revision).slice(0,1));
      if (marker === 'write-branding-draft') {
        const names=['environment_id','workspace_id','operator_id','draft_revision','base_package_revision','branding','source_package_revision','published_package_revision','action','event_id','actor_id','access_class','occurred_at_ms','request_id','changes'];
        const row=Object.fromEntries(names.map((name,index)=>[name,values[index]]));working.drafts.push(row);return result([row]);
      }
      if (marker === 'material-round-state') return result(working.roomStates.filter(row=>row.room_id===values[2]).map(row=>({room_body:row.body,config_body:working.roomConfigs.find(config=>config.room_id===row.room_id&&config.version===row.body.configVersion)?.body})));
      if (marker === 'material-persisted-rooms') return result([...new Map(working.roomStates.flatMap(room=>working.packages
        .filter(row=>sameScope(row,values)&&JSON.parse(row.tables).includes(room.room_id))
        .map(row=>[room.room_id+'/'+row.operator_id,{room_id:room.room_id,operator_id:row.operator_id}]))).values()]);
      if (marker === 'presentation-project') return result([...working.documents.values()].filter(row=>sameScope(row,values)&&row.kind==='project'));
      if (marker === 'presentation-media') return result([...working.media.values()].filter(row=>sameScope(row,values)&&(values[2].includes(row.id)||values[3]?.includes(row.record.pathname))));
      if (marker === 'reachable-packages') return result(working.packages.filter(row=>!values.length||sameScope(row,values)));
      if (marker === 'reachable-drafts') {
        const latest=new Map();for(const row of working.drafts.filter(row=>!values.length||sameScope(row,values)))if(!latest.has(row.operator_id)||latest.get(row.operator_id).draft_revision<row.draft_revision)latest.set(row.operator_id,row);
        return result([...latest.values()]);
      }
      if (marker === 'reachable-heads') return result(working.roomConfigHeads.filter(row=>values[2].includes(row.room_id)));
      if (marker === 'reachable-pins') return result(working.roomStates.filter(row=>values[2].includes(row.room_id)));
      if (marker === 'reachable-config') return result(working.roomConfigs.filter(row=>row.room_id===values[2]&&row.version===values[3]));
      if (marker === 'package-by-revision') return result(packages().filter(row=>row.package_revision===values[3]));
      if (marker === 'room-config-administration') return result(working.documents.has(documentKey(values)) ? [working.documents.get(documentKey(values))] : []);
      if (marker === 'room-config-current'||marker==='dealer-retirement-head'||marker==='config') {
        const head=working.roomConfigHeads.find(row=>row.room_id===values[2]);
        return result(head?[{version:head.version,body:working.roomConfigs.find(row=>row.room_id===head.room_id&&row.version===head.version)?.body}]:[]);
      }
      if (marker === 'room-config-media') return result([...working.media.values()].filter(row=>sameScope(row,values)&&values[2].includes(row.id)));
      if (marker === 'room-config-insert') {
        assert.ok(!working.roomConfigs.some(row=>row.room_id===values[2]&&row.version===values[3]));
        working.roomConfigs.push({room_id:values[2],version:values[3],body:JSON.parse(values[4])});return result();
      }
      if (marker === 'room-config-head') {
        const head=working.roomConfigHeads.find(row=>row.room_id===values[2]);
        if(head?head.version!==values[4]:values[4]!==null)return result();
        if(head)head.version=values[3];else working.roomConfigHeads.push({room_id:values[2],version:values[3]});
        return result([{version:values[3]}]);
      }
      if (marker === 'used-key') return result(packages().filter(row => JSON.parse(row.tables).includes(values[3])).slice(0, 1));
      if (marker === 'publish-package') {
        const row = { environment_id: values[0], workspace_id: values[1], operator_id: values[2], package_revision: Math.max(0, ...packages().map(row => row.package_revision)) + 1,
          lanes: values[3], games: values[4], tables: values[5], branding: values[6], published_at_ms: values[7], ...(values.length > 8 ? { rooms: values[8] } : {}) };
        working.packages.push(row); return result([row]);
      }
      if (marker === 'list-media') return result([...working.media.values()].filter(row => sameScope(row, values)));
      // Admins städning läser bara de väntande raderna (repository.mjs listPendingMediaDeletions).
      if (marker === 'list-pending-media-deletions') return result([...working.media.values()].filter(row => sameScope(row, values) && row.record?.deletion?.state === 'pending'));
      if (marker === 'classify-media') {
        const previous=working.media.get(values[2]);if(!previous||!sameScope(previous,values)||previous.revision!==values[5])return result();
        const row={...previous,revision:values[3],record:JSON.parse(values[4]),updated_at:new Date(1700000000000 + ++tick).toISOString()};
        working.media.set(values[2],row);return result([row]);
      }
      if (marker === 'media-references') {
        const contains=value=>value===values[2]||Boolean(value&&typeof value==='object'&&Object.values(value).some(contains));
        return result([...working.documents.values()].filter(row=>sameScope(row,values)&&contains(row.value)).map(row=>({kind:row.kind,revision:row.revision,historical:false})));
      }
      if (marker === 'read-media') return result(working.media.has(values[2]) ? [working.media.get(values[2])] : []);
      if (marker === 'read-media-many') return result(values[2].filter(id => working.media.has(id)).map(id => working.media.get(id)));
      if (marker === 'read-document') return result(working.documents.has(documentKey(values)) ? [working.documents.get(documentKey(values))] : []);
      if (marker === 'insert-document') {
        const row = { environment_id: values[0], workspace_id: values[1], kind: values[2], revision: values[3], value: JSON.parse(values[4]), updated_at: new Date(1700000000000 + ++tick).toISOString() };
        working.documents.set(documentKey(values), row); return result([row]);
      }
      if (marker === 'save-document') {
        const previous = working.documents.get(documentKey(values)); if (previous?.revision !== values[5]) return result();
        const row = { ...previous, revision: values[3], value: JSON.parse(values[4]), updated_at: new Date(1700000000000 + ++tick).toISOString() };
        working.documents.set(documentKey(values), row); return result([row]);
      }
      if (marker === 'history') { working.history.push(clone(values)); return result(); }
      if (marker === 'audit-write') { working.operatorAudits.push(clone(values)); return result([{event_id:values[3]}]); }
      if (marker === 'audit') { working.audits.push(clone(values)); return result(); }
      throw Error(`unknown fixture query ${marker}`);
    }, release() { unlock?.(); } };
  } };
  pool.setRoomState=(roomId,body)=>{state.roomStates=state.roomStates.filter(row=>row.room_id!==roomId);if(body)state.roomStates.push({room_id:roomId,body:clone(body)});};
  pool.setRoomConfig=row=>{state.roomConfigs=state.roomConfigs.filter(existing=>existing.room_id!==row.room_id||existing.version!==row.version);state.roomConfigs.push(clone(row));};
  pool.setDraft=row=>{state.drafts=state.drafts.filter(existing=>existing.operator_id!==row.operator_id||existing.draft_revision!==row.draft_revision);state.drafts.push(clone(row));};
  return pool;
}
