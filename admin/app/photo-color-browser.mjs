import {pixelSuggestion,capPixelSuggestion,bootPixelSuggestion,labelSuggestion} from './photo-color-suggestions.mjs';
const imageFromFile=async file=>{
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  await new Promise((ok,no)=>{image.onload=ok;image.onerror=()=>no(Error('Cannot read photo'));image.src=url;});
  return image;
 }finally{URL.revokeObjectURL(url);}
};
export async function suggestPixels(file,inventory,kind){
 const image=await imageFromFile(file);
 const width=Math.max(8,Math.round(112*image.naturalWidth/Math.max(image.naturalWidth,image.naturalHeight))),height=Math.max(8,Math.round(112*image.naturalHeight/Math.max(image.naturalWidth,image.naturalHeight)));
 const c=document.createElement('canvas');c.width=width;c.height=height;
 const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
 ctx.drawImage(image,0,0,width,height);
 const pixels=ctx.getImageData(0,0,width,height).data;
 return kind==='caps'?capPixelSuggestion(pixels,width,height,inventory):kind==='boots'?bootPixelSuggestion(pixels,width,height,inventory):pixelSuggestion(pixels,width,height,inventory);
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
export async function suggestPrintedColor(file,inventory,signal,kind){
 if(signal?.aborted)return null;
 const image=await imageFromFile(file),w=image.naturalWidth,h=image.naturalHeight;
 if(w<180||h<120)return null;
 const c=document.createElement('canvas');
 // Crop printed metadata instead of the whole marble stage and icons.
 // On caps, isolate the model line and the left color label (often two lines).
 const target=1000;
 // Tight metadata crops enlarge the actual color line, excluding the blue
 // stage lights, marble texture and technical icons. The broad fallback
 // covers layouts that place their label further inside the image.
 const regions=kind==='caps'?[[.02,.10,.50,.19],[.025,.89,.24,.975], [0,0,.55,.24]]:
  kind==='boots'?[[.02,.015,.40,.18],[.025,.90,.39,.99]]:
  [[.02,.015,.40,.18],[.025,.90,.39,.99],[0,0,.72,.22],[0,.76,.62,1]];
 const rects=regions.map(([x0,y0,x1,y1])=>{const sw=Math.round(w*(x1-x0)),sh=Math.round(h*(y1-y0));return {x:Math.round(w*x0),y:Math.round(h*y0),sw,sh,dh:Math.max(80,Math.min(450,Math.round(target*sh/sw)))}});
 c.width=target;c.height=rects.reduce((sum,r)=>sum+r.dh,20);const ctx=c.getContext('2d');
 if(!ctx)return null;
 ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
 let dy=0;for(const r of rects){ctx.drawImage(image,r.x,r.y,r.sw,r.sh,0,dy,target,r.dh);dy+=r.dh+20;}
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
   if(!done)end(labelSuggestion(out.data.text,inventory));
  }).catch(()=>end(null,true));
 });
}
