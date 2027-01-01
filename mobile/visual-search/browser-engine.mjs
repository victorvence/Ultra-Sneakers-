import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import '@tensorflow/tfjs-backend-webgl';
import {loadEmbeddingModel,featuresFromRGB} from './model.mjs';
import {MODEL_ID,SIDE,referencesForProduct,decodeVector,rankProducts} from './ranking.mjs';
let modelPromise,indexPromise;
const dynamicCache=new Map();
function check(signal){if(signal?.aborted)throw new DOMException('Search cancelled','AbortError');}
async function model(){
 if(!modelPromise)modelPromise=(async()=>{
  try{if(!await tf.setBackend('webgl'))throw Error('WebGL unavailable');await tf.ready();}
  catch{await tf.setBackend('cpu');await tf.ready();}
  return loadEmbeddingModel();
 })().catch(e=>{modelPromise=null;throw e;});
 return modelPromise;
}
function decode64(value){return Uint8Array.from(atob(value),x=>x.charCodeAt(0));}
async function referenceIndex(){
 if(!indexPromise)indexPromise=fetch('/visual-search/index.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('No prebuilt index');return r.json();}).then(data=>{
  if(data.model!==MODEL_ID||!Array.isArray(data.refs))return [];
  return data.refs.map(r=>({id:r.id,url:r.url,embedding:decodeVector(r.e,decode64),color:decodeVector(r.c,decode64),hash:r.h})).filter(r=>r.embedding.length===1280&&r.color.length===64);
 }).catch(()=>{indexPromise=null;return [];});
 return indexPromise;
}
function decodeImage(src,{remote=false,signal}={}){
 return new Promise((resolve,reject)=>{
  const image=new Image(),timer=setTimeout(()=>finish(Error('Photo took too long to open.')),15000);
  let done=false;
  function finish(err){
   if(done)return;done=true;clearTimeout(timer);image.onload=null;image.onerror=null;signal?.removeEventListener('abort',cancel);
   if(err){image.src='';reject(err);}else resolve(image);
  }
  function cancel(){finish(new DOMException('Search cancelled','AbortError'));}
  if(remote)image.crossOrigin='anonymous';
  image.onload=()=>{if(!image.naturalWidth||!image.naturalHeight)finish(Error('Invalid photo.'));else finish();};
  image.onerror=()=>finish(Error('This photo format could not be opened. Use a JPG, PNG or WebP photo.'));
  if(signal?.aborted){cancel();return;}
  signal?.addEventListener('abort',cancel,{once:true});
  image.src=src;
 });
}
// Model-size working copy only; neither the customer's photo nor displayed
// product images are resized on disk or transferred to an inference service.
function pixels(image){
 const canvas=document.createElement('canvas');canvas.width=SIDE;canvas.height=SIDE;
 const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
 if(!ctx)throw Error('Photo analysis is unavailable in this browser.');
 ctx.fillStyle='#e5e7eb';ctx.fillRect(0,0,SIDE,SIDE);
 const scale=Math.min(SIDE/image.naturalWidth,SIDE/image.naturalHeight);
 const w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale));
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';
 ctx.drawImage(image,Math.floor((SIDE-w)/2),Math.floor((SIDE-h)/2),w,h);
 const rgba=ctx.getImageData(0,0,SIDE,SIDE).data,rgb=new Uint8Array(SIDE*SIDE*3);
 for(let i=0,j=0;i<rgba.length;i+=4,j+=3){rgb[j]=rgba[i];rgb[j+1]=rgba[i+1];rgb[j+2]=rgba[i+2];}
 canvas.width=canvas.height=1;
 return rgb;
}
async function extract(m,img){
 try{return await featuresFromRGB(m,pixels(img));}
 catch(e){
  if(tf.getBackend()!=='webgl')throw e;
  // Some older iPhones cannot run the WebGL kernels. Fall back locally.
  await tf.setBackend('cpu');await tf.ready();return featuresFromRGB(m,pixels(img));
 }
}
async function dynamicReference(m,url,signal){
 if(dynamicCache.has(url))return dynamicCache.get(url);
 const img=await decodeImage(url,{remote:true,signal});check(signal);
 const f=await extract(m,img);
 if(dynamicCache.size>=300)dynamicCache.delete(dynamicCache.keys().next().value);
 dynamicCache.set(url,f);return f;
}
export async function searchImage(file,products,{onProgress=()=>{},signal}={}){
 if(!file||!Array.isArray(products)||!products.length)throw Error('No products are available to compare right now.');
 if(file.size>25*1024*1024)throw Error('Choose a photo smaller than 25 MB.');
 check(signal);onProgress('Preparing visual search…');
 const [m,index]=await Promise.all([model(),referenceIndex()]);check(signal);
 onProgress('Analyzing your photo privately…');
 const blob=URL.createObjectURL(file);let query;
 try{const img=await decodeImage(blob,{signal});check(signal);query=await extract(m,img);}finally{URL.revokeObjectURL(blob);}
 check(signal);
 // Never show stale/removed products or images: confirm references against
 // the freshly loaded active catalogue. Newly added items are analyzed live.
 const active=new Map(products.map(p=>[p.id,new Set(Array.isArray(p.image_urls)?p.image_urls:[])]));
 const refs=index.filter(r=>active.get(r.id)?.has(r.url));
 const known=new Set(refs.map(r=>r.id+':'+r.url));
 const pending=[];
 for(const p of products){
  const urls=referencesForProduct(p);
  // At least a reference for every new item, and update changed images.
  for(const url of urls.filter(url=>!known.has(p.id+':'+url)))pending.push({id:p.id,url});
 }
 let failures=0;
 for(let i=0;i<pending.length;i++){
  check(signal);onProgress('Checking new catalog photos '+(i+1)+' of '+pending.length+'…');
  const r=pending[i];
  try{refs.push({...r,...await dynamicReference(m,r.url,signal)});}
  catch(e){check(signal);failures++;}
 }
 check(signal);onProgress('Finding the closest products…');
 if(!refs.length)throw Error('No product photos could be analyzed. Try again.');
 const results=rankProducts(query,refs,products);
 return {results,comparedProducts:new Set(refs.map(r=>r.id)).size,totalProducts:products.length,partial:failures>0||new Set(refs.map(r=>r.id)).size<products.length};
}
