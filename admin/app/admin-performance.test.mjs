import test from 'node:test';
import a from 'node:assert/strict';
import {initialInventoryView,variantWindow,createRefreshGate} from './admin-performance.mjs';
import {productPreviewUrl,uploadProductImage} from './admin-image-preview.mjs';

test('all 1,305 inventory variants remain reachable in pages of no more than 36',()=>{
 const view=initialInventoryView(),rows=Array.from({length:1305},(_,i)=>({id:i,gender:i%2?'men':'women',color:i%3?'Black':'Pink',size_label:String(i%29)}));
 a.equal(view.open,false);
 const {pages}=variantWindow(rows,view);let seen=[];
 for(let page=0;page<pages;page++){const result=variantWindow(rows,{...view,page});a.ok(result.rows.length<=36);seen.push(...result.rows.map(row=>row.id));}
 a.equal(seen.length,1305);a.equal(new Set(seen).size,1305);
 a.equal(variantWindow(rows,{...view,page:10000}).page,pages-1);
 const filtered=variantWindow(rows,{...view,gender:'women',color:'Pink',size:'2'});
 a.ok(filtered.total>0);a.ok(filtered.rows.every(row=>row.gender==='women'&&row.color==='Pink'&&row.size_label.includes('2')));
 a.equal(variantWindow(rows,{...view,color:'No match'}).total,0);
});

test('refresh gate coalesces ordinary events but queues forced account/read refreshes',()=>{
 let time=0,visible=true;const gate=createRefreshGate({now:()=>time,visible:()=>visible});
 a.equal(gate.begin(true),true);a.equal(gate.begin(),false);a.equal(gate.begin(true),false);
 a.equal(gate.finish(),true);a.equal(gate.begin(true),true);a.equal(gate.finish(),false);
 a.equal(gate.begin(),false);time=1500;visible=false;a.equal(gate.begin(),false);
 visible=true;a.equal(gate.begin(),true);a.equal(gate.begin(true),false);gate.cancelQueued();a.equal(gate.finish(),false);
});

test('legacy preview host only used for explicitly published product URLs',()=>{
 const source='https://aaxuuvogdxlqpjuumqgr.supabase.co/storage/v1/object/public/product-images/account/43dd8b3b-aa85-499c-8fd8-5f6890ccae64.png';
 a.equal(productPreviewUrl(source),source);
 a.equal(productPreviewUrl(source,true),'https://ultra-sneakers.pages.dev/catalog-previews/43dd8b3b-aa85-499c-8fd8-5f6890ccae64.webp');
 const marked=source.replace('.png','.previewable.png');
 a.equal(productPreviewUrl(marked),source.replace('.png','.preview.webp'));
 const other=source.replace('aaxuuvogdxlqpjuumqgr','anotherproject');
 a.equal(productPreviewUrl(other,true),other);
 a.equal(productPreviewUrl('https://example.com/photo.png',true),'https://example.com/photo.png');
});

test('new preview succeeds before immutable original or falls back without marker',async()=>{
 const original={type:'image/png'},preview={type:'image/webp'};let writes=[];
 const success=await uploadProductImage(original,'user/id','png',async(path,body,type)=>writes.push([path,body,type]),async()=>preview);
 a.equal(success,'user/id.previewable.png');a.deepEqual(writes,[['user/id.preview.webp',preview,'image/webp'],['user/id.previewable.png',original,'image/png']]);
 writes=[];
 const fallback=await uploadProductImage(original,'user/id','png',async(path,body)=>{writes.push([path,body]);if(path.endsWith('.preview.webp'))throw Error('thumbnail unavailable');},async()=>preview);
 a.equal(fallback,'user/id.png');a.equal(writes[1][1],original);
 writes=[];a.equal(await uploadProductImage(original,'user/id','png',async(path,body)=>writes.push([path,body]),async()=>null),'user/id.png');
 a.deepEqual(writes,[['user/id.png',original]]);
 await a.rejects(uploadProductImage(original,'user/id','png',async()=>{throw Error('original upload failed');},async()=>null),/original upload failed/);
});
