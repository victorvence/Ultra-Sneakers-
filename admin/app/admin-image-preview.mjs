// Gallery originals are immutable and remain the stored product URLs. A preview
// marker is written only after the small WebP companion has uploaded.
export function productPreviewUrl(value,publicGallery=false){
 if(typeof value!=='string')return value;
 const parts=value.match(/^(https:\/\/([a-z0-9]+\.supabase\.co)\/storage\/v1\/object\/public\/product-images\/)([^?#]+)([?#].*)?$/i);
 if(!parts)return value;
 if(/\.previewable\.(?:png|jpe?g|webp)$/i.test(parts[3]))return parts[1]+parts[3].replace(/\.previewable\.(?:png|jpe?g|webp)$/i,'.preview.webp')+(parts[4]||'');
 // Only use the store's static previews when the original is confirmed to
 // belong to the published catalog, never for unpublished or unsaved media.
 if(publicGallery&&parts[2].toLowerCase()==='aaxuuvogdxlqpjuumqgr.supabase.co'){
  const match=parts[3].match(/(?:^|\/)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(?:png|jpe?g|webp)$/i);
  if(match)return 'https://ultra-sneakers.pages.dev/catalog-previews/'+match[1]+'.webp';
 }
 return value;
}
export async function createProductPreview(file){
 let src;
 try{
  src=URL.createObjectURL(file);
  const image=await new Promise((resolve,reject)=>{
   const img=new Image();
   const timer=setTimeout(()=>reject(Error('Preview decode timed out')),5000);
   img.onload=()=>{clearTimeout(timer);resolve(img);};
   img.onerror=()=>{clearTimeout(timer);reject(Error('Preview decode failed'));};
   img.src=src;
  });
  const factor=Math.min(1,480/Math.max(image.naturalWidth,image.naturalHeight));
  if(!Number.isFinite(factor)||factor<=0)return null;
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*factor));canvas.height=Math.max(1,Math.round(image.naturalHeight*factor));
  const context=canvas.getContext('2d');
  if(!context)return null;
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const preview=await new Promise(resolve=>{
   const timer=setTimeout(()=>resolve(null),5000);
   canvas.toBlob(blob=>{clearTimeout(timer);resolve(blob);},'image/webp',0.78);
  });
  canvas.width=1;canvas.height=1;
  return preview?.type==='image/webp'&&preview.size>0?preview:null;
 }catch{return null;}finally{if(src)URL.revokeObjectURL(src);}
}
export async function uploadProductImage(file,basePath,extension,put,generatePreview=createProductPreview){
 let path=basePath+'.'+extension;
 try{
  const preview=await generatePreview(file);
  if(preview){
   await put(basePath+'.preview.webp',preview,'image/webp');
   path=basePath+'.previewable.'+extension;
  }
 }catch{} // Do not prevent original uploads when preview generation/transfer fails.
 await put(path,file,file.type);
 return path;
}
