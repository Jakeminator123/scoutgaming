import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,open,rm,symlink,writeFile} from 'node:fs/promises';
import {dirname,join,relative,resolve,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {Worker} from 'node:worker_threads';
import config from '../../next.config.mjs';
import {layerVideo} from '../../../../test/fixtures/layer-media.mjs';

const appRoot=fileURLToPath(new URL('../../',import.meta.url));
const repositoryRoot=resolve(appRoot,'../..');
const limits={fileBytes:40*1024*1024,pixels:64_000_000,videoReadBytes:16*1024*1024,readBytes:4*1024*1024,reads:4096};

// Execute the unbundled worker using only the application's explicitly traced
// modules. Linking SDK dependencies cannot supply missing repository imports.
for(const prefix of ['', '/app'])for(const route of ['/api/forge/**','/api/videos/**','/api/layer-assets/**','/api/dealers/**','/api/project','/api/jobs/**']){
  test(`packaged media worker inspects a silent MP4 for ${prefix}${route}`,async()=>{
    const temporary=await mkdtemp(join(tmpdir(),'studio-worker-package-'));
    const packagedApp=join(temporary,'apps','studio');
    const dependencies=join(packagedApp,'node_modules');
    let handle,worker;
    try{
      await mkdir(packagedApp,{recursive:true});
      await symlink(join(appRoot,'node_modules'),dependencies,process.platform==='win32'?'junction':'dir');
      const includes=config.outputFileTracingIncludes[`${prefix}${route}`];
      assert.ok(Array.isArray(includes),'media route needs explicit worker tracing');
      for(const entry of includes.filter(path=>path.endsWith('.mjs')&&!path.includes('node_modules'))){
        const source=resolve(appRoot,entry),distance=relative(repositoryRoot,source);
        assert.ok(!isAbsolute(distance)&&!distance.startsWith('..'),'trace source must stay in the repository');
        const destination=join(temporary,distance);
        await mkdir(dirname(destination),{recursive:true});await copyFile(source,destination);
      }
      const bytes=layerVideo(),video=join(temporary,'silent.mp4');
      await writeFile(video,bytes);handle=await open(video,'r');
      const result=await new Promise((resolve,reject)=>{
        let message,error;
        worker=new Worker(join(packagedApp,'lib','layer-media-inspection-worker.mjs'),{
          workerData:{fd:handle.fd,size:bytes.length,contentType:'video/mp4',limits,studio:true},
          resourceLimits:{maxOldGenerationSizeMb:96,maxYoungGenerationSizeMb:16,stackSizeMb:4}});
        const timer=setTimeout(()=>{error=Error('packaged worker timed out');void worker.terminate();},5000);
        worker.once('message',value=>{message=value;});
        worker.once('error',value=>{error=value;});
        worker.once('exit',code=>{clearTimeout(timer);if(error)reject(error);else if(code!==0)reject(Error(`worker exit ${code}`));else resolve(message);});
      });
      assert.equal(result?.ok,true);
      assert.deepEqual(result.value,{width:32,height:24,contentType:'video/mp4',video:{hasAudio:false,fps:2,frames:2,durationMs:1000}});
    }finally{
      await worker?.terminate();await handle?.close();
      // Unlink the shared dependency junction before removing our own fixture.
      await rm(dependencies,{force:true,recursive:true});await rm(temporary,{force:true,recursive:true});
    }
  });
}
