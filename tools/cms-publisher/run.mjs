import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {preparePublication} from './plan.mjs';
import {renderApprovedHTML,gitBlob,sha256} from './render.mjs';
const endpoint='https://dqqvrmsuhhjlzexbjtmr.supabase.co/functions/v1/cms-publisher';
const repo='1116maehira-ai/kanehide-tekko-web';
const mode=process.argv[2],statePath=process.env.RUNNER_TEMP+'/cms-release-state.json';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
async function oidc(){const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);url.searchParams.set('audience',endpoint);const r=await fetch(url,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});if(!r.ok)throw Error('IDENTITY_UNAVAILABLE');return (await r.json()).value;}
async function call(op,payload={},binary=false){const token=await oidc();const r=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({op,payload}),signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('PUBLISHER_REJECTED');return binary?Buffer.from(await r.arrayBuffer()):r.json();}
async function output(k,v){await fs.appendFile(process.env.GITHUB_OUTPUT,`${k}=${v}\n`);}
async function remember(r){await fs.writeFile(statePath,JSON.stringify(r),{mode:0o600});}
async function hashes(paths){const result={};for(const p of paths)result[p]=gitBlob(await fs.readFile(p));return result;}
function planFor(r){const p=r.content;return preparePublication({profile:{role:'admin'},pages:[{id:'home',revision:1,draft:p,approved:p}],versions:[{id:r.version_id,pageId:'home',number:r.version_number,page:p}]},{pageId:'home',expectedRevision:1},{repository:repo,files:r.source_files});}
async function verifySources(expected){for(const [path,sha]of Object.entries(expected))if(!['publish/index.html','publish/style.css','publish/hero-layout.css','publish/app.js'].includes(path)||gitBlob(await fs.readFile(path))!==sha)throw Error('SOURCE_CHANGED');}
async function compile(r){
 await verifySources(r.source_files);const plan=planFor(r);
 for(const media of plan.media){const bytes=await call('media',{id:r.id,reference:media.reference},true);if(bytes.length>10485760||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')throw Error('MEDIA_INVALID');await fs.mkdir('publish/assets/cms',{recursive:true});await fs.writeFile(media.target,bytes);}
 const html=renderApprovedHTML(await fs.readFile('publish/index.html','utf8'),plan,r.id);await fs.writeFile('publish/index.html',html);
 return ['publish/index.html',...plan.media.map(m=>m.target)];
}
function commit(paths,message,branch){git('config','user.name','kanehide-cms-publisher');git('config','user.email','41898282+github-actions[bot]@users.noreply.github.com');git('add','--',...paths);git('commit','-m',message);const sha=git('rev-parse','HEAD');git('push','origin',`HEAD:refs/heads/${branch}`);return sha;}
async function prepare(){
 await output('has_release','false');const r=await call('claim');if(!r)return;
 await remember(r);
 try{
  if(r.commit_sha){await verifySources(r.file_shas);if(sha256(await fs.readFile('publish/index.html'))!==r.html_sha256)throw Error('SOURCE_CHANGED');}
  else{
   // Recover a push that completed immediately before an interrupted callback.
   const html=await fs.readFile('publish/index.html','utf8');
   if(html.includes(`<meta name="cms-release" content="${r.id}">`)){
    if(!git('log','-1','--format=%s','--','publish/index.html').includes(r.id))throw Error('SOURCE_CHANGED');
    r.commit_sha=git('log','-1','--format=%H','--','publish/index.html');
   }else{const paths=await compile(r);r.commit_sha=commit(paths,`CMS publication ${r.id}`,'main');}
   r.file_shas=await hashes(Object.keys(r.source_files));r.html_sha256=sha256(await fs.readFile('publish/index.html'));
   await call('committed',{id:r.id,commitSha:r.commit_sha,files:r.file_shas,htmlSha256:r.html_sha256});await remember(r);
  }
  await output('has_release','true');
 }catch(e){await call('failed',{id:r.id,code:e.message}).catch(()=>{});throw e;}
}
async function verify(){const r=JSON.parse(await fs.readFile(statePath,'utf8'));let matched=false;
 for(let n=0;n<18;n++){const res=await fetch('https://kanehide-tekko.co.jp/?cms_verify='+encodeURIComponent(r.id)+'&try='+n,{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000)}).catch(()=>null);if(res?.ok&&sha256(Buffer.from(await res.arrayBuffer()))===r.html_sha256){matched=true;break;}await new Promise(resolve=>setTimeout(resolve,10000));}
 if(!matched){await call('failed',{id:r.id,code:'DEPLOYMENT_UNVERIFIED'});throw Error('DEPLOYMENT_UNVERIFIED');}
 await call('verified',{id:r.id,commitSha:r.commit_sha,htmlSha256:r.html_sha256});console.log('Publication verified.');
}
async function fail(){try{const r=JSON.parse(await fs.readFile(statePath,'utf8'));await call('failed',{id:r.id,code:'PUBLISH_FAILED'});}catch{console.log('No active release to mark.');}}
async function validation(){
 if(process.env.GITHUB_REF!=='refs/heads/cms-publication-validation-dec12')throw Error('VALIDATION_BRANCH_REQUIRED');
 const probe=await call('probe');if(probe.channel!=='validation')throw Error('IDENTITY_DENIED');
 const paths=['publish/index.html','publish/style.css','publish/hero-layout.css','publish/app.js'];
 const original=await fs.readFile('publish/index.html'),source=await hashes(paths),mainBefore=git('ls-remote','origin','refs/heads/main').split(/\s/)[0];
 const id=crypto.randomUUID(),content={id:'home',path:'/',values:{heroTitle:'CMS PUBLICATION CHECK',heroSub:'確認用の文章です。',aboutTitle:'安全は全てに優先する。',aboutBody:'公開処理と復元の検証です。',heroImage:'assets/hero-upload-poster.webp',aboutImage:'assets/about-meeting-dec10.webp'},seoTitle:'CMS publication validation',seoDescription:'Isolated validation only.'};
 const r={id,version_id:id,version_number:1,content,source_files:source};
 let writtenCommit,restoredCommit;
 try{const changes=await compile(r);writtenCommit=commit(changes,`Validate CMS publication ${id}`,'cms-publication-validation-dec12');
  git('fetch','origin','cms-publication-validation-dec12');if(git('rev-parse','FETCH_HEAD')!==writtenCommit)throw Error('WRITE_VERIFICATION_FAILED');
 }finally{await fs.writeFile('publish/index.html',original);if(git('status','--porcelain','--','publish/index.html'))restoredCommit=commit(['publish/index.html'],`Restore validation page ${id}`,'cms-publication-validation-dec12');}
 if(!writtenCommit||!restoredCommit||gitBlob(await fs.readFile('publish/index.html'))!==source['publish/index.html']||git('ls-remote','origin','refs/heads/main').split(/\s/)[0]!==mainBefore)throw Error('RESTORE_VERIFICATION_FAILED');
 await call('validated',{writtenCommit,restoredCommit,mainUnchanged:true});console.log('Isolated publication and restoration verified. Production unchanged.');
}
try{if(mode==='prepare')await prepare();else if(mode==='verify')await verify();else if(mode==='fail')await fail();else if(mode==='validation')await validation();else if(mode==='probe')console.log(JSON.stringify(await call('probe')));else throw Error('MODE_REQUIRED');}catch(e){console.error('CMS publisher:',/^[A-Z_]+$/.test(e.message)?e.message:'PUBLISH_FAILED');process.exitCode=1;}
