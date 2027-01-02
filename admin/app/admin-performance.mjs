// Small, independent helpers for bounded rendering and avoiding overlapping
// background requests. They do not cache authorization or modify inventory.
export const VARIANT_PAGE_SIZE=36;
export function initialInventoryView(){return {open:false,page:0,gender:'',color:'',size:''};}
export function variantWindow(variants,view,pageSize=VARIANT_PAGE_SIZE){
 const filter=view||initialInventoryView(),size=String(filter.size||'').trim().toLowerCase();
 const filtered=variants.filter(row=>(!filter.gender||row.gender===filter.gender)&&(!filter.color||row.color===filter.color)&&(!size||String(row.size_label||'').toLowerCase().includes(size)));
 const limit=Number.isFinite(pageSize)?Math.max(1,Math.floor(pageSize)):VARIANT_PAGE_SIZE;
 const pages=Math.max(1,Math.ceil(filtered.length/limit));
 const page=Math.min(pages-1,Math.max(0,Number.isFinite(filter.page)?Math.floor(filter.page):0));
 const start=page*limit;
 return {rows:filtered.slice(start,start+limit),total:filtered.length,page,pages,start};
}
export function createRefreshGate({now=Date.now,visible=()=>true,cooldown=1000}={}){
 let running=false,queued=false,lastFinished=-Infinity;
 return {
  begin(force=false){
   if(!force&&!visible())return false;
   if(running){if(force)queued=true;return false;}
   if(!force&&now()-lastFinished<cooldown)return false;
   running=true;return true;
  },
  finish(){running=false;lastFinished=now();const follow=queued;queued=false;return follow;},
  cancelQueued(){queued=false;}
 };
}
