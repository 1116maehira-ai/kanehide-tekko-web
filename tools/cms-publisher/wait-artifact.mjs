import {pathToFileURL} from 'node:url';

export async function waitForArtifact({repository,runId,name,token},fetcher=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))){
 if(repository!=='1116maehira-ai/kanehide-tekko-web'||!/^\d+$/.test(runId||'')||!/^github-pages-\d+-\d+$/.test(name||'')||!token)throw Error('Invalid artifact context');
 const url=`https://api.github.com/repos/${repository}/actions/runs/${runId}/artifacts?per_page=100`;
 for(let attempt=0;attempt<12;attempt++){
  const response=await fetcher(url,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error(`Artifact metadata HTTP ${response.status}`);
  const matches=(await response.json()).artifacts.filter(a=>a.name===name&&!a.expired);
  if(matches.length===1)return matches[0].id;
  if(matches.length>1)throw Error('Duplicate publication artifact');
  if(attempt<11)await pause(5000);
 }
 throw Error('Publication artifact not visible yet; retry the workflow');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await waitForArtifact({repository:process.env.GITHUB_REPOSITORY,runId:process.env.GITHUB_RUN_ID,name:process.env.PAGES_ARTIFACT_NAME,token:process.env.GH_TOKEN});
 console.log('Publication artifact is ready.');
}
