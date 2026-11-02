#!/usr/bin/env node
/** Explicit read-only command. The HTML generator never imports or runs this entrypoint. */
import {readFile,writeFile,mkdir,rename,unlink,lstat,realpath} from 'node:fs/promises';
import {resolve,relative,dirname,isAbsolute,extname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validateTarget,verifyConnection,exportObservation,ObservationExportError} from './observation-export.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const fail=code=>{throw new ObservationExportError(code);};
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
export async function cachePath(base,input,{existing=false}={}){
  const path=resolve(base,input),cache=resolve(base,'.cache'),inside=relative(cache,path);
  if(!inside||inside.startsWith('..')||isAbsolute(inside)||extname(path)!=='.json')fail('atlas_export_private_path');
  let cursor=path;
  while(!samePath(cursor,base)){
    try{const info=await lstat(cursor);if(info.isSymbolicLink()||!samePath(await realpath(cursor),cursor))fail('atlas_export_private_path');}
    catch(error){if(error.code!=='ENOENT')throw error;if(existing&&cursor===path)fail('atlas_export_private_path');}
    const parent=dirname(cursor);if(parent===cursor)fail('atlas_export_private_path');cursor=parent;
  }
  return path;
}
export function parseArgs(args){
  const options={};
  for(let i=0;i<args.length;i+=2){const key=args[i];if(!['--environment','--target','--output'].includes(key)||!args[i+1]||options[key])fail('atlas_export_arguments');options[key]=args[i+1];}
  if(Object.keys(options).length!==3||!['preview','production'].includes(options['--environment']))fail('atlas_export_arguments');
  return {environment:options['--environment'],targetPath:options['--target'],outputPath:options['--output']};
}
function git(args){try{return execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{fail('atlas_export_git_provenance');}}
export function parseUniqueJson(text){
  const value=JSON.parse(text),stack=[];let previous;
  for(const [token] of text.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^{}\[\],:\s]+/g)){
    if(token==='{')stack.push(new Set());else if(token==='[')stack.push(null);
    else if(token==='}'||token===']')stack.pop();
    else if(token===':'){const key=JSON.parse(previous),keys=stack.at(-1);if(keys.has(key))fail('atlas_export_duplicate_key');keys.add(key);}
    previous=token;
  }
  return value;
}
async function readSmall(path,max){const size=(await lstat(path)).size;if(size>max)fail('atlas_export_input_limit');return parseUniqueJson(await readFile(path,'utf8'));}
export async function writeObservation(base,path,observation){
  path=await cachePath(base,path);
  const bytes=JSON.stringify(observation,null,2)+'\n';if(Buffer.byteLength(bytes)>2_000_000)fail('atlas_export_output_limit');
  try{const prior=await readSmall(path,2_000_000);
    const keys='schemaVersion observedAt environment source coverage assets consumers relations'+(prior.schemaVersion===2?' target evidence':'');
    if(![1,2].includes(prior.schemaVersion)||prior.environment!==observation.environment
      ||Object.keys(prior).sort().join()!==keys.split(' ').sort().join()||prior.source?.kind!=='neon-readonly-projection'
      ||!prior.coverage||!['assets','consumers','relations'].every(key=>Array.isArray(prior[key])))fail('atlas_export_output_environment');}
  catch(error){if(error.code!=='ENOENT')throw error;}
  await mkdir(dirname(path),{recursive:true});await cachePath(base,path);
  const temporary=path+'.tmp-'+randomUUID();
  try{await writeFile(temporary,bytes,{encoding:'utf8',flag:'wx',mode:0o600});await rename(temporary,path);}
  finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}
export async function main(args=process.argv.slice(2)){
  if(args.length===1&&args[0]==='--help'){
    console.log('node --env-file=.env.local tools/system-map/export-observation.mjs --environment preview|production --target .cache/atlas-target.json --output .cache/atlas-preview.json\nExplicit caller-verified target and scope required. Reads CROUPIER_PREVIEW_DATABASE_URL for preview or CROUPIER_GAME_DATABASE_URL for production. No DB writes, HTML generation, polling or runtime-playback claims.');return 0;
  }
  let client;
  try{
    const options=parseArgs(args),targetPath=await cachePath(root,options.targetPath,{existing:true}),output=await cachePath(root,options.outputPath);
    if(samePath(targetPath,output))fail('atlas_export_private_path');
    const target=validateTarget(await readSmall(targetPath,64000));if(target.environment!==options.environment)fail('atlas_export_environment');
    const connectionString=verifyConnection(target.environment==='preview'?process.env.CROUPIER_PREVIEW_DATABASE_URL:process.env.CROUPIER_GAME_DATABASE_URL,target);
    if(git(['status','--porcelain','--untracked-files=no']))fail('atlas_export_dirty_source');
    git(['ls-files','--error-unmatch','tools/system-map/export-observation.mjs','tools/system-map/observation-export.mjs']);
    const readerRevision=git(['rev-parse','HEAD']);
    const requireGame=createRequire(new URL('../../services/game/package.json',import.meta.url));
    const {Client}=requireGame('pg');client=new Client({connectionString,connectionTimeoutMillis:10000,application_name:'atlas-readonly-export'});
    client.on('error',()=>{}); // Never emit a driver error (SQL/credentials) into a transcript.
    await client.connect();const observation=await exportObservation(client,{target,readerRevision});
    await writeObservation(root,output,observation);
    console.log(JSON.stringify({environment:observation.environment,observedAt:observation.observedAt,assets:observation.assets.length,
      consumers:observation.consumers.length,relations:observation.relations.length,evidence:observation.evidence.kind,output:relative(root,output)}));return 0;
  }catch(error){console.error(error instanceof ObservationExportError?error.code:'atlas_export_failed');return 1;}
  finally{if(client)await client.end().catch(()=>{});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)process.exitCode=await main();
