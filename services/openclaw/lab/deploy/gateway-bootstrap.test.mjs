import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { prepareGatewayOwner, gatewayStartupFailure, runGatewayInit, runGatewayBootstrap } from './gateway-bootstrap.mjs';

function fixture({ uid=0, gid=0, owner=0, group=1000, directory=true, groups=[0], env={}, failure }={}) {
  const calls=[];let closed=false;
  const record=(name,...args)=>{calls.push([name,...args]);if(failure===name)throw Error('PRIVATE');};
  // A spy: any other file system call (chmod, a recursive walk, a file read) fails the test.
  const filesystem=new Proxy({
    constants:{O_RDONLY:0,O_DIRECTORY:65536,O_NOFOLLOW:131072},
    openSync(path,flags){record('open',path,flags);return 42;},
    fstatSync(fd){record('stat',fd);return {uid:owner,gid:group,isDirectory:()=>directory};},
    fchownSync(fd,nextUid,nextGid){record('chown',fd,nextUid,nextGid);owner=nextUid;group=nextGid;},
    closeSync(fd){record('close',fd);closed=true;},
  },{get:(target,name)=>{if(!Object.hasOwn(target,name))assert.fail(`unexpected filesystem.${String(name)}`);return target[name];}});
  const system={platform:'linux',env:{OPENCLAW_STATE_DIR:'/data/openclaw',...env},
    getuid:()=>uid,geteuid:()=>uid,getgid:()=>gid,getegid:()=>gid,getgroups:()=>groups,
    setgroups(value){record('groups',value);groups=value;},
    setgid(value){record('gid',value);gid=value;},
    setuid(value){record('uid',value);uid=value;},
  };
  return {filesystem,system,calls,closed:()=>closed};
}

test('mounted root-owned directory gets exact node ownership before groups/gid/uid are dropped',()=>{
  const f=fixture();prepareGatewayOwner(f);
  assert.deepEqual(f.calls,[['open','/data/openclaw',196608],['stat',42],['chown',42,1000,1000],['stat',42],
    ['close',42],['groups',[]],['gid',1000],['uid',1000]]);
  assert.equal(f.system.getuid(),1000);assert.equal(f.system.getgid(),1000);assert.deepEqual(f.system.getgroups(),[]);
});

test('already node-owned directory is not rewritten; a node runtime remains unprivileged',()=>{
  for(const uid of [0,1000]) {
    const f=fixture({uid,gid:1000,owner:1000,groups:[1000]});prepareGatewayOwner(f);
    assert.equal(f.calls.some(([name])=>name==='chown'),false);
    assert.equal(f.system.getuid(),1000);assert.equal(f.closed(),true);
  }
});

test('root HOME and identity environment are reset only after the verified privilege drop',()=>{
  const f=fixture({env:{HOME:'/root',USER:'root',LOGNAME:'root',OPENCLAW_CONFIG_PATH:'/data/openclaw/openclaw.json',
    OPENCLAW_API_KEY:'test-secret-preserved'}});
  const setuid=f.system.setuid;
  f.system.setuid=(uid)=>{assert.equal(f.system.env.HOME,'/root');setuid(uid);};
  prepareGatewayOwner(f);
  assert.deepEqual(f.system.env,{OPENCLAW_STATE_DIR:'/data/openclaw',HOME:'/home/node',USER:'node',LOGNAME:'node',
    OPENCLAW_CONFIG_PATH:'/data/openclaw/openclaw.json',OPENCLAW_API_KEY:'test-secret-preserved'});
  const failed=fixture({env:{HOME:'/root'},failure:'uid'});
  assert.throws(()=>prepareGatewayOwner(failed));
  assert.equal(failed.system.env.HOME,'/root');
});

