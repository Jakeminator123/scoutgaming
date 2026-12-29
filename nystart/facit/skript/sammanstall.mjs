import fs from 'node:fs';
const H='.cache/facit/',U=H+'utfall/',las=f=>JSON.parse(fs.readFileSync(f,'utf8')),lista=las(H+'provlista.json');
const v1=new Map(las(U+'varv1/sammanfattning.json').resultat.map(r=>[r.fil,r])),v2=new Map(las(U+'varv2/sammanfattning.json').resultat.map(r=>[r.fil,r]));
const rigg={'test/fixtures/shared-wallet-sql-checks.mjs':['bord',10],'test/blackjack/postgres-shared-table.mjs':['bord',13],'test/presentation/runtime/postgres-presentation-receiver.mjs':['bord',6],'test/presentation/runtime/postgres-presentation-flow.mjs':['bord',8],'test/blackjack/postgres-shared-command.mjs':['bord',13],'test/fixtures/room-game-config-sql-checks.mjs':['spel',13],'test/operators/partner-team-postgres.mjs':['studio',11]};
const verktyg={bord:'tools/run-shared-table-qa.mjs',spel:'tools/run-room-game-config-qa.mjs',studio:'tools/studio-isolated-qa.mjs'};
const filer=lista.map(x=>{
  if(x.satt_korning==='rigg'){const [r,n]=rigg[x.fil],k=las(U+`riggar-varv1/${r}.json`);return{fil:x.fil,grupp:`rigg ${verktyg[r]}`,utfall:k.kod===0?'grön':'röd',antal_prov:n,sekunder:k.sekunder,fel:null};}
  if(x.satt_korning==='engine'){const n='motor-'+x.fil.split('/').pop().replace('.mjs',''),k=las(U+`riggar-varv1/${n}.json`),t=fs.readFileSync(U+`riggar-varv1/${n}.txt`,'utf8').match(/"tests-finished".*?"tests":(\d+)/);return{fil:x.fil,grupp:'rigg tools/run-engine-qa.mjs',utfall:k.kod===0?'grön':'röd',antal_prov:+t[1],sekunder:k.sekunder,fel:null};}
  const a=v1.get(x.fil),b=v2.get(x.fil);if(a.utfall!==b.utfall)throw Error('ostadig '+x.fil);
  return{fil:x.fil,grupp:x.grupp,utfall:a.utfall,antal_prov:a.antal_prov,sekunder:a.sekunder,fel:null};});
const p=filer.find(f=>f.fil==='test/storage/postgres-persistence.mjs'),s=filer.find(f=>f.fil==='ops/cloud/test/shutdown.test.mjs');
if(!p||!s)throw Error('saknas');
filer.push({fil:p.fil,grupp:'utanför CI: fallet som CI hoppar över, kört mot egen PostgreSQL',utfall:'röd',antal_prov:1,sekunder:las(U+'riggar-varv1/persistens.json').sekunder,fel:'ReferenceError: origins is not defined (test/storage/postgres-persistence.mjs:340)'});
filer.push({fil:s.fil,grupp:'Linux: hela filen, tre fall hoppas över på Windows',utfall:'grön',antal_prov:5,sekunder:9,fel:null});
const fron=las(H+'fron.json');
const ut={sha:'09a3002b042832e3bb091cff7105d17f8653144d',datum_saknas:true,node:'v24.22.3',sa_kordes:[
 'npm --prefix apps/admin ci; npm --prefix services/game|apps/speech|apps/web|apps/studio ci --ignore-scripts',
 'node .cache/facit/kor.mjs --ut varv1   (Windows; en process per fil med node --test, fyra i taget; med riktig Chrome)',
 'wsl -- bash /mnt/c/Users/jakem/dev/scoutgaming-arbete/facit-09a3002b/.cache/facit/riggar.sh varv1   (Linux, PostgreSQL 16.16)',
 'node .cache/facit/fron.mjs   (alla fasta frön)'],filer,fron};
fs.writeFileSync(process.argv[2],JSON.stringify(ut,null,1));
const c={};for(const f of filer.slice(0,200))c[f.utfall]=(c[f.utfall]||0)+1;
console.log(filer.length,c,'prov',filer.slice(0,200).reduce((n,f)=>n+(f.antal_prov||0),0),'utan antal',filer.filter(f=>f.antal_prov==null).map(f=>f.fil),'fron',fron.length,'roda fron',fron.filter(f=>f.utfall.gront===false).length);
const g={};for(const f of filer.slice(0,200)){const k=f.grupp.split('/')[0].startsWith('rigg')?f.grupp:f.grupp.split('/')[0];g[k]=(g[k]||0)+1}console.log(g);
const riggs=fs.readdirSync(U+'riggar-varv1').filter(f=>f.endsWith('.json')).map(f=>las(U+'riggar-varv1/'+f));console.log('riggtid',riggs.reduce((n,r)=>n+r.sekunder,0));
for(const pr of new Set(fron.map(f=>f.prov)))console.log(pr,fron.filter(f=>f.prov===pr).length,JSON.stringify(fron.find(f=>f.prov===pr)).slice(0,420));
