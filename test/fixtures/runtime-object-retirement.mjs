import {createEmptyRuntimeMediaCatalog,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
export function retiredObject(overrides={}){
 const id='12345678-1234-1234-1234-123456789012',sha256='a'.repeat(64);
 return {id,object:{provider:'vercel-blob',pathname:`croupier/media/dealers/nora/runtime/bank/${id}/${sha256}.mp4`,sha256,size:32,contentType:'video/mp4'},
  logicalPaths:['dealers/nora/runtime/bank/idle.mp4'],aliases:['/media/dealers/nora/runtime/bank/idle.mp4','idle.mp4'],
  storeId:'synthetic-store',sourceCatalogRevision:'b'.repeat(64),planHash:'c'.repeat(64),actor:'isolated-test',requestedAt:'2026-11-02T00:00:00.000Z',state:'pending',...overrides};
}
export function retiredCatalog(entries=[retiredObject()]){
 const value={...createEmptyRuntimeMediaCatalog(),runtimeObjectRetirements:entries};
 return {value,revision:runtimeCatalogRevision(value)};
}
