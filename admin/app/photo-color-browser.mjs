import {pixelSuggestion,labelSuggestion} from './photo-color-suggestions.mjs';
const imageFromFile=async file=>{
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  await new Promise((ok,no)=>{image.onload=ok;image.onerror=()=>no(Error('Cannot read photo'));image.src=url;});
  return image;
 }finally{URL.revokeObjectURL(url);}
};
export async function suggestPixels(file,inventory){
 const image=await imageFromFile(file);
 const width=Math.max(8,Math.round(112*image.naturalWidth/Math.max(image.naturalWidth,image.naturalHeight))),height=Math.max(8,Math.round(112*image.naturalHeight/Math.max(image.naturalWidth,image.naturalHeight)));
 const c=document.createElement('canvas');c.width=width;c.height=height;
 const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
 ctx.drawImage(image,0,0,width,height);
 return pixelSuggestion(ctx.getImageData(0,0,width,height).data,width,height,inventory);
}
let worker=null,initializing=null;
const stop=()=>{const old=worker,p=initializing;worker=null;initializing=null;if(old)void old.terminate().catch(()=>{});else if(p)void p.then(w=>w.terminate()).catch(()=>{});};
async function getWorker(){
 if(!worker&&!initializing){
  const {createWorker}=await import('tesseract.js');
  const base=window.location.origin+'/admin-photo-ocr/';
  if(!worker&&!initializing){const p=createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base,workerBlobURL:false,cacheMethod:'write',gzip:true});initializing=p;p.then(w=>{if(initializing===p)worker=w;}).catch(()=>{if(initializing===p)initializing=null;});}
 }
 return worker||initializing;
}
export async function suggestPrintedColor(file,inventory,signal){
 if(signal?.aborted)return null;
 const image=await imageFromFile(file),w=image.naturalWidth,h=image.naturalHeight;
 if(w<180||h<120)return null;
 const c=document.createElement('canvas');
 const target=1000,top=Math.max(100,Math.min(450,Math.round(target*h/w*.20/.72))),bottom=Math.max(120,Math.min(450,Math.round(target*h/w*.25/.90)));
 c.width=target;c.height=top+bottom+20;const ctx=c.getContext('2d');
 if(!ctx)return null;
 ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
 ctx.drawImage(image,0,0,Math.round(w*.72),Math.round(h*.20),0,0,target,top);
 ctx.drawImage(image,0,Math.round(h*.75),Math.round(w*.90),Math.round(h*.25),0,top+20,target,bottom);
 const src=c.toDataURL('image/png');c.width=c.height=1;
 return await new Promise(resolve=>{
  let done=false;
  const end=(value,kill=false)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);if(kill)stop();resolve(value);};
  const cancel=()=>end(null,true);
  const timer=setTimeout(cancel,13000);
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted){cancel();return;}
  getWorker().then(async w=>{
   if(done)return;
   await w.setParameters({tessedit_pageseg_mode:11});
   const out=await w.recognize(src);
   if(!done)end(out.data.confidence>=45?labelSuggestion(out.data.text,inventory):null);
  }).catch(()=>end(null,true));
 });
}
