import {SIDE,MODEL_ID,referencesForProduct,decodeVector,compare} from './ranking.mjs';
import {N,FAST_VERSION,decodeRGB565,fromRGBA,quickRank,quickDecision,familyKey} from './fingerprint.mjs';
import {labelMatch} from './label-match.mjs';
import {editorKind} from '../catalog-sections.mjs';
let indexPromise,semanticIndexPromise,worker,workerSerial=0;
const dynamicCache=new Map();
let labelReaderPromise;
function loadLabelReader(){
 if(window.UltraReadProductLabel)return Promise.resolve(window.UltraReadProductLabel);
 if(!labelReaderPromise)labelReaderPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='/visual-search/label-reader-v3.js';script.async=true;
  const timer=setTimeout(()=>finish(Error('Product label reader timed out')),3000);
  function finish(error){clearTimeout(timer);script.onload=script.onerror=null;if(error){script.remove();reject(error);}else if(window.UltraReadProductLabel)resolve(window.UltraReadProductLabel);else reject(Error('Product label reader unavailable'));}
  script.onload=()=>finish();script.onerror=()=>finish(Error('Product label reader unavailable'));document.head.appendChild(script);
 }).catch(e=>{labelReaderPromise=null;throw e;});
 return labelReaderPromise;
}

function check(signal){if(signal?.aborted)throw new DOMException('Search cancelled','AbortError');}
function decode64(value){return Uint8Array.from(atob(value),x=>x.charCodeAt(0));}
async function index(){
 if(!indexPromise)indexPromise=(async()=>{
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),6000);
  try{
   const res=await fetch('/visual-search/fast-index-v2.json',{cache:'no-cache',signal:ctl.signal});if(!res.ok)throw Error('Unable to open photo search index.');
   const data=await res.json();if(data.version!==FAST_VERSION||!Array.isArray(data.refs))throw Error('Photo index is not ready.');
   return data.refs.map(r=>({id:r.id,url:r.url,rgb:decodeRGB565(decode64(r.p))}));
  }finally{clearTimeout(timer);}
 })().catch(e=>{indexPromise=null;throw e;});return indexPromise;
}
async function semanticIndex(){
 if(!semanticIndexPromise)semanticIndexPromise=(async()=>{
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),6000);
  try{
   const res=await fetch('/visual-search/index.json',{cache:'no-cache',signal:ctl.signal});if(!res.ok)throw Error('No similarity index available.');
   const data=await res.json();if(data.model!==MODEL_ID||!Array.isArray(data.refs))return [];
   return data.refs.map(r=>({id:r.id,url:r.url,embedding:decodeVector(r.e,decode64),color:decodeVector(r.c,decode64),hash:r.h}));
  }finally{clearTimeout(timer);}
 })().catch(()=>{semanticIndexPromise=null;return [];});return semanticIndexPromise;
}
function decodeImage(src,{remote=false,signal,timeout=6000}={}){
 return new Promise((resolve,reject)=>{
  const image=new Image(),timer=setTimeout(()=>finish(Error('Photo took too long to open.')),timeout);let done=false;
  function finish(err){if(done)return;done=true;clearTimeout(timer);image.onload=null;image.onerror=null;signal?.removeEventListener('abort',cancel);if(err){image.src='';reject(err);}else resolve(image);}
  function cancel(){finish(new DOMException('Search cancelled','AbortError'));}
  if(remote)image.crossOrigin='anonymous';
  image.onload=()=>image.naturalWidth&&image.naturalHeight?finish():finish(Error('Invalid photo.'));
  image.onerror=()=>finish(Error('This photo could not be opened. Choose a JPG, PNG or WebP image.'));
  if(signal?.aborted){cancel();return;}signal?.addEventListener('abort',cancel,{once:true});image.src=src;
 });
}
function canvasPixels(image,size,contain=false){
 const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
 const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});if(!ctx)throw Error('Photo analysis is unavailable in this browser.');
 ctx.fillStyle='#e5e7eb';ctx.fillRect(0,0,size,size);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';
 let w=size,h=size;if(contain){const scale=Math.min(size/image.naturalWidth,size/image.naturalHeight);w=Math.max(1,Math.round(image.naturalWidth*scale));h=Math.max(1,Math.round(image.naturalHeight*scale));}
 ctx.drawImage(image,Math.floor((size-w)/2),Math.floor((size-h)/2),w,h);
 const rgba=ctx.getImageData(0,0,size,size).data;canvas.width=canvas.height=1;
 if(!contain)return fromRGBA(rgba);
 const rgb=new Uint8Array(size*size*3);for(let i=0,j=0;i<rgba.length;i+=4,j+=3){rgb[j]=rgba[i];rgb[j+1]=rgba[i+1];rgb[j+2]=rgba[i+2];}return rgb;
}
async function newReference(url,signal){
 if(dynamicCache.has(url))return dynamicCache.get(url);
 const image=await decodeImage(url,{remote:true,signal,timeout:4200});check(signal);const f={rgb:canvasPixels(image,N)};
 if(dynamicCache.size>=300)dynamicCache.delete(dynamicCache.keys().next().value);
 dynamicCache.set(url,f);return f;
}
function semanticFeatures(rgb,signal){
 return new Promise((resolve,reject)=>{
  if(typeof Worker==='undefined'){reject(Error('Worker unavailable'));return;}
  // The optional model runs off the UI thread, with a hard deadline. Exact
  // photo queries never request this model or its weights at all.
  try{if(!worker)worker=new Worker('/visual-search/semantic-v2.js');}catch(e){reject(e);return;}
  const w=worker,id=++workerSerial,timer=setTimeout(()=>end(Error('Similar-photo analysis timed out.'),true),12000);let done=false;
  function end(err,terminate=false,result){if(done)return;done=true;clearTimeout(timer);w.removeEventListener('message',receive);w.removeEventListener('error',fault);signal?.removeEventListener('abort',cancel);if(terminate){w.terminate();if(worker===w)worker=null;}if(err)reject(err);else resolve(result);}
  function receive(e){if(e.data?.id!==id)return;e.data.error?end(Error(e.data.error),true):end(null,false,e.data.features);}
  function fault(){end(Error('Visual model unavailable.'),true);}
  function cancel(){end(new DOMException('Search cancelled','AbortError'),true);}
  if(signal?.aborted){cancel();return;}signal?.addEventListener('abort',cancel,{once:true});
  w.addEventListener('message',receive);w.addEventListener('error',fault);try{w.postMessage({id,rgb:rgb.buffer},[rgb.buffer]);}catch(e){end(e,true);}
 });
}
function refineDecision(q,refs,products,quick){
 const active=new Map(products.map(p=>[p.id,p])),best=new Map();
 for(const r of refs){const p=active.get(r.id);if(!p||!r.embedding)continue;const v=compare(q,r),old=best.get(r.id);if(!old||v.score>old.score)best.set(r.id,{...v,id:r.id,matchedUrl:r.url,kind:editorKind(p),family:familyKey(p)});}
 const ranked=[...best.values()].sort((a,b)=>b.score-a.score),top=ranked[0];if(!top)return {...quick,refining:false};
 const groups={...quick.groups};
 for(const kind of quick.categoryOptions){
  const rows=ranked.filter(r=>r.kind===kind),first=rows[0];
  if(first&&first.semantic>=.62)groups[kind]=rows.filter(r=>r.family===first.family&&r.semantic>=.62&&r.score>=first.score-.045).slice(0,3).map(r=>({...r,veryClose:false}));
 }
 const otherKind=ranked.find(r=>r.kind!==top.kind),otherFamily=ranked.find(r=>r.family!==top.family&&r.kind===top.kind);
 // Only choose a type and family automatically when the signals clearly
 // separate it from other types AND other models. Otherwise ask which type.
 const explicit=top.semantic>=.72&&top.score-(otherKind?.score||0)>.065&&top.score-(otherFamily?.score||0)>.035;
 if(explicit)return {...quick,mode:'similar',category:top.kind,results:ranked.filter(r=>r.family===top.family&&r.kind===top.kind&&r.score>=top.score-.04).map(r=>({...r,veryClose:false})),groups,refining:false};
 return {...quick,groups,refining:false};
}
export async function searchImage(file,products,{onProgress=()=>{},onRefined=()=>{},signal}={}){
 if(!file||!Array.isArray(products)||!products.length)throw Error('No products with photos are available to compare right now.');
 if(file.size>25*1024*1024)throw Error('Choose a photo smaller than 25 MB.');
 check(signal);onProgress('Comparing catalog photos…');
 const blob=URL.createObjectURL(file);let image,query,ml;
 try{image=await decodeImage(blob,{signal,timeout:8000});check(signal);query=canvasPixels(image,N);ml=canvasPixels(image,SIDE,true);}finally{URL.revokeObjectURL(blob);}
 const all=await index();check(signal);
 const active=new Map(products.map(p=>[p.id,new Set(Array.isArray(p.image_urls)?p.image_urls:[])]));
 const refs=all.filter(r=>active.get(r.id)?.has(r.url));
 let quick=quickDecision(quickRank(query,refs,products),products);
 // Avoid downloading new reference images or starting a neural model when an
 // exact match already exists in the current active store.
 if(quick.mode==='exact')return {...quick,comparedProducts:new Set(refs.map(r=>r.id)).size,totalProducts:products.length,partial:false,refining:false};
 const known=new Set(refs.map(r=>r.id+':'+r.url)),pending=[];
 for(const p of products)for(const url of referencesForProduct(p))if(!known.has(p.id+':'+url))pending.push({id:p.id,url});
 let failures=0;
 // Compare newly published references within one bounded, parallel pass.
 const deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(),5200);
 const abort=()=>deadline.abort();signal?.addEventListener('abort',abort,{once:true});
 try{
  for(let i=0;i<pending.length&&!deadline.signal.aborted;i+=4){
   check(signal);onProgress('Checking new catalog photos…');
   const batch=await Promise.all(pending.slice(i,i+4).map(async r=>{try{return {...r,...await newReference(r.url,deadline.signal)};}catch{return null;}}));
   for(const r of batch)if(r)refs.push(r);else failures++;
  }
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 check(signal);quick=quickDecision(quickRank(query,refs,products),products);
 const data={...quick,comparedProducts:new Set(refs.map(r=>r.id)).size,totalProducts:products.length,partial:failures>0||new Set(refs.map(r=>r.id)).size<products.length,refining:false};
 if(quick.mode==='exact'||quick.mode==='near')return data;
 if(refs.length){
  onProgress('Recognizing the product model…');
  const ranked=quickRank(query,refs,products);
  let semanticResult=null;const semanticCtl=new AbortController();const stopSemantic=()=>semanticCtl.abort();signal?.addEventListener('abort',stopSemantic,{once:true});
  const semantic=Promise.all([semanticFeatures(ml,semanticCtl.signal),semanticIndex()]).then(([f,sem])=>{check(signal);const activeSem=sem.filter(r=>active.get(r.id)?.has(r.url));semanticResult=refineDecision(f,activeSem,products,data);return semanticResult;}).catch(()=>null);
  // Printed product labels can identify another color of the same model.
  // This optional stage is loaded only after a fast match is inconclusive.
  const label=await (window.UltraReadProductLabel?window.UltraReadProductLabel(image,signal):loadLabelReader().then(read=>read(image,signal))).catch(()=>null);
  check(signal);const identified=labelMatch(label,products,ranked);
  if(identified){stopSemantic();signal?.removeEventListener('abort',stopSemantic);return {...data,...identified};}
  const refined=semanticResult||await semantic;signal?.removeEventListener('abort',stopSemantic);check(signal);
  if(refined&&refined.mode!=='uncertain')return refined;
 }
 return data;
}
