// Local, per-administrator recovery only. Never publishes or changes stock.
const prefix='ultra:catalog-editor:v1:';
const key=(account,suffix)=>prefix+encodeURIComponent(account)+':'+suffix;
export function editorDraftKey(product,kind){return product?.id?'product:'+product.id:'new:'+kind;}
function parse(storage,k){try{const raw=storage.getItem(k);return raw?JSON.parse(raw):null;}catch{return null;}}
export function readEditorDraft(storage,account,id){
 if(!storage||!account||!id)return null;
 const d=parse(storage,key(account,'draft:'+id));
 return d?.version===1&&d.edit&&typeof d.edit==='object'&&Array.isArray(d.edit.image_urls)&&Array.isArray(d.edit.video_urls)&&Array.isArray(d.sizes)&&Array.isArray(d.colors)&&d.variant&&typeof d.variant==='object'?d:null;
}
export function activeEditorDraft(storage,account,section){
 if(!storage||!account)return null;
 const p=parse(storage,key(account,'active'));
 if(!p?.id||(p.section!==section&&section!=='all'))return null;
 const draft=readEditorDraft(storage,account,p.id);
 return draft?{id:p.id,draft}:null;
}
export function writeEditorDraft(storage,account,id,section,draft){
 if(!storage||!account||!id||!draft?.edit)return false;
 try{
  storage.setItem(key(account,'draft:'+id),JSON.stringify({...draft,version:1}));
  storage.setItem(key(account,'active'),JSON.stringify({id,section}));
  return true;
 }catch{return false;}
}
export function closeEditorDraft(storage,account,id,discard=false){
 if(!storage||!account||!id)return;
 try{
  if(discard)storage.removeItem(key(account,'draft:'+id));
  if(parse(storage,key(account,'active'))?.id===id)storage.removeItem(key(account,'active'));
 }catch{}
}
