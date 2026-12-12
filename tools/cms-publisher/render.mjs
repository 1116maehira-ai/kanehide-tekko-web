import {createHash} from 'node:crypto';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const sha256=data=>createHash('sha256').update(data).digest('hex');
export const gitBlob=data=>createHash('sha1').update('blob '+Buffer.byteLength(data)+'\0').update(data).digest('hex');
export function once(source,regex,replacement){const matches=[...source.matchAll(new RegExp(regex.source,regex.flags.includes('g')?regex.flags:regex.flags+'g'))];if(matches.length!==1)throw Error('SOURCE_CHANGED');return source.replace(regex,replacement);}
export function titleParts(value){const text=value.trim(),at=text.indexOf(' FOR ');if(at>0)return [text.slice(0,at),text.slice(at+1)];if(text.includes('\n'))return text.split('\n').filter(Boolean);const words=text.split(/\s+/);if(words.length>3){const n=Math.ceil(words.length/2);return [words.slice(0,n).join(' '),words.slice(n).join(' ')];}return [text];}
const layout='.cms-hero-copy{min-width:0;align-self:end}.cms-hero-sub{color:white;font-size:clamp(16px,1.6vw,24px);line-height:1.65;letter-spacing:.05em;margin:14px 0 0;max-width:900px;overflow-wrap:anywhere}.cms-hero-sub[hidden]{display:none}.hero h1 span{max-width:100%}.hero h1 b{overflow-wrap:anywhere}@media(max-width:650px){.cms-hero-sub{font-size:16px;line-height:1.5;margin-top:10px}}';
export function renderApprovedHTML(html,plan,releaseId){
 if(!/^[a-f0-9-]{36}$/.test(releaseId))throw Error('INVALID_RELEASE');
 const v=plan.values;
 const heroImage=v.heroImage.kind==='original'?'assets/hero-upload-poster.jpg':v.heroImage.target.replace(/^publish\//,'');
 const aboutImage=v.aboutImage.kind==='original'?'assets/about-meeting-dec10.webp':v.aboutImage.target.replace(/^publish\//,'');
 const heading=`<div class="cms-hero-copy" data-cms-slot="hero"><h1 aria-label="${esc(v.heroTitle)}">${titleParts(v.heroTitle).map(line=>`<span><b>${esc(line)}</b></span>`).join('')}</h1><p class="cms-hero-sub"${v.heroSub?'':' hidden'}>${esc(v.heroSub)}</p></div>`;
 html=html.includes('data-cms-slot="hero"')?once(html,/<div class="cms-hero-copy" data-cms-slot="hero">[\s\S]*?<\/div>/,()=>heading):once(html,/<h1\b[^>]*>[\s\S]*?<\/h1>/,()=>heading);
 html=once(html,/(<span class="about-company-message">)[\s\S]*?(<\/span>)/,(_,a,b)=>a+esc(v.aboutTitle)+b);
 html=once(html,/(<p class="about-company-body">)[\s\S]*?(<\/p>)/,(_,a,b)=>a+esc(v.aboutBody)+b);
 html=once(html,/(<div class="world-sticky"[^>]*><img\b[^>]*\bsrc=")[^"]*(")/,(_,a,b)=>a+esc(heroImage)+b);
 html=once(html,/(<video\b[^>]*id="hero-video"[^>]*poster=")[^"]*(")/,(_,a,b)=>a+esc(heroImage)+b);
 html=once(html,/(<button class="movie-thumb about-company-play"[^>]*><img\b[^>]*\bsrc=")[^"]*(")/,(_,a,b)=>a+esc(aboutImage)+b);
 html=once(html,/<title>[^<]*<\/title>/,()=>'<title>'+esc(plan.seo.title)+'</title>');
 for(const [key,value]of [['description',plan.seo.description],['og:title',plan.seo.title],['og:description',plan.seo.description]])html=once(html,new RegExp('(<meta (?:name|property)="'+key+'" content=")[^"]*(")'),(_,a,b)=>a+esc(value)+b);
 html=html.replace(/<meta name="cms-release" content="[a-f0-9-]+">/g,'').replace(/<style id="cms-published-layout">[\s\S]*?<\/style>/g,'');
 const css=layout+(v.heroImage.kind==='original'?'':'#hero-video,#motion-toggle{display:none!important}');
 return once(html,/<\/head>/,()=>`<meta name="cms-release" content="${releaseId}"><style id="cms-published-layout">${css}</style></head>`);
}