test('bootstrap loads the starter after identity/environment setup and gives diagnostics a bounded phase',async()=>{
  const f=fixture({env:{HOME:'/root'}});const output=[];
  const ok=await runGatewayBootstrap({owner:()=>prepareGatewayOwner(f),logger:{info:s=>output.push(s),error:s=>output.push(s)},
    loadStarter:async()=>{
      assert.equal(f.system.getuid(),1000);assert.equal(f.system.getgid(),1000);assert.deepEqual(f.system.getgroups(),[]);
      assert.equal(f.system.env.HOME,'/home/node');
      return {startGateway:async({onPhase})=>{onPhase('config-validate');throw Object.assign(Error('PRIVATE key/path'),{code:'GATEWAY_CONFIG_VALIDATION_FAILED'});}};
    }});
  assert.equal(ok,false);
  assert.equal(output.at(-1),'Gateway startup failed; phase=config-validate code=GATEWAY_CONFIG_VALIDATION_FAILED.');
  assert.equal(output.some(value=>value.includes('PRIVATE')),false);
});

test('bootstrap stops before importing on owner failure and reports import failures without private text',async()=>{
  for(const failure of ['owner','import']) {
    let imported=false;const errors=[];
    const ok=await runGatewayBootstrap({owner:()=>{if(failure==='owner')throw Error('PRIVATE');},
      loadStarter:async()=>{imported=true;throw Object.assign(Error('PRIVATE'),{code:'EACCES'});},
      logger:{info:()=>{},error:value=>errors.push(value)}});
    assert.equal(ok,false);assert.equal(imported,failure==='import');
    assert.deepEqual(errors,[`Gateway startup failed; phase=${failure==='owner'?'mount-owner':'starter-import'} code=${failure==='owner'?'UNAVAILABLE':'EACCES'}.`]);
  }
  assert.equal(gatewayStartupFailure({message:'PRIVATE',code:'SECRET_TOKEN'},'PRIVATE'),
    'Gateway startup failed; phase=runtime-start code=UNAVAILABLE.');
  assert.equal(await runGatewayBootstrap({owner:()=>{},loadStarter:async()=>({startGateway:async()=>{}}),
    logger:{info:()=>{},error:()=>assert.fail('unexpected failure')}}),true);
});

test('unknown owners, non-directories, alternate mounts and unexpected runtime identities fail closed',()=>{
  for(const options of [{owner:77},{directory:false},{uid:77},{env:{OPENCLAW_STATE_DIR:'/other'}},
    {uid:1000,gid:1000,owner:0,groups:[1000]},{uid:1000,gid:1000,owner:1000,groups:[0]}]) {
    const f=fixture(options);assert.throws(()=>prepareGatewayOwner(f),/gateway_mount_owner_unavailable/);
    assert.equal(f.calls.some(([name])=>name==='chown'),false);
    if(f.calls.some(([name])=>name==='open'))assert.equal(f.closed(),true);
  }
});

test('ownership failures close the descriptor and privilege-drop failures stop startup',()=>{
  for(const failure of ['stat','chown','groups','gid','uid']) {
    const f=fixture({failure});assert.throws(()=>prepareGatewayOwner(f),/PRIVATE/);
    assert.equal(f.closed(),true);
    if(['stat','chown'].includes(failure))assert.equal(f.calls.some(([name])=>name==='uid'),false);
  }
  const f=fixture();f.system.setuid=()=>{};assert.throws(()=>prepareGatewayOwner(f),/gateway_mount_owner_unavailable/);
});

