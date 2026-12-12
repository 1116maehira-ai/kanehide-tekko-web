// Read-only preparation for the production publisher. No GitHub write credentials
// or production writes are available here. Content comes only from a verified
// CMS approval snapshot; client-supplied content is never accepted.
const same=(a,b)=>canonical(a)===canonical(b);
function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
const textFields={heroTitle:200,heroSub:200,aboutTitle:200,aboutBody:3000};
const images={heroImage:'assets/hero-upload-poster.webp',aboutImage:'assets/about-meeting-dec10.webp'};
const failure=code=>{throw Error(code);};
export function preparePublication(state,{pageId,expectedRevision},source){
 if(!['admin','approver'].includes(state?.profile?.role))failure('CMS_ROLE_REQUIRED');
 if(pageId!=='home')failure('CMS_PUBLICATION_PAGE_UNSUPPORTED');
 const row=state.pages?.find(p=>p.id===pageId);
 if(!row||!Number.isSafeInteger(expectedRevision)||row.revision!==expectedRevision)failure('CMS_CONFLICT');
 if(row.pending)failure('CMS_PENDING');
 if(!row.approved)failure('CMS_APPROVAL_REQUIRED');
 if(!same(row.draft,row.approved))failure('CMS_UNAPPROVED_CHANGES');
 const versions=(state.versions||[]).filter(v=>v.pageId===pageId).sort((a,b)=>b.number-a.number);
 const version=versions[0];
 if(!version||!same(version.page,row.approved))failure('CMS_APPROVAL_MISMATCH');
 const approved=version.page;
 if(approved.id!=='home'||approved.path!=='/')failure('CMS_PUBLICATION_PAGE_UNSUPPORTED');
 if(source?.repository!=='1116maehira-ai/kanehide-tekko-web'||!['publish/index.html','publish/style.css','publish/hero-layout.css'].every(k=>/^[a-f0-9]{40}$/.test(source.files?.[k]||'')))failure('CMS_SOURCE_REQUIRED');
 const values={},media=[];
 for(const [key,max]of Object.entries(textFields)){
  const value=approved.values?.[key];
  if(typeof value!=='string'||value.length>max||(['heroTitle','aboutTitle'].includes(key)&&!value.trim()))failure('CMS_PUBLICATION_CONTENT_INVALID');
  values[key]=value;
 }
 for(const [key,original]of Object.entries(images)){
  const value=approved.values?.[key];
  if(value===original)values[key]={kind:'original',asset:original};
  else if(typeof value==='string'&&/^storage:\/\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.webp$/.test(value)){
   const target='publish/assets/cms/'+value.slice(10).replace('/','-');
   values[key]={kind:'cms-media',target};media.push({reference:value,target});
  }else failure('CMS_IMAGE_NOT_ALLOWED');
 }
 for(const [key,max]of [['seoTitle',120],['seoDescription',500]])if(typeof approved[key]!=='string'||approved[key].length>max)failure('CMS_PUBLICATION_CONTENT_INVALID');
 return {schema:1,status:'prepared-only',productionConnected:false,pageId:'home',expectedRevision,approval:{id:version.id,number:version.number,date:version.date},source:{repository:source.repository,files:{...source.files}},target:'publish/index.html',values,seo:{title:approved.seoTitle,description:approved.seoDescription},media,requirements:['verify-source-shas','escape-text-and-attributes','materialize-approved-media','review-generated-page','explicit-publication','verify-deployment']};
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function handlePublicationPlan(request,config,source,fetcher=fetch){
 if(request.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'ORIGIN_NOT_ALLOWED'},403);
 const auth=request.headers.get('Authorization')||'';
 if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth))return json({error:'CMS_SESSION_REQUIRED'},401);
 try{
  if(Number(request.headers.get('Content-Length')||0)>1024)return json({error:'CMS_BAD_INPUT'},400);
  const raw=await request.text();if(raw.length>1024)return json({error:'CMS_BAD_INPUT'},400);
  const input=JSON.parse(raw);
  if(!input||Array.isArray(input)||Object.keys(input).some(k=>!['pageId','expectedRevision'].includes(k)))return json({error:'CMS_BAD_INPUT'},400);
  const res=await fetcher(config.supabaseUrl+'/rest/v1/rpc/cms_get_state',{method:'POST',headers:{apikey:config.publishableKey,Authorization:auth,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(15000)});
  if(!res.ok)return json({error:res.status===401||res.status===403?'CMS_SESSION_REQUIRED':'CMS_PREPARATION_UNAVAILABLE'},res.status===401||res.status===403?401:502);
  return json(preparePublication(await res.json(),input,source));
 }catch(e){
  const code=String(e.message);
  if(code==='CMS_ROLE_REQUIRED')return json({error:code},403);
  if(['CMS_CONFLICT','CMS_PENDING','CMS_UNAPPROVED_CHANGES','CMS_APPROVAL_MISMATCH','CMS_APPROVAL_REQUIRED'].includes(code))return json({error:code},409);
  if(['CMS_PUBLICATION_PAGE_UNSUPPORTED','CMS_PUBLICATION_CONTENT_INVALID','CMS_IMAGE_NOT_ALLOWED'].includes(code))return json({error:code},422);
  return json({error:e instanceof SyntaxError?'CMS_BAD_INPUT':'CMS_PREPARATION_UNAVAILABLE'},e instanceof SyntaxError?400:503);
 }
}
