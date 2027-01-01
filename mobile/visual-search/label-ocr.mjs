import {createWorker,PSM} from 'tesseract.js';
let worker=null,pending=null;
// Same-origin worker, WASM and language data. Reference photos never leave the device.
export function readLabel(image,signal){
 if(signal?.aborted)return Promise.resolve(null);
 const w=image.naturalWidth,h=image.naturalHeight;
 if(w<180||h<120)return Promise.resolve(null);
 const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=Math.max(160, Math.round(1000*h/w*.20/.66));
 const ctx=canvas.getContext('2d');if(!ctx)return Promise.resolve(null);
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(image,0,0,Math.round(w*.66),Math.round(h*.20),0,0,canvas.width,canvas.height);
 const img=canvas.toDataURL('image/png');canvas.width=canvas.height=1;
 return new Promise(resolve=>{
  let done=false;const end=(value,kill=false)=>{if(done)return;done=true;clearTimeout(timeout);signal?.removeEventListener('abort',cancel);if(kill){const old=worker;worker=null;const p=pending;pending=null;if(old)void old.terminate();else if(p)void p.then(x=>x.terminate()).catch(()=>{});}resolve(value);};
  const cancel=()=>end(null,true);const timeout=setTimeout(cancel,10500);signal?.addEventListener('abort',cancel,{once:true});
  const origin=window.location.origin+'/visual-search/ocr-v3/';
  if(!pending&&!worker){const start=createWorker('eng',1,{workerPath:origin+'worker.min.js',corePath:origin+'tesseract-core-lstm.wasm.js',langPath:origin,workerBlobURL:false,cacheMethod:'write',gzip:true});pending=start;start.then(w=>{if(pending===start)worker=w;}).catch(()=>{if(pending===start)pending=null;});}
  Promise.resolve(worker||pending).then(async w=>{if(done)return;await w.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});const r=await w.recognize(img);if(!done)end(r.data.confidence>=48?r.data.text:null);}).catch(()=>end(null,true));
 });
}

window.UltraReadProductLabel=readLabel;
