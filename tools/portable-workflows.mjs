#!/usr/bin/env node
// Standalone: Node + Git only. Metadata is private; Git remains authoritative.
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

const statuses = ['active', 'paused', 'done'];
const keys = ['version', 'task', 'repo', 'commonDir', 'worktree', 'branch', 'head', 'owner', 'previousOwner', 'status', 'goal', 'scope', 'verified', 'next', 'recordedAt'];
const fail = message => { throw new Error(message); };
const samePath = (a, b) => process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);
const taskName = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 4000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const absolute = value => text(value) && isAbsolute(value) && !/[\r\n\t]/.test(value);
const scopePath = value => text(value) && value.length <= 512 && !isAbsolute(value) && !/[:\r\n\t]/.test(value) && value.split(/[\\/]/).every(part => part && part !== '.' && part !== '..');

function git(repo, args, allowed = [0]) {
  try {
    return execFileSync('git', ['--no-optional-locks', '-C', repo, ...args], {
      encoding: 'utf8', shell: false, windowsHide: true, timeout: 15000,
      maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (allowed.includes(error.status)) return null;
    fail(`Git kunde inte läsa ${args[0]} i ${repo}.`);
  }
}

function worktrees(repo) {
  return git(repo, ['worktree', 'list', '--porcelain', '-z']).split('\0\0').filter(Boolean).map(block => {
    const fields = Object.fromEntries(block.split('\0').filter(Boolean).map(line => {
      const split = line.indexOf(' ');
      return split < 0 ? [line, true] : [line.slice(0, split), line.slice(split + 1)];
    }));
    return { path: fields.worktree, head: fields.HEAD, branch: fields.branch?.replace(/^refs\/heads\//, '') ?? null };
  });
}

function repository(input) {
  if (!absolute(input)) fail('--repo måste vara en absolut sökväg till repots huvudsakliga checkout.');
  const repo = realpathSync(input);
  if (!samePath(repo, git(repo, ['rev-parse', '--show-toplevel']).trim())) fail('--repo måste ange repots rot.');
  const trees = worktrees(repo);
  if (!samePath(repo, trees[0].path)) fail(`Använd huvudsaklig checkout som --repo: ${trees[0].path}`);
  return { repo, trees, commonDir: realpathSync(git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim()) };
}

function optionalStat(path) {
  try { return lstatSync(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function metadataDirectory(repo, create = false) {
  let path = repo;
  for (const part of ['.worktrees', '.handoffs']) {
    path = join(path, part);
    const stat = optionalStat(path);
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) fail('Metadata får inte ligga bakom en länk eller junction.');
    if (!stat && create) mkdirSync(path);
  }
  return path;
}

function validate(record) {
  if (!record || Array.isArray(record) || Object.keys(record).filter(key => key !== 'cacheArtifacts').sort().join() !== [...keys].sort().join()
    || record.version !== 1 || !taskName(record.task)
    || !['repo', 'commonDir', 'worktree'].every(key => absolute(record[key]))
    || !(record.branch === null || text(record.branch)) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(record.head)
    || !statuses.includes(record.status) || !['owner', 'goal', 'verified', 'next'].every(key => text(record[key]))
    || !(record.previousOwner === null || text(record.previousOwner))
    || !Array.isArray(record.scope) || record.scope.length < 1 || record.scope.length > 64 || !record.scope.every(scopePath)
    || !text(record.recordedAt) || !Number.isFinite(Date.parse(record.recordedAt))) fail('Okänt eller ogiltigt överlämningsformat.');
  if ('cacheArtifacts' in record) {
    if (!Array.isArray(record.cacheArtifacts) || record.cacheArtifacts.length > 64) fail('Ogiltiga cacheartefakter.');
    record.cacheArtifacts.forEach(artifact => validateArtifact(artifact, record.task));
    if (record.cacheArtifacts.some((a,i,all)=>all.some((b,j)=>i!==j&&overlap(a.path,b.path)))) fail('Överlappande cacheartefakter.');
  }
}

function readRecord(context, task, optional = false) {
  if (!taskName(task)) fail('Uppdragsnamnet måste innehålla små bokstäver, siffror, bindestreck eller understreck.');
  const file = join(metadataDirectory(context.repo), `${task}.json`);
  const stat = optionalStat(file);
  if (!stat && optional) return null;
  if (!stat) fail(`Ingen överlämning för ${task}. Kör list för att se uppdragsnamn.`);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 32768) fail('Överlämningen måste vara en vanlig fil på högst 32 KiB, utan länkar.');
  let record;
  try { record = JSON.parse(readFileSync(file, 'utf8')); } catch { fail('Överlämningen är inte giltig JSON.'); }
  validate(record);
  if (record.task !== task || !samePath(record.repo, context.repo) || !samePath(record.commonDir, context.commonDir)) fail('Överlämningen tillhör ett annat repo eller uppdrag.');
  return record;
}

// Cache ownership lives in the existing private handoff, not a second registry.
const overlap=(a,b)=>a.toLowerCase()===b.toLowerCase()||a.toLowerCase().startsWith(b.toLowerCase()+'/')||b.toLowerCase().startsWith(a.toLowerCase()+'/');
function validateArtifact(a, task) {
  const fields = ['path', 'owner', 'purpose', 'kind', 'state', 'snapshot', 'legacyFile'];
  if (!a || Object.keys(a).sort().join() !== fields.sort().join() || !scopePath(a.path) || a.path.includes('\\')
    || typeof a.legacyFile!=='boolean' || !(a.legacyFile?a.path.startsWith('.cache/'):(a.path === `.cache/${task}` || a.path.startsWith(`.cache/${task}/`)))
    || !text(a.owner) || !text(a.purpose) || !['temporary', 'evidence', 'backup', 'decision'].includes(a.kind)
    || !['active', 'consumed'].includes(a.state)
    || !(a.snapshot === null || typeof a.snapshot === 'string' && /^[a-f0-9]{64}$/.test(a.snapshot))) fail('Ogiltig cacheartefakt.');
  if (a.kind === 'temporary' && a.state === 'consumed' && a.snapshot === null) fail('Förbrukad cache kräver en metadatasnapshot.');
}

export function validateAgentArtifactPolicy(value) {
  if (!value || Object.keys(value).sort().join() !== 'cacheRoot,legacyAdoption,onlyConsumedTemporary,protectedNames,requireDone,secretPrefixes,version'
    || value.version !== 1 || value.cacheRoot !== '.cache' || value.onlyConsumedTemporary !== true || value.requireDone !== true
    || value.legacyAdoption!=='single-file-only'
    || !Array.isArray(value.protectedNames) || !Array.isArray(value.secretPrefixes)
    || [...value.protectedNames, ...value.secretPrefixes].some(name => typeof name !== 'string' || !/^[a-z._-]{1,80}$/.test(name))
    || !['backup', 'backups', 'arkiv', '.git'].every(name => value.protectedNames.includes(name))
    || !value.secretPrefixes.includes('.env')) fail('Ogiltig agentcachepolicy.');
  return value;
}

function cachePolicy(context) {
  for (const part of ['tools', 'tools/retention-policy.json']) {
    const stat = lstatSync(join(context.repo, part));
    if (stat.isSymbolicLink()) fail('Cachepolicyn får inte läsas genom en länk.');
  }
  return validateAgentArtifactPolicy(JSON.parse(readFileSync(join(context.repo, 'tools/retention-policy.json'), 'utf8')).agentArtifacts);
}

function cachePath(context, path, policy) {
  if (!scopePath(path) || path.includes('\\') || !path.startsWith('.cache/')) fail('Cache måste ligga under repots .cache.');
  let current = context.repo;
  for (const part of path.split('/')) {
    const lower = part.toLowerCase();
    if (policy.protectedNames.includes(lower) || policy.secretPrefixes.some(prefix => lower.startsWith(prefix))) fail('Skyddat cacheinnehåll.');
    current = join(current, part);
    const stat = optionalStat(current);
    if (stat && (stat.isSymbolicLink() || !samePath(realpathSync(current), current))) fail('Länk/junction i cachesökvägen.');
  }
  return current;
}

// Metadata only: never read cached payloads, follow links, or use recursive rm.
function cacheInventory(context, path, policy) {
  const root = cachePath(context, path, policy), entries = [];
  function visit(relative) {
    if(entries.length>=10000)fail('Cacheurvalet är för stort; granska mindre, exakta resurser.');
    const absolute = cachePath(context, relative, policy), stat = lstatSync(absolute, {bigint:true});
    if (stat.isFile() && stat.nlink !== 1n || !stat.isFile() && !stat.isDirectory()) fail('Cache innehåller länk eller specialfil.');
    entries.push({path:relative, directory:stat.isDirectory(), bytes:stat.isFile()?Number(stat.size):0,
      dev:String(stat.dev), ino:String(stat.ino), modified:String(stat.mtimeNs), changed:String(stat.ctimeNs)});
    if (stat.isDirectory()) for (const name of readdirSync(absolute).sort()) visit(relative + '/' + name);
  }
  if (optionalStat(root)) visit(path);
  return {entries, files:entries.filter(e=>!e.directory).length, bytes:entries.reduce((n,e)=>n+e.bytes,0),
    snapshot:createHash('sha256').update(JSON.stringify(entries)).digest('hex')};
}

function cacheReferences(context,path,ownTask){
  const directory=metadataDirectory(context.repo),references=[],prefixes=path.split('/').slice(1).map((_,i)=>path.split('/').slice(0,i+2).join('/'));
  let complete=true;
  if(optionalStat(directory))for(const name of readdirSync(directory).sort()){
    const task=name.slice(0,-5);if(!name.endsWith('.json')||!taskName(task)||task===ownTask)continue;
    try{const record=readRecord(context,task),serialized=JSON.stringify(record).replace(/\\+/g,'/');
      if(prefixes.some(prefix=>serialized.includes(prefix)))references.push({task,owner:record.owner,status:record.status});
    }catch{complete=false;references.push({task,reason:'unreadable-handoff'});}
  }
  return {complete,references};
}

function cleanCache(context, record, owner, apply) {
  const policy = cachePolicy(context), items = [];
  for (const artifact of record.cacheArtifacts ?? []) {
    const item = {task:record.task,path:artifact.path,owner:artifact.owner,files:0,bytes:0,removedFiles:0,removedBytes:0,deleted:false};
    items.push(item);
    if (record.owner !== owner || artifact.owner !== owner) { item.reason='other-owner'; continue; }
    if (record.status !== 'done') { item.reason='task-not-done'; continue; }
    if (artifact.kind !== 'temporary') { item.reason='protected-'+artifact.kind; continue; }
    if (artifact.state !== 'consumed') { item.reason='artifact-active'; continue; }
    try {
      if (context.trees.some(tree=>samePath(tree.path,record.worktree))) {
        const live=liveState(context,record.worktree);
        if(live.dirty||live.head!==record.head||live.branch!==record.branch) {item.reason='worktree-changed';continue;}
      }
      const target = cachePath(context, artifact.path, policy);
      const refs=cacheReferences(context,artifact.path,record.task);
      if(!refs.complete||refs.references.length)fail('Cache kan fortfarande behövas enligt andra överlämningar.');
      if(artifact.legacyFile){
        const stat=optionalStat(target);if(stat&&!stat.isFile())fail('Äldre cache får bara tas över fil för fil.');
      }
      if (context.trees.some(tree => samePath(tree.path, target) || resolve(tree.path).toLowerCase().startsWith(resolve(target).toLowerCase()+'/') || resolve(tree.path).toLowerCase().startsWith(resolve(target).toLowerCase()+'\\'))) fail('Registrerad worktree i cache.');
      if (git(context.repo, ['check-ignore', '-q', '--', artifact.path], [0, 1]) === null
        || git(context.repo, ['ls-files', '--', artifact.path]).trim()) fail('Cache får inte vara spårad eller oignorerad.');
      const inventory = cacheInventory(context, artifact.path, policy);
      item.files=inventory.files;item.bytes=inventory.bytes;
      if (!inventory.entries.length) { item.reason='already-absent'; continue; }
      if (inventory.snapshot !== artifact.snapshot) { item.reason='inventory-changed'; continue; }
      item.reason=apply?'deleted':'eligible';
      if (!apply) continue;
      if (cacheInventory(context, artifact.path, policy).snapshot !== inventory.snapshot) fail('Cache ändrades före radering.');
      for (const entry of [...inventory.entries].reverse()) {
        const path = cachePath(context, entry.path, policy), stat=lstatSync(path,{bigint:true});
        if (String(stat.dev)!==entry.dev || String(stat.ino)!==entry.ino || stat.isFile() && (String(stat.mtimeNs)!==entry.modified || String(stat.ctimeNs)!==entry.changed || Number(stat.size)!==entry.bytes || stat.nlink!==1n)) fail('Cache ändrades under radering.');
        if (entry.directory) rmdirSync(path); else {unlinkSync(path);item.removedFiles++;item.removedBytes+=entry.bytes;}
      }
      item.deleted=true;
    } catch (error) { item.reason='preserved'; item.detail=error.message; }
  }
  return {items,removedFiles:items.reduce((n,i)=>n+i.removedFiles,0),removedBytes:items.reduce((n,i)=>n+i.removedBytes,0)};
}

function writeRecord(context, record) {
  validate(record);
  const content = `${JSON.stringify(record, null, 2)}\n`;
  if (Buffer.byteLength(content) > 32768) fail('Överlämningen får vara högst 32 KiB.');
  if (git(context.repo, ['check-ignore', '-q', '--', `.worktrees/.handoffs/${record.task}.json`], [0, 1]) === null) fail('Ignorera /.worktrees/ innan metadata sparas.');
  const directory=metadataDirectory(context.repo,true),temporary=join(directory,`.${record.task}-${randomUUID()}.tmp`);
  try { writeFileSync(temporary,content,{flag:'wx',mode:0o600});renameSync(temporary,join(directory,`${record.task}.json`)); }
  finally { if(optionalStat(temporary))unlinkSync(temporary); }
}

function liveState(context, input) {
  if (!absolute(input)) fail('--worktree måste vara en absolut sökväg.');
  // Check membership before inspecting a path supplied by metadata.
  if (!context.trees.some(tree => samePath(tree.path, input))) fail('Worktreen är inte registrerad i detta repo.');
  const worktree = realpathSync(input);
  if (!samePath(worktree, git(worktree, ['rev-parse', '--show-toplevel']).trim())
    || !samePath(context.commonDir, realpathSync(git(worktree, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim()))) fail('Worktreen hör inte längre till detta repo.');
  const head = git(worktree, ['rev-parse', 'HEAD']).trim();
  const branch = git(worktree, ['symbolic-ref', '--quiet', '--short', 'HEAD'], [0, 1])?.trim() ?? null;
  const entries = git(worktree, ['status', '--porcelain=v1', '-z', '--untracked-files=normal']).split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i < entries.length; i++) {
    const code = entries[i].slice(0, 2), path = entries[i].slice(3);
    changes.push({ code, path, ...(/[RC]/.test(code) ? { from: entries[++i] } : {}) });
  }
  return { worktree, head, branch, dirty: changes.length > 0, changes };
}

export function run(argv) {
  const [command, ...args] = argv;
  if (command === '--help') return { usage: [
    'list --repo <absolute main checkout>',
    'resume --repo <repo> --task <name>',
    'record --repo <repo> --task <name> --worktree <absolute path> --owner <owner> --status active|paused|done --goal <goal> --scope <relative path> --verified <latest checks> --next <next step>',
    'cache-artifact --repo <repo> --task <name> --owner <owner> --path .cache/<task>/<path> --purpose <text> --kind temporary|evidence|backup|decision --state active|consumed',
    'cache-artifact ... --legacy-file --path .cache/<reviewed-existing-file> (one file, never a folder)',
    'cache-inspect --repo <repo> --path .cache/<path>',
    'cache-clean --repo <repo> --owner <owner> [--task <name>] [--apply]',
  ], note: 'Repeat --scope for more paths. Resume never writes. Record done cleans only registered consumed temporary cache for that owner. Exit: 0 success, 1 invalid input, 2 warnings.' };
  const apply=command==='cache-clean'&&args.includes('--apply');
  if(apply){if(args.filter(arg=>arg==='--apply').length!==1)fail('Dubblerad --apply.');args.splice(args.indexOf('--apply'),1);}
  const legacyFile=command==='cache-artifact'&&args.includes('--legacy-file');
  if(legacyFile){if(args.filter(arg=>arg==='--legacy-file').length!==1)fail('Dubblerad --legacy-file.');args.splice(args.indexOf('--legacy-file'),1);}
  const allowed = command === 'record' ? ['repo', 'task', 'worktree', 'owner', 'status', 'goal', 'scope', 'verified', 'next']
    : command === 'cache-artifact' ? ['repo','task','owner','path','purpose','kind','state']
    : command === 'cache-inspect' ? ['repo','path']
    : command === 'cache-clean' ? ['repo','owner','task'] : command === 'resume' ? ['repo', 'task'] : command === 'list' ? ['repo'] : [];
  if (!allowed.length) fail('Använd list, record, resume, cache-artifact eller cache-clean.');
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].replace(/^--/, '');
    if (!args[i].startsWith('--') || !allowed.includes(key) || !args[i + 1] || args[i + 1].startsWith('--') || (key !== 'scope' && key in options)) fail(`Ogiltigt eller dubblerat argument: ${args[i]}`);
    if (key === 'scope') (options.scope ??= []).push(args[i + 1]); else options[key] = args[i + 1];
  }
  const required=command==='cache-clean'?['repo','owner']:allowed;
  if (required.some(key => !(key in options))) fail(`Obligatoriska argument: ${required.map(key => `--${key}`).join(' ')}`);
  const context = repository(options.repo);
  if(command==='cache-inspect'){
    const target=cachePath(context,options.path,cachePolicy(context)),stat=optionalStat(target);
    return {path:options.path,exists:Boolean(stat),file:stat?.isFile()??false,bytes:stat?.isFile()?stat.size:0,...cacheReferences(context,options.path)};
  }
  if(command==='cache-clean'){
    if(!text(options.owner))fail('Ägare krävs.');
    const directory=metadataDirectory(context.repo),tasks=options.task?[options.task]:optionalStat(directory)?readdirSync(directory).filter(name=>name.endsWith('.json')&&taskName(name.slice(0,-5))).map(name=>name.slice(0,-5)).sort():[];
    const reports=tasks.map(task=>{try{return {task,...cleanCache(context,readRecord(context,task),options.owner,apply)};}catch{return {task,preserved:true,reason:'invalid-handoff-or-policy'};}});
    return {apply,reports,removedFiles:reports.reduce((n,r)=>n+(r.removedFiles??0),0),removedBytes:reports.reduce((n,r)=>n+(r.removedBytes??0),0)};
  }
  if (command === 'list') {
    const directory = metadataDirectory(context.repo);
    const tasks = optionalStat(directory) ? readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith('.json') && taskName(entry.name.slice(0, -5))).map(entry => entry.name.slice(0, -5)).sort() : [];
    return { repo: context.repo, tasks, worktrees: context.trees };
  }
  const previous = readRecord(context, options.task, command === 'record');
  if(command==='cache-artifact'){
    if(previous.owner!==options.owner)fail('Endast uppdragets registrerade ägare får deklarera cache.');
    const artifact={path:options.path,owner:options.owner,purpose:options.purpose,kind:options.kind,state:options.state,snapshot:null,legacyFile};
    // Validate shape before any filesystem read; consumed temporary gets its seal next.
    validateArtifact({...artifact,snapshot:artifact.kind==='temporary'&&artifact.state==='consumed'?'0'.repeat(64):null},previous.task);
    const old=previous.cacheArtifacts??[],existing=old.find(a=>a.path.toLowerCase()===artifact.path.toLowerCase());
    if(old.some(a=>a!==existing&&overlap(a.path,artifact.path))||existing&&(existing.owner!==options.owner||existing.kind!==artifact.kind&&existing.kind!=='temporary'||existing.legacyFile&&!artifact.legacyFile))fail('Byt inte ägare/skyddstyp eller överlappa registrerad cache.');
    if(artifact.legacyFile){
      const policy=cachePolicy(context),target=cachePath(context,artifact.path,policy),stat=optionalStat(target),refs=cacheReferences(context,artifact.path,previous.task);
      if(!stat?.isFile()||stat.nlink!==1||!refs.complete||refs.references.length)fail('Granska ägare och andra överlämningar först; endast en vanlig äldre fil får tas över.');
    }
    if(artifact.kind==='temporary'&&artifact.state==='consumed')artifact.snapshot=cacheInventory(context,artifact.path,cachePolicy(context)).snapshot;
    const record={...previous,cacheArtifacts:[...old.filter(a=>a!==existing),artifact],recordedAt:new Date().toISOString()};
    writeRecord(context,record);return {handoff:record,warnings:[]};
  }
  if (command === 'resume') {
    const warnings = [];
    if (previous.status === 'active') warnings.push(`Aktiv ägare: ${previous.owner}. Samordna innan arbete tas över; statusen är ingen låsning eller behörighet.`);
    if (previous.status === 'done') warnings.push('Uppdraget är markerat klart. Kontrollera det nya uppdraget innan fortsatt arbete.');
    let current = null;
    try { current = liveState(context, previous.worktree); } catch (error) { warnings.push(error.message); }
    if (current && current.head !== previous.head) warnings.push('HEAD har ändrats sedan överlämningen. Läs den aktuella diffen och verifiera nästa steg.');
    if (current && current.branch !== previous.branch) warnings.push('Branchen har ändrats sedan överlämningen.');
    if (current && current.branch === null) warnings.push('Worktreen har detached HEAD.');
    return { handoff: previous, current, warnings };
  }
  const warnings = previous?.status === 'active' && previous.owner !== options.owner
    ? [`Överlämningens aktiva ägare ändras från ${previous.owner} till ${options.owner} genom uttrycklig record. Föregående ägare bevaras; samordna det faktiska arbetet.`] : [];
  const current = liveState(context, options.worktree);
  const record = { version: 1, task: options.task, repo: context.repo, commonDir: context.commonDir, worktree: current.worktree,
    branch: current.branch, head: current.head, owner: options.owner,
    previousOwner: previous && previous.owner !== options.owner ? previous.owner : previous?.previousOwner ?? null,
    status: options.status, goal: options.goal,
    scope: options.scope, verified: options.verified, next: options.next, recordedAt: new Date().toISOString(),
    ...(previous?.cacheArtifacts?{cacheArtifacts:previous.cacheArtifacts}:{}) };
  writeRecord(context,record);
  const cache=record.status==='done'&&record.cacheArtifacts?.length?cleanCache(context,record,options.owner,true):null;
  return { handoff: record, current, warnings,...(cache?{cache}:{}) };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const result = run(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
    if (result.warnings?.length) process.exitCode = 2;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