// Owner and mode of each image path after the Dockerfile's RUN and COPY lines (the base image's paths are root:root 0755).
// A line this reader does not model (continuation, JSON or glob COPY, --from, shell separators, symbolic chmod) fails.
const isDirectory=source=>statSync(new URL(`../${source}`,import.meta.url),{throwIfNoEntry:false})?.isDirectory()??false;
const octal=mode=>{assert.match(mode,/^[0-7]{3,4}$/,`octal mode ${mode}`);return mode;};
function imagePaths(docker) {
  const paths=new Map(),key=path=>path.replace(/(.)\/+$/,'$1'),set=(path,change)=>paths.set(key(path),{owner:'root:root',mode:'0755',...paths.get(key(path)),...change});
  for(const [line,op,args] of docker.matchAll(/^(RUN|COPY) (.+)$/gm)) {
    assert.ok(!/\\\s*$/.test(args)&&!(op==='COPY'?/^\s*\[|[*?[]|--from=/:/[;|`]|\$\(/).test(args),`unsupported Dockerfile line: ${line}`);
    if(op==='COPY') {
      const words=args.trim().split(/\s+/),flags=Object.fromEntries(words.filter(word=>word.startsWith('--')).map(word=>word.slice(2).split('=')));
      const operands=words.filter(word=>!word.startsWith('--')),destination=operands.pop(),owner=flags.chown??'root:root';
      for(const source of operands) {
        // Docker copies a directory's contents into the destination (a missing destination gets the --chown owner).
        if(isDirectory(source)){if(!paths.has(key(destination)))set(destination,{owner});}
        else set(destination.endsWith('/')?destination+source.split('/').at(-1):destination,{owner,mode:octal(flags.chmod??'0644')});
      }
    } else for(const [command,...words] of args.split('&&').map(part=>part.trim().split(/\s+/))) {
      if(command==='mkdir')for(const path of words.filter(word=>word!=='-p'))set(path,{});
      else if(command==='chown'){assert.ok(!words.includes('-R'),'no recursive chown');for(const path of words.slice(1))set(path,{owner:words[0]});}
      else if(command==='chmod')for(const path of words.slice(1))set(path,{mode:octal(words[0])});
      else assert.equal(command,'test','every other RUN command only checks');
    }
  }
  return paths;
}
// node is uid/gid 1000 in the pinned image; an owner can always chmod its own path.
const NODE=new Set(['node','1000']);
const nodeWritable=({owner,mode})=>{const [user,group=user]=owner.split(':'),bits=parseInt(mode,8);return NODE.has(user)||(NODE.has(group)&&(bits&0o020)>0)||(bits&0o002)>0;};

test('Docker runs a root-owned bootstrap that the node user can neither rewrite nor replace',()=>{
  const docker=readFileSync(new URL('./Dockerfile.gateway',import.meta.url),'utf8');
  assert.deepEqual(JSON.parse(docker.match(/^ENTRYPOINT (.+)$/m)[1]),[]);
  const command=JSON.parse(docker.match(/^CMD (.+)$/m)[1]);
  assert.deepEqual(command,['node','/opt/croupier-gateway/gateway-bootstrap.mjs']);
  const paths=imagePaths(docker),bootstrap=command[1],directory=bootstrap.slice(0,bootstrap.lastIndexOf('/'));
  for(const path of [bootstrap,directory]){assert.ok(paths.has(path),path);assert.equal(nodeWritable(paths.get(path)),false,`${path} runs as root and stays root's`);}
  assert.equal(paths.get('/data/openclaw').owner,'node:node','the unmounted state directory belongs to node');
});

test('init handoff follows irreversible identity drop and execs the pinned unprivileged reaper', () => {
  const f = fixture(); let executed = false;
  assert.equal(runGatewayInit({ owner: () => prepareGatewayOwner(f),
    system: { execPath: '/usr/local/bin/node', env: f.system.env },
    execute(file, args, env) {
      executed = true;
      assert.equal(f.system.getuid(), 1000); assert.equal(f.system.getgid(), 1000);
      assert.equal(file, '/usr/bin/tini');
      assert.deepEqual(args, ['/usr/bin/tini', '-s', '--', '/usr/local/bin/node',
        '/opt/croupier-gateway/gateway-bootstrap.mjs', '--runtime']);
      assert.equal(env.HOME, '/home/node');
    }, logger: { error: () => assert.fail('unexpected failure') } }), true);
  assert.equal(executed, true);
  const errors = [];
  assert.equal(runGatewayInit({ owner: () => { throw Error('PRIVATE'); },
    execute: () => assert.fail('must not exec after owner failure'), logger: { error: v => errors.push(v) } }), false);
  assert.equal(runGatewayInit({ owner: () => {}, execute: () => { throw Object.assign(Error('PRIVATE'), { code: 'ENOENT' }); },
    logger: { error: v => errors.push(v) } }), false);
  assert.deepEqual(errors, ['Gateway startup failed; phase=mount-owner code=UNAVAILABLE.',
    'Gateway startup failed; phase=init-exec code=ENOENT.']);
});
