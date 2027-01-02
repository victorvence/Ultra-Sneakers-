


'use client';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {initialInventoryView,variantWindow} from './admin-performance.mjs';
import {productPreviewUrl,uploadProductImage} from './admin-image-preview.mjs';
import {editorDraftKey,readEditorDraft,activeEditorDraft,writeEditorDraft,closeEditorDraft} from './catalog-editor-recovery.mjs';
import {createClient} from '@supabase/supabase-js';
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
import {editorKind,inCatalogSection,defaultsForSection,sizesForKind,validateSize,sizeError,sectionNames,catalogSections,categoriesForKind} from './catalog-sections.mjs';
import {normalizeColor,cleanPhotoMap,pendingPhotoColors,planProductActivation,preferredPhotoGuess,mergeDetectedPhotoColors} from './photo-color-suggestions.mjs';
import {inventoryRows,missingInventoryRows} from './catalog-inventory-draft.mjs';
const palette=[['White','#fff'],['Black','#080808'],['Red','#e52235'],['Blue','#2563eb'],['Baby Blue','#a6d9f7'],['Navy Blue','#172554'],['Green','#16803c'],['Olive Green','#737a39'],['Mint Green','#a5e8c5'],['Yellow','#facc15'],['Orange','#f97316'],['Pink','#f472b6'],['Baby Pink','#fbcfe8'],['Purple','#9333ea'],['Lavender','#c4b5fd'],['Brown','#79482c'],['Beige','#d9c5a0'],['Cream','#fff1d2'],['Gray','#808080'],['Light Gray','#d1d5db'],['Dark Gray','#42454b'],['Burgundy','#800020'],['Gold','#d4af37'],['Silver','#c0c0c0'],['Turquoise','#27c5c3'],['Coral','#ff7f50'],['Peach','#ffdab9'],['Tan','#bc956b'],['Neon Green','#a3ff12'],['Neon Yellow','#efff00'],['Off White','#eeeade'],['Multicolor','linear-gradient(90deg,red,yellow,green,blue,purple)']];
const combos=[['White','Black'],['White','Blue'],['White','Red'],['Black','Red'],['Black','Gold'],['White','Pink'],['Black','Blue'],['White','Green'],['Gray','White']].map(([a,b])=>[`${a} / ${b}`,`linear-gradient(90deg,${palette.find(p=>p[0]===a)[1]} 50%,${palette.find(p=>p[0]===b)[1]} 50%)`]);
const blank={name:'',brand:'',model:'',price_cents:0,shipping_included:true,shipping_cost_cents:0,active:false,image_urls:[],video_urls:[],photo_color_map:{},product_type:'footwear',category:''};
const initial={gender:'',mode:'preorder',stock:0,preorder_delivery_days:15};
const grid={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(76px,1fr))',gap:8};
const selectStyle={width:'100%',padding:14,background:'#202024',color:'white',borderRadius:10};
const cleanLabel=value=>typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
const categoryKey=value=>cleanLabel(value).toLowerCase();
const modelLabel=p=>cleanLabel(p.model)||cleanLabel(p.name);
const brandPresets=['Nike','Adidas','Jordan','New Balance','Puma','Louis Vuitton','Alo Yoga','lululemon','Converse','Vans','ASICS','Reebok','Gucci','Prada','Dior','Chanel','Hermès','Coach','Michael Kors','Versace','Burberry','Balenciaga','Fendi','Saint Laurent','Givenchy','Levi’s','Diesel','Calvin Klein','Tommy Hilfiger'];
const modelPresets={nike:['Air Force 1','Air Force 2','Dunk','Air Max','Air Jordan 1','Air Jordan 4','Air Jordan 5','Air Jordan 12','Air Jordan 13'],adidas:['Samba','Gazelle','Campus','Superstar','Ultraboost'],jordan:['Air Jordan 1','Air Jordan 4','Air Jordan 5','Air Jordan 12','Air Jordan 13'],'louis vuitton':['LV Trainer']};
function categoryOptions(values){
 const result=new Map();for(const value of values){const label=cleanLabel(value),key=categoryKey(label);if(key&&!result.has(key))result.set(key,label);}
 return [...result].map(([key,label])=>({key,label}));
}
function ClassificationField({label,value,options,onChange,placeholder,allowCustom=true}){
 const match=options.find(o=>o.key===categoryKey(value));
 const [custom,setCustom]=useState(!options.length||!!value&&!match);
 const customValue='__ultra_custom__';
 return <div><label>{label}<select style={selectStyle} aria-label={label} value={custom?customValue:match?.key||''} required={!custom} onChange={e=>{if(e.target.value===customValue){setCustom(true);onChange('');}else{setCustom(false);onChange(options.find(o=>o.key===e.target.value)?.label||'');}}}><option value="">Select {label.toLowerCase()}</option>{options.map(o=><option key={o.key} value={o.key}>{o.label}</option>)}{allowCustom&&<option value={customValue}>+ Add a new {label.toLowerCase()}</option>}</select></label>{custom&&<label>New {label.toLowerCase()}<input value={value||''} required maxLength={100} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/></label>}</div>;
}

function ProductPreview({src,publicGallery=false,...props}){
 const preview=productPreviewUrl(src,publicGallery);
 return <img key={src} src={preview} {...props} loading="lazy" decoding="async" onError={event=>{if(preview!==src&&event.currentTarget.getAttribute('src')!==src)event.currentTarget.src=src;}}/>;
}
function ProductLinkButton({product}){
 const [copied,setCopied]=useState(false),[manual,setManual]=useState(false);
 if(!product?.id||product.active!==true)return null;
 const url='https://ultra-sneakers.pages.dev/?product='+encodeURIComponent(product.id);
 async function copy(){setCopied(false);setManual(false);try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(url);setCopied(true);}catch{setManual(true);}}
 return <div style={{marginTop:8}}><button type="button" aria-label={'Copy link for '+product.name} style={{background:'#324a66',color:'#fff',border:'1px solid #9cb5d655'}} onClick={copy}>{copied?'✓ Link copied':'🔗 Copy link'}</button>{manual&&<div style={{marginTop:8}}><small>Press and hold the link to copy it.</small><input aria-label={'Product link for '+product.name} readOnly value={url} onFocus={e=>e.target.select()} style={{width:'100%',fontSize:14}}/></div>}{copied&&<small role="status" style={{display:'block',color:'#a7f3d0'}}>Paste the link in WhatsApp or any message.</small>}</div>;
}
export function CatalogEditor({section="all"}){
 const [session,S]=useState(null),[ready,R]=useState(false),[admin,A]=useState(false),[items,I]=useState([]),[edit,E]=useState(null),[msg,M]=useState(''),[busy,B]=useState(false),[variants,V]=useState([]),[variant,SV]=useState(initial),[ss,SS]=useState([]),[colors,C]=useState([]),[loaded,L]=useState(false),[custom,CU]=useState('');
 const [customSize,setCustomSize]=useState('');
 const [inventoryView,setInventoryView]=useState(initialInventoryView);
 const [verifiedAccount,setVerifiedAccount]=useState(null),[catalogLoaded,setCatalogLoaded]=useState(false),[draftSaved,setDraftSaved]=useState(null);
 const currentDraftKey=useRef(null),restoredAccount=useRef(null),draftSnapshot=useRef(null),restoreScroll=useRef(null),sessionAccount=useRef(null);
 const draftStorage=()=>{try{return window.localStorage;}catch{return null;}};
 const [photoSuggestions,setPhotoSuggestions]=useState({});
 const suggestionScope=useRef(null),ocrQueue=useRef(Promise.resolve());
 const manualPhotoColors=useRef(new Set()),detectedPhotoColors=useRef(new Map()),photoAnalysisJobs=useRef(new Map());
 function resetPhotoSuggestions(existingMap={}){suggestionScope.current?.abort();suggestionScope.current=new AbortController();ocrQueue.current=Promise.resolve();manualPhotoColors.current=new Set(Object.keys(existingMap||{}));detectedPhotoColors.current=new Map();photoAnalysisJobs.current=new Map();setPhotoSuggestions({});}
 useEffect(()=>()=>suggestionScope.current?.abort(),[]);
 const catalogColors=useMemo(()=>[...new Set(variants.map(v=>v.color).filter(c=>typeof c==='string'&&c.trim()))].sort((a,b)=>a.localeCompare(b)),[variants]);
 const pendingColors=useMemo(()=>pendingPhotoColors(cleanPhotoMap(edit?.image_urls,edit?.photo_color_map),catalogColors),[edit?.image_urls,edit?.photo_color_map,catalogColors]);
 const variantPage=useMemo(()=>inventoryView.open?variantWindow(variants,inventoryView):null,[variants,inventoryView]);
 const kind=editorKind(edit,section);
 const clothing=['clothing','pants','caps','socks'].includes(kind);
 const bag=kind==='bags'||kind==='other';
 const belt=kind==='belts';
 const pants=kind==='pants';
 const footwear=!clothing&&!bag&&!belt;
 const customSizes=!footwear;
 const sectionName=sectionNames[section];
 const sizes=sizesForKind(kind);
 const categoryList=categoriesForKind(kind);
 const showCategory=!!categoryList.length||bag;
 const [brandFilter,setBrandFilter]=useState(''),[modelFilter,setModelFilter]=useState('');
 const brandOptions=useMemo(()=>categoryOptions([...brandPresets,...items.map(p=>p.brand)]),[items]);
 const sectionItems=useMemo(()=>items.filter(p=>inCatalogSection(p,section)),[items,section]);
 const matchingBrand=useMemo(()=>sectionItems.filter(p=>!brandFilter||categoryKey(p.brand)===brandFilter),[sectionItems,brandFilter]);
 const modelFilters=useMemo(()=>categoryOptions(matchingBrand.map(modelLabel)),[matchingBrand]);
 const shownItems=useMemo(()=>matchingBrand.filter(p=>!modelFilter||categoryKey(modelLabel(p))===modelFilter),[matchingBrand,modelFilter]);
 const publicGalleryImages=useMemo(()=>{const row=items.find(p=>p.id===edit?.id&&p.active===true);return new Set(row?.image_urls||[]);},[items,edit?.id]);
 const editorModels=useMemo(()=>categoryOptions([...(kind==='sneakers'?modelPresets[categoryKey(edit?.brand)]||[]:[]),...items.filter(p=>editorKind(p)===kind&&categoryKey(p.brand)===categoryKey(edit?.brand)).map(modelLabel),edit?.model]),[kind,edit?.brand,edit?.model,items]);
 const field=(k,v)=>E(o=>({...o,[k]:v})); const vf=(k,v)=>SV(o=>({...o,[k]:v}));
 function reset(gender=''){SV({...initial,gender});SS([]);C([]);CU('');setCustomSize('');}
 async function run(fn){B(true);M('');try{await fn();}catch(e){M(e.message||String(e));}finally{B(false);}}
 async function load(){let rows=[];for(let offset=0;;offset+=500){const {data,error}=await db.from('products').select('*').is('private_offer_request_id',null).is('shareable_offer_id',null).order('name').order('id').range(offset,offset+499);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<500)break;}if(sessionAccount.current===session?.user?.id){I(rows);setCatalogLoaded(true);}}
 async function inventory(id){L(false);V([]);if(!id)return;let rows=[];for(let offset=0;;offset+=500){const {data,error}=await db.from('product_variants').select('*').eq('product_id',id).order('id').range(offset,offset+499);if(error)throw error;rows.push(...data);if(data.length<500)break;}V(rows.sort((a,b)=>a.gender.localeCompare(b.gender)||a.color.localeCompare(b.color)||a.size_label.localeCompare(b.size_label,undefined,{numeric:true})));L(true);}
 useEffect(()=>{db.auth.getSession().then(({data})=>{sessionAccount.current=data.session?.user?.id||null;S(data.session);R(true);});const {data}=db.auth.onAuthStateChange((_,s)=>{const account=s?.user?.id||null,changed=!!sessionAccount.current&&sessionAccount.current!==account;sessionAccount.current=account;S(s);if(!s||changed){A(false);setVerifiedAccount(null);setCatalogLoaded(false);restoredAccount.current=null;currentDraftKey.current=null;draftSnapshot.current=null;I([]);setBrandFilter('');setModelFilter('');E(null);V([]);L(false);reset();setInventoryView(initialInventoryView());resetPhotoSuggestions();}});return()=>data.subscription.unsubscribe();},[]);
 useEffect(()=>{let live=true;if(session)db.rpc('has_admin_access',{p_permission:'products'}).then(({data,error})=>{if(!live)return;A(!!data);setVerifiedAccount(data?session.user.id:null);if(!data)M(error?.message||'Access denied');});return()=>{live=false;};},[session]);
 // Permission is revalidated on session changes, but the full catalog is fetched
 // only on a verified account change or an explicit product write.
 useEffect(()=>{if(verifiedAccount&&verifiedAccount===session?.user?.id)load().catch(e=>M(e.message));},[verifiedAccount,session?.user?.id]);
 function snapshotFor(product=edit){return {edit:product,variant,sizes:ss,colors,custom,customSize,brandFilter,modelFilter,manualColors:[...manualPhotoColors.current],inventoryView,scroll:restoreScroll.current??window.scrollY};}
 function persistSnapshot(record=draftSnapshot.current){
  if(!record)return false;
  const ok=writeEditorDraft(draftStorage(),record.account,record.id,section,record.data);
  setDraftSaved(ok);return ok;
 }
 function restoreDraft(id,d){
  currentDraftKey.current=id;
  restoreScroll.current=Number.isFinite(d.scroll)?Math.max(0,d.scroll):null;
  resetPhotoSuggestions(d.edit.photo_color_map);
  for(const url of d.manualColors||[])manualPhotoColors.current.add(url);
  setInventoryView({...initialInventoryView(),...(d.inventoryView||{})});
  E(d.edit);SV(d.variant);SS(d.sizes);C(d.colors);CU(d.custom||'');setCustomSize(d.customSize||'');setBrandFilter(d.brandFilter||'');setModelFilter(d.modelFilter||'');
  run(()=>inventory(d.edit.id));M('Your previous edit was restored.');
 }
 useEffect(()=>{
  const account=session?.user?.id;
  if(!account||verifiedAccount!==account||!admin||restoredAccount.current===account)return;
  restoredAccount.current=account;
  const saved=activeEditorDraft(draftStorage(),account,section);
  if(saved)restoreDraft(saved.id,saved.draft);
 },[session?.user?.id,verifiedAccount,admin,section]);
 useLayoutEffect(()=>{
  const account=session?.user?.id;
  if(!edit||!admin||!account||verifiedAccount!==account||!currentDraftKey.current)return;
  const id=currentDraftKey.current;
  draftSnapshot.current={account,id,data:snapshotFor()};
  persistSnapshot();
 },[edit,variant,ss,colors,custom,customSize,brandFilter,modelFilter,inventoryView,verifiedAccount,admin,section,session?.user?.id]);
 useEffect(()=>{
  if(!edit||!catalogLoaded||(edit.id&&!loaded)||restoreScroll.current===null)return;
  const y=restoreScroll.current;
  let inner;const handle=requestAnimationFrame(()=>{inner=requestAnimationFrame(()=>{window.scrollTo({top:y,behavior:'auto'});restoreScroll.current=null;});});
  return()=>{cancelAnimationFrame(handle);if(inner)cancelAnimationFrame(inner);};
 },[edit?.id,!!edit,catalogLoaded,loaded]);
 useEffect(()=>{
  function flush(){
   const current=draftSnapshot.current;
   if(!current||!currentDraftKey.current)return;
   if(restoreScroll.current===null)current.data={...current.data,scroll:window.scrollY};
   writeEditorDraft(draftStorage(),current.account,current.id,section,current.data);
  }
  let timer;
  const scroll=()=>{clearTimeout(timer);timer=setTimeout(flush,180);};
  const visibility=()=>{if(document.visibilityState==='hidden')flush();};
  window.addEventListener('scroll',scroll,{passive:true});
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',visibility);
  return()=>{clearTimeout(timer);window.removeEventListener('scroll',scroll);window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',visibility);};
 },[section]);
 function open(p){
  const account=session?.user?.id;
  if(!admin||verifiedAccount!==account)return;
  if(edit&&draftSnapshot.current){draftSnapshot.current.data=snapshotFor();if(!persistSnapshot()&&!window.confirm('This device cannot keep your draft. Close the current editor anyway?'))return;}
  const id=editorDraftKey(p,editorKind(p,section)),prior=readEditorDraft(draftStorage(),account,id);
  if(prior){restoreDraft(id,prior);return;}
  currentDraftKey.current=id;restoreScroll.current=null;
  setInventoryView(initialInventoryView());reset();resetPhotoSuggestions(p.photo_color_map);
  E({...p,model:p.id?modelLabel(p):p.model||'',image_urls:[...(p.image_urls||[])],video_urls:[...(p.video_urls||[])],photo_color_map:{...(p.photo_color_map||{})}});
  run(()=>inventory(p.id));setTimeout(()=>document.getElementById('product-editor')?.scrollIntoView({behavior:'smooth'}),100);
 }
 function closeDraft(discard=false){
  const account=session?.user?.id,id=currentDraftKey.current;
  if(discard&&!window.confirm('Discard this device draft? Saved product and inventory will not be changed.'))return;
  if(!discard&&edit&&draftSnapshot.current){draftSnapshot.current.data=snapshotFor();if(!persistSnapshot()&&!window.confirm('Draft cannot be saved on this device. Close anyway?'))return;}
  closeEditorDraft(draftStorage(),account,id,discard);
  currentDraftKey.current=null;draftSnapshot.current=null;restoreScroll.current=null;
  E(null);setInventoryView(initialInventoryView());reset();resetPhotoSuggestions();V([]);L(false);M(discard?'Local draft discarded.':'Editor closed. Reopen the product to resume your draft.');
 }
 function acceptSavedProduct(data){
  // Migrate a newly inserted draft to the server ID immediately; a reload
  // must never turn a successful insert into a second new product.
  const account=session?.user?.id,old=currentDraftKey.current,id=editorDraftKey(data,editorKind(data,section));
  currentDraftKey.current=id;
  draftSnapshot.current={account,id,data:snapshotFor({...data,image_urls:data.image_urls||[],video_urls:data.video_urls||[],photo_color_map:data.photo_color_map||{}})};
  if(persistSnapshot()&&old!==id)closeEditorDraft(draftStorage(),account,old,true);
  E(data);
 }
 function toggle(value,set){set(old=>variant.id?[value]:old.includes(value)?old.filter(x=>x!==value):[...old,value]);}
 async function saveSizes(){
  if(!admin||busy||!edit?.id||!loaded)return;
  await run(async()=>{
   const rows=inventoryRows(edit.id,kind,variant,ss,colors,variants);
   let message;
   if(variant.id){
    if(rows.length!==1||missingInventoryRows(rows,variants,variant.id).length!==1)throw Error('Select one unique size and color.');
    const row=rows[0];
    const {error}=await db.rpc('update_variant_safe',{p_variant_id:variant.id,p_product_id:edit.id,p_expected_stock:variant.expected_stock,p_new_stock:row.stock,p_gender:row.gender,p_size_label:row.size_label,p_color:row.color,p_allow_preorder:row.allow_preorder,p_preorder_delivery_days:row.preorder_delivery_days});
    if(error){if(error.message.includes('Stock changed')){reset();await inventory(edit.id);throw Error('Stock changed. Inventory refreshed. Edit the variant again.');}throw error;}
    message='Variant updated safely.';
   }else{
    const fresh=missingInventoryRows(rows,variants);
    if(!fresh.length)throw Error('All variants already exist. Use Edit.');
    if(!window.confirm(`Save ${fresh.length} new size/color combinations? Confirm each selected size is available in every selected color.`))return;
    const {data,error}=await db.from('product_variants').upsert(fresh,{onConflict:'product_id,gender,size_label,color',ignoreDuplicates:true}).select('id');
    if(error)throw error;
    message=`${data.length} variants saved. ${rows.length-data.length} existing variants skipped.`;
   }
   reset(variant.gender);await inventory(edit.id);M(message);
  });
 }
 function editVariant(v){SV({...v,expected_stock:v.stock,mode:v.allow_preorder?(v.stock>0?'both':'preorder'):'stock'});SS([v.size_label]);C([v.color]);document.getElementById('inventory-editor')?.scrollIntoView({behavior:'smooth'});}
 function removeProduct(p){if(!admin||busy||!window.confirm('Permanently delete '+p.name+' and all its variants? Existing order records will remain, but product reviews and catalog-specific settings will be removed.'))return;run(async()=>{const {error}=await db.from('products').delete().eq('id',p.id).select('id').single();if(error)throw error;closeEditorDraft(draftStorage(),session.user.id,editorDraftKey(p,editorKind(p)),true);if(edit?.id===p.id){currentDraftKey.current=null;draftSnapshot.current=null;restoreScroll.current=null;E(null);setInventoryView(initialInventoryView());reset();resetPhotoSuggestions();V([]);L(false);}await load();M('Product and its variants deleted. Existing order records preserved.');});}
 function removeVariant(v){if(!admin||busy||!window.confirm('Delete this size and color?'))return;run(async()=>{const {error}=await db.from('product_variants').delete().eq('id',v.id).eq('product_id',edit.id).select('id').single();if(error)throw Error('Unable to delete variant: '+error.message);reset();await inventory(edit.id);M('Variant deleted.');});}
 async function save(e){
  e.preventDefault();if(!admin||busy)return;
  const withInventory=!edit.id&&(e.nativeEvent.submitter?.value==='save-with-variants'||(variant.gender&&ss.length&&colors.length));
  await run(async()=>{
   const {id,name,brand,model,price_cents,shipping_included,shipping_cost_cents,active,image_urls,video_urls,category,product_type,updated_at}=edit;
   const savedBrand=brandOptions.find(o=>o.key===categoryKey(brand))?.label||cleanLabel(brand);
   const savedModel=editorModels.find(o=>o.key===categoryKey(model))?.label||cleanLabel(model);
   if(!savedBrand||!savedModel)throw Error('Select or enter a brand and model.');
   if(showCategory&&!cleanLabel(category))throw Error('Select a product category.');
   // Photo color names can be saved before variants are created. Do not remove
   // valid existing assignments simply because inventory was not loaded.
   const analyses=image_urls.map(url=>manualPhotoColors.current.has(url)?null:photoAnalysisJobs.current.get(url)).filter(Boolean);
   if(analyses.length){M('Finishing automatic photo color analysis before saving…');await Promise.allSettled(analyses);}
   const photo_color_map=mergeDetectedPhotoColors(image_urls,edit.photo_color_map,detectedPhotoColors.current,manualPhotoColors.current);
   let queued=[];
   if(withInventory){
    queued=inventoryRows(null,kind,variant,ss,colors);
    if(!window.confirm(`Create ${queued.length} size/color combinations? Confirm the selected availability and actual units per size and color.`))return;
   }

   const activation=planProductActivation(active,!!items.find(row=>row.id===id)?.active,!!id,loaded,variants);
   const p={name,photo_color_map,brand:savedBrand,model:savedModel,price_cents,shipping_included,shipping_cost_cents:shipping_included?0:shipping_cost_cents,active:activation.active,image_urls,video_urls,category:cleanLabel(category)||null,product_type:product_type||'footwear',updated_at:new Date().toISOString()};
   let request=id?db.from('products').update(p).eq('id',id):db.from('products').insert(p);
   if(id&&updated_at)request=request.eq('updated_at',updated_at);
   let {data,error}=await request.select('*').maybeSingle();
   if(error)throw error;
   if(!data)throw Error('Product changed in another session. Reopen it before saving to protect its photos and inventory.');
   acceptSavedProduct(data);
   if(queued.length){
    // Persist the new product as a draft first, so a failed inventory write
    // never exposes incomplete products or leaves the operator without its ID.
    const rows=queued.map(row=>({...row,product_id:data.id}));
    const result=await db.from('product_variants').upsert(rows,{onConflict:'product_id,gender,size_label,color',ignoreDuplicates:true}).select('id');
    if(result.error||result.data?.length!==rows.length){
     await load();await inventory(data.id);
     throw Error('Product saved as a draft. Inventory was not fully saved: '+(result.error?.message||'some combinations already exist')+'. Review inventory and save the remaining choices.');
    }
    reset(variant.gender);
    if(active&&planProductActivation(true,false,true,true,rows).active){
     const {data:published,error:publishError}=await db.from('products').update({active:true,updated_at:new Date().toISOString()}).eq('id',data.id).eq('updated_at',data.updated_at).select('*').maybeSingle();
     if(publishError||!published){await load();await inventory(data.id);throw Error('Product and variants saved as a draft. Reopen the product to publish it.');}
     data=published;acceptSavedProduct(data);
    }
    await load();await inventory(data.id);
    const pending=pendingPhotoColors(photo_color_map,[...new Set(rows.map(r=>r.color))]);
    M((data.active?'Product published.':'Draft saved.')+` ${rows.length} size/color combinations saved.`+(pending.length?' Some photo colors still need matching inventory.':''));
    return;
   }
   // Preserve the operator's unsaved selections when creating a draft or
   // saving product information; inventory can be saved independently.
   await load();await inventory(data.id);
   const pending=pendingPhotoColors(photo_color_map,catalogColors);
   M(activation.waiting?'Draft saved with photo colors. Add available size/color variants, then enable Publish Product and save again.':pending.length?'Product saved. Add matching size/color variants to make pending photo colors available for purchase.':'Product saved.');
  });
 }
 function setPhotoColor(url,value){
  // Selecting, typing or clearing explicitly locks this photo against later OCR results.
  manualPhotoColors.current.add(url);
  E(o=>{if(!o?.image_urls.includes(url))return o;const map={...o.photo_color_map};if(value)map[url]=value;else delete map[url];return {...o,photo_color_map:map};});
 }
 function addPhotoColorsToInventory(values){
  if(!edit||(edit.id&&!loaded))return;
  if(variant.id){M('Finish or cancel the current variant edit before adding new colors.');return;}
  C(old=>[...new Set([...old,...values.map(normalizeColor).filter(Boolean)])]);
  document.getElementById('inventory-editor')?.scrollIntoView({behavior:'smooth'});
 }
 function analyzePhoto(file,url){
  if(!suggestionScope.current||suggestionScope.current.signal.aborted)suggestionScope.current=new AbortController();
  const signal=suggestionScope.current.signal,inventoryColors=[...catalogColors],jobs=photoAnalysisJobs.current;
  setPhotoSuggestions(old=>({...old,[url]:{reading:true}}));
  const update=value=>{if(!signal.aborted)setPhotoSuggestions(old=>({...old,[url]:{...old[url],...value}}));};
  function applyGuess(guess){
   if(signal.aborted||manualPhotoColors.current.has(url))return;
   const prior=detectedPhotoColors.current.get(url),next=preferredPhotoGuess(prior,guess);
   if(!next||next===prior)return;
   detectedPhotoColors.current.set(url,next);
   update({guess:next});
   // Write directly to the real draft field, not a suggestion requiring a tap.
   E(old=>{if(signal.aborted||!old?.image_urls.includes(url)||manualPhotoColors.current.has(url))return old;return {...old,photo_color_map:{...old.photo_color_map,[url]:next.name}};});
  }
  const source=Promise.resolve(file);
  // Fast pixel estimate appears immediately; printed-label OCR refines it if
  // it can read a color name. Both run on-device and neither creates inventory.
  const pixels=source.then(async f=>{const mod=await import('./photo-color-browser.mjs');return mod.suggestPixels(f,inventoryColors,kind);})
   .then(guess=>{if(guess)applyGuess(guess);}).catch(()=>{});
  const printed=ocrQueue.current.catch(()=>{}).then(async()=>{
   if(signal.aborted||manualPhotoColors.current.has(url))return;
   try{const f=await source,mod=await import('./photo-color-browser.mjs');const guess=await mod.suggestPrintedColor(f,inventoryColors,signal,kind);if(guess)applyGuess(guess);}catch{}
  });
  ocrQueue.current=printed;
  const job=Promise.allSettled([pixels,printed]).then(()=>{update({reading:false});if(jobs.get(url)===job)jobs.delete(url);});
  jobs.set(url,job);
 }
 function analyzeSavedPhoto(url){
  if(photoSuggestions[url]?.reading)return;
  analyzePhoto(fetch(url,{credentials:'omit'}).then(r=>{if(!r.ok)throw Error('Photo unavailable');return r.blob();}),url);
 }
 async function uploadImageFile(file,extension){
  const base=session.user.id+'/'+crypto.randomUUID();
  const bucket=db.storage.from('product-images');
  const path=await uploadProductImage(file,base,extension,async(path,body,contentType)=>{const {error}=await bucket.upload(path,body,{contentType,upsert:false,cacheControl:'31536000'});if(error)throw error;});
  return bucket.getPublicUrl(path).data.publicUrl;
 }
 function upload(e,kind='image'){const files=Array.from(e.target.files||[]);e.target.value='';if(!admin||busy)return;run(async()=>{for(const f of files){const ext=(kind==='video'?{'video/mp4':'mp4','video/webm':'webm'}:{'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[f.type];if(!ext||f.size>(kind==='video'?52428800:10485760))throw Error(kind==='video'?'Use MP4 or WebM, max 50 MB.':'Use JPG, PNG or WEBP, max 10 MB.');if(kind==='video'){const src=URL.createObjectURL(f);try{const duration=await new Promise((resolve,reject)=>{const v=document.createElement('video');v.preload='metadata';const timer=setTimeout(()=>reject(new Error('Unable to verify video duration.')),10000);v.onloadedmetadata=()=>{clearTimeout(timer);resolve(v.duration);};v.onerror=()=>{clearTimeout(timer);reject(new Error('Unable to read video.'));};v.src=src;});if(!Number.isFinite(duration)||duration>60)throw Error('Videos must be 60 seconds or less.');}finally{URL.revokeObjectURL(src);}}let publicUrl;if(kind==='image'){publicUrl=await uploadImageFile(f,ext);}else{const path=`${session.user.id}/${crypto.randomUUID()}.${ext}`;const bucket=db.storage.from('product-videos');const {error}=await bucket.upload(path,f,{contentType:f.type,upsert:false});if(error)throw error;publicUrl=bucket.getPublicUrl(path).data.publicUrl;}const key=kind==='video'?'video_urls':'image_urls';E(o=>({...o,[key]:[...(o[key]||[]),publicUrl]}));if(kind==='image')analyzePhoto(f,publicUrl);}M(kind==='image'?'Photos uploaded. Colors are being filled automatically; you can edit any value before saving.':'Media uploaded. Save Product to confirm.');});}
 async function uploadVariantPhoto(v,e){const files=Array.from(e.target.files||[]);e.target.value='';if(!files.length||!admin||busy)return;await run(async()=>{let urls=[...(v.image_urls||[])];for(const f of files){const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[f.type];if(!ext||f.size>10485760)throw Error('Use JPG, PNG or WEBP, max 10 MB.');urls.push(await uploadImageFile(f,ext));}const {error}=await db.from('product_variants').update({image_urls:urls}).eq('id',v.id).eq('product_id',edit.id).select('id').single();if(error)throw error;await inventory(edit.id);M('Variant photos saved.');});}
 async function removeVariantPhoto(v,index){await run(async()=>{const {error}=await db.from('product_variants').update({image_urls:(v.image_urls||[]).filter((_,i)=>i!==index)}).eq('id',v.id).eq('product_id',edit.id).select('id').single();if(error)throw error;await inventory(edit.id);M('Variant photo removed.');});}
 const btn=(selected)=>({background:selected?'#d90429':'#252529',color:'white',border:selected?'2px solid #ff526d':'1px solid #555',borderRadius:9,padding:8,minHeight:48,width:'100%'});
 function colorGrid(entries){return <div style={grid}>{entries.map(([name,bg])=><button key={name} type="button" aria-pressed={colors.includes(name)} style={btn(colors.includes(name))} onClick={()=>toggle(name,C)}><span style={{display:'block',fontSize:12}}>{name}</span><span style={{display:'block',height:36,background:bg,border:'1px solid #888',borderRadius:6,marginTop:6,color:'white',textShadow:'0 1px 4px black'}}>{colors.includes(name)?'✓':''}</span></button>)}</div>;}
 return <main><h1 style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>{!session&&<img src="/ultra-mark.png?v=crystal" alt="" width="52" height="52" style={{borderRadius:13,objectFit:'contain'}}/>}<span>ULTRA <span style={{color:'#d90429'}}>SNEAKERS</span></span></h1><h2>Management Dashboard</h2><p>{sectionName.toUpperCase()} — CATALOG & INVENTORY</p>{msg&&<p role="status">{msg}</p>}{!ready?<p>Loading...</p>:!session?<form className="card login" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);run(async()=>{const {error}=await db.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});if(error)throw error;});}}><h2>Administrator Login</h2><label>Email<input name="email" type="email" required/></label><label>Password<input name="password" type="password" required/></label><button disabled={busy}>Sign in</button></form>:<><button disabled={busy} onClick={()=>db.auth.signOut()}>Sign out</button>{admin&&<><section className="card"><h2>{sectionName} ({shownItems.length} of {sectionItems.length})</h2><button disabled={busy} onClick={()=>open({...blank,...defaultsForSection(section),brand:brandOptions.find(b=>b.key===brandFilter)?.label||'',model:modelFilters.find(m=>m.key===modelFilter)?.label||''})}>{section==='all'?'+ Add Product':'+ Add '+sectionName}</button>{section==='all'&&<div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>{catalogSections.map(type=><button key={type} type="button" disabled={busy} onClick={()=>open({...blank,...defaultsForSection(type)})}>+ Add {sectionNames[type]}</button>)}</div>}<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12,marginTop:16}}><label>Filter by brand<select style={selectStyle} value={brandFilter} onChange={e=>{setBrandFilter(e.target.value);setModelFilter('');}}><option value="">All brands</option>{brandOptions.map(b=><option key={b.key} value={b.key}>{b.label} ({sectionItems.filter(p=>categoryKey(p.brand)===b.key).length})</option>)}</select></label><label>Filter by model<select style={selectStyle} value={modelFilter} onChange={e=>setModelFilter(e.target.value)}><option value="">All models</option>{modelFilters.map(m=><option value={m.key} key={m.key}>{m.label}</option>)}</select></label></div>{(brandFilter||modelFilter)&&<button type="button" onClick={()=>{setBrandFilter('');setModelFilter('');}}>Clear filters</button>}</section>{!catalogLoaded?<section className="card"><p role="status">Loading products…</p></section>:!shownItems.length&&<section className="card"><p>No products match these filters. Add a product or choose another brand.</p></section>}<div className="grid">{shownItems.map(p=><div className="card" key={p.id}>{p.image_urls?.[0]&&<ProductPreview src={p.image_urls[0]} publicGallery={p.active===true} alt={p.name} style={{width:'100%',height:220,objectFit:'contain',borderRadius:14,background:'#202024'}}/>}<h2>{p.name}</h2><p>{[p.brand,p.model].filter(Boolean).join(' · ')||'Unclassified'}</p><p>{[sectionNames[editorKind(p)],p.category&&p.category!==sectionNames[editorKind(p)]?p.category:null].filter(Boolean).join(' · ')}</p><h2>${(p.price_cents/100).toFixed(2)}</h2><p>{p.shipping_included?'Free shipping':'Extra shipping'}</p><p>{p.active?'Published':'Draft'}</p><p>{p.image_urls?.length||0} photos</p><button disabled={busy} onClick={()=>open(p)}>Edit Product</button><ProductLinkButton product={p}/>{<button type="button" disabled={busy} style={{background:'#b91c1c',color:'white',marginTop:8}} onClick={()=>removeProduct(p)}>Delete Product</button>}</div>)}</div>{edit&&<form id="product-editor" className="card" onSubmit={save}><h2>{edit.id?'Edit Product':'New Product'} — {sectionNames[kind]}</h2>{edit.id&&<ProductLinkButton product={items.find(p=>p.id===edit.id)}/>}<p role="status" style={{fontSize:13,color:draftSaved===false?'#fbbf24':'#a7f3d0'}}>{draftSaved===false?'Device storage unavailable — save before leaving this screen.':'Changes are automatically kept as a local draft on this device. Nothing is published until you save.'}</p><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><label>Product Name<input required value={edit.name} onChange={e=>field('name',e.target.value)}/></label><section style={{border:'1px solid #555',padding:14,borderRadius:12,marginBottom:14}}><h3>Store categories</h3><p>Published products appear under this brand and model in the customer app.</p><ClassificationField key={'brand:'+String(edit.id||'new')} label="Brand" value={edit.brand} options={brandOptions} placeholder="e.g. Adidas" onChange={v=>E(o=>({...o,brand:v,model:categoryKey(o.brand)===categoryKey(v)?o.model:''}))}/><ClassificationField key={'model:'+String(edit.id||'new')+':'+categoryKey(edit.brand)} label="Model" value={edit.model} options={editorModels} placeholder={pants?"e.g. 501 Original":bag?"e.g. Speedy 25":kind==='caps'?"e.g. Monogram Baseball Cap":"e.g. Air Force 1"} onChange={v=>field('model',v)}/></section>{showCategory&&<ClassificationField key={'category:'+String(edit.id||'new')+':'+kind} label={sectionNames[kind]+' category'} value={edit.category} options={categoryOptions([...categoryList,edit.category])} allowCustom={['clothing','other'].includes(kind)} placeholder="e.g. Accessories" onChange={v=>field('category',v)}/>}<label>Price (USD)<input required type="number" min="0" step="0.01" value={edit.price_cents/100} onChange={e=>field('price_cents',Math.round(Number(e.target.value)*100))}/></label><label><input type="checkbox" checked={edit.shipping_included} onChange={e=>field('shipping_included',e.target.checked)}/>Shipping included</label>{!edit.shipping_included&&<label>Shipping Cost (USD)<input required type="number" min="0" step="0.01" value={edit.shipping_cost_cents/100} onChange={e=>field('shipping_cost_cents',Math.round(Number(e.target.value)*100))}/></label>}
 <hr/><section id="inventory-editor"><h2>Sizes, Colors & Inventory</h2>{!edit.id&&<p>Choose size category, colors, sizes and actual availability now. Save Product &amp; Variants creates the product and its selected inventory together. You can also save a draft without inventory.</p>}{edit.id&&!loaded?<button type="button" onClick={()=>run(()=>inventory(edit.id))}>Reload Inventory</button>:<><label>Size Category<select aria-label="Size Category" style={selectStyle} value={variant.gender} onChange={e=>{vf('gender',e.target.value);if(!variant.id)SS([]);}}><option value="">Select gender</option><option value="men">Men</option><option value="women">Women</option><option value="unisex">Unisex</option></select></label><h3>Select Product Colors ({colors.length})</h3>{pendingColors.length>0&&!variant.id&&<p><button type="button" onClick={()=>addPhotoColorsToInventory(pendingColors)}>Select {pendingColors.length} pending photo colors</button><br/><small>Choose sizes, availability and actual stock before saving variants.</small></p>}{!variant.id&&<><button type="button" onClick={()=>C([...palette,...combos].map(p=>p[0]))}>Select All Colors</button> <button type="button" onClick={()=>C([])}>Clear Colors</button></>}{colorGrid(palette)}<h3>Color Combinations</h3>{colorGrid(combos)}<label>Other color / combination (optional)<input value={custom} onChange={e=>CU(e.target.value)}/></label><button type="button" onClick={()=>{const c=custom.trim();if(c){C(old=>variant.id?[c]:old.some(x=>x.toLowerCase()===c.toLowerCase())?old:[...old,c]);CU('');}}}>+ Add Custom Color</button><p>Selected: {colors.join(', ')||'None'}</p>{colors.filter(c=>![...palette,...combos].some(p=>p[0]===c)).map(c=><button key={c} type="button" onClick={()=>C(old=>old.filter(x=>x!==c))}>{c} ×</button>)}<label>Product Availability<select style={selectStyle} value={variant.mode} onChange={e=>vf('mode',e.target.value)}><option value="stock">In Stock</option><option value="preorder">Pre-order</option><option value="both">Both - Stock & Pre-order</option></select></label><h3>Select {pants?'Pants (letter / waist)':bag?'Bag':belt?'Belt (in / cm)':kind==='caps'?'Cap':kind==='socks'?'Sock':clothing?'Clothing':'US Shoe'} Sizes — {ss.length} selected</h3>{pants&&<p>Use letter sizes for joggers or waist sizes (W32) for jeans. Enter waist and inseam together if needed (W32/L30).</p>}{bag&&<p>Choose One Size when the bag has no size options.</p>}{belt&&<p>Choose inches or centimeters; keep the unit in each size label.</p>}{!variant.id&&<><button type="button" onClick={()=>SS([...sizes])}>Select All Sizes</button> <button type="button" onClick={()=>SS([])}>Clear Sizes</button></>}<div style={grid}>{[...new Set([...sizes,...ss])].map(s=><button key={s} type="button" aria-pressed={ss.includes(s)} style={btn(ss.includes(s))} onClick={()=>toggle(s,SS)}>{s}</button>)}</div>{customSizes&&<><label>Custom size<input placeholder={pants?'e.g. W32/L30':bag?'e.g. 25 x 18 cm':belt?'e.g. 85 cm':kind==='caps'?'e.g. 7 1/4':kind==='socks'?'e.g. US 8-10':'e.g. XXL'} value={customSize} maxLength={32} onChange={e=>setCustomSize(e.target.value)}/></label><button type="button" onClick={()=>{const raw=customSize.trim();const value=['clothing','pants'].includes(kind)?raw.toUpperCase():raw;if(value){if(!validateSize(kind,value)){M(sizeError(kind));return;}toggle(value,SS);setCustomSize('');}}}>+ Add Custom Size</button></>}{variant.mode!=='preorder'&&<label style={{display:"block"}}><span style={{display:"block",fontWeight:700}}>Stock Quantity (units per size and color)</span><input aria-label="Stock Quantity" type="number" min="0" step="1" value={variant.stock} onChange={e=>vf('stock',e.target.value)}/></label>}{<label style={{display:"block"}}><span style={{display:"block",fontWeight:700}}>Estimated Delivery (Days)</span><input aria-label="Estimated Delivery Days" type="number" min="1" step="1" value={variant.preorder_delivery_days} onChange={e=>vf('preorder_delivery_days',e.target.value)}/></label>}<p>{colors.length} colors × {ss.length} sizes = {colors.length*ss.length} combinations. Select only sizes available in every chosen color.</p>{edit.id?<button type="button" disabled={!ss.length||!colors.length||!variant.gender||busy} onClick={saveSizes}>{variant.id?'Update Variant':`Save ${colors.length*ss.length} Selected Variants`}</button>:<button type="submit" value="save-with-variants" disabled={!ss.length||!colors.length||!variant.gender||busy}>Save Product &amp; {colors.length*ss.length} Variants</button>}{variant.id&&<button type="button" onClick={()=>reset()}>Cancel Edit</button>}<p>Existing variants are skipped to protect stock. Use Edit to change them.</p>{msg&&<p role="status">{msg}</p>}{edit.id&&<button type="button" onClick={()=>run(async()=>{reset();await inventory(edit.id);M('Inventory refreshed.');})}>Refresh Inventory</button>}<details key={edit.id} open={inventoryView.open} onToggle={event=>{const open=event.currentTarget.open;setInventoryView(v=>v.open===open?v:{...v,open});}} style={{border:"1px solid #555",borderRadius:12,padding:12}}><summary style={{cursor:"pointer",fontWeight:700,padding:8}}>Variants ({variants.length})</summary>{inventoryView.open&&variantPage&&<><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:8}}><label>Filter size category<select style={selectStyle} value={inventoryView.gender} onChange={e=>setInventoryView(v=>({...v,gender:e.target.value,page:0}))}><option value="">All categories</option><option value="men">Men</option><option value="women">Women</option><option value="unisex">Unisex</option></select></label><label>Filter color<select style={selectStyle} value={inventoryView.color} onChange={e=>setInventoryView(v=>({...v,color:e.target.value,page:0}))}><option value="">All colors</option>{catalogColors.map(color=><option key={color} value={color}>{color}</option>)}</select></label><label>Find size<input value={inventoryView.size} onChange={e=>setInventoryView(v=>({...v,size:e.target.value,page:0}))} placeholder="e.g. 8"/></label></div><p role="status">{variantPage.total?(`${variantPage.start+1}–${variantPage.start+variantPage.rows.length} of ${variantPage.total} variants`):'No variants match these filters.'}</p>{['men','women','unisex'].map(g=><div key={g}>{variantPage.rows.some(v=>v.gender===g)&&<h3>{g.toUpperCase()}</h3>}{variantPage.rows.filter(v=>v.gender===g).map(v=><div key={v.id} style={{border:'1px solid #555',borderRadius:12,padding:12,marginBottom:12}}><strong>{footwear?'US ':''}{v.size_label} — {v.color}</strong><p>Stock: {v.stock}</p><p>{v.stock>0?'In Stock':v.allow_preorder?'Available to Order':'Sold Out'}</p><p>Estimated delivery: {v.preorder_delivery_days} days</p>{<><label>Variant photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>uploadVariantPhoto(v,e)}/></label><div className="grid">{(v.image_urls||[]).map((url,i)=><div key={url+i}><ProductPreview src={url} alt="Variant photo" style={{width:'100%',maxHeight:100,objectFit:'contain'}}/><button type="button" onClick={()=>removeVariantPhoto(v,i)}>Remove photo</button></div>)}</div></>}<button type="button" onClick={()=>editVariant(v)}>Edit</button> <button type="button" onClick={()=>removeVariant(v)}>Delete Variant</button></div>)}</div>)}{variantPage.pages>1&&<div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}><button type="button" disabled={variantPage.page===0} onClick={()=>setInventoryView(v=>({...v,page:variantPage.page-1}))}>Previous</button><span>Page {variantPage.page+1} of {variantPage.pages}</span><button type="button" disabled={variantPage.page+1===variantPage.pages} onClick={()=>setInventoryView(v=>({...v,page:variantPage.page+1}))}>Next</button></div>}</>}</details></>}</section><hr/><h2>Product Images</h2><p>JPG, PNG or WEBP — max 10 MB each.</p><div id="photo-color-editor" style={{padding:12,borderRadius:12,border:'1px solid #52647a',background:'#182436',marginBottom:12}}><strong>Shop by photo</strong><p>Assign each gallery photo to its exact inventory color. Customers can then choose the photo and size without selecting a color separately. The selected photo is saved on the order. Choose any color or type a custom name immediately, even for a new product. Photo colors fill automatically from the image or its printed label; you can edit them at any time. Visual estimates may differ from the actual shade. Unmatched colors are saved but cannot be purchased until matching inventory is added.</p></div><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>upload(e,'image')}/><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:12}}>{edit.image_urls.map((url,i)=><div key={url+i} style={{background:'#202024',padding:10,borderRadius:12}}><ProductPreview src={url} publicGallery={publicGalleryImages.has(url)} alt={`Product photo ${i+1}`} style={{width:'100%',height:130,objectFit:'contain'}}/><p>{i===0?'Main Photo':`Photo ${i+1}`}</p><label>Photo color<select aria-label={`Color for photo ${i+1}`} style={{...selectStyle,padding:9}} value={edit.photo_color_map?.[url]||''} onChange={e=>setPhotoColor(url,e.target.value)}><option value="">Reference only — choose color</option>{[...new Set([...catalogColors,...palette.map(p=>p[0]),...combos.map(p=>p[0]),edit.photo_color_map?.[url]].filter(Boolean))].map(color=><option key={color} value={color}>{color}{catalogColors.includes(color)?' · inventory':''}</option>)}</select></label><label>Or type a custom color<input aria-label={`Custom color for photo ${i+1}`} value={edit.photo_color_map?.[url]||''} maxLength={120} placeholder="e.g. Brown / Gold" onChange={e=>setPhotoColor(url,e.target.value)}/></label>{photoSuggestions[url]?.guess&&!manualPhotoColors.current.has(url)&&<div style={{padding:8,background:'#182436',borderRadius:8}}><small>{photoSuggestions[url].guess.source==='label'?'Color filled from printed label — editable':'Color filled from image — visual estimate, editable'}</small></div>}{photoSuggestions[url]?.reading&&!manualPhotoColors.current.has(url)?<p role="status"><small>Analyzing photo colors automatically…</small></p>:!photoSuggestions[url]?.guess&&!manualPhotoColors.current.has(url)?<p><small>{photoSuggestions[url]?'No reliable color detected; choose or type it.':'Choose a color or analyze this photo.'}</small><br/><button type="button" onClick={()=>analyzeSavedPhoto(url)}>Analyze photo</button></p>:manualPhotoColors.current.has(url)?<p><small>Manual or saved color kept.</small></p>:null}{normalizeColor(edit.photo_color_map?.[url])&&<p style={{fontSize:12}}>{catalogColors.includes(normalizeColor(edit.photo_color_map[url]))?'Linked to inventory':'Saved color — pending matching inventory'}{(!edit.id||loaded)&&!catalogColors.includes(normalizeColor(edit.photo_color_map[url]))&&<><br/><button type="button" onClick={()=>addPhotoColorsToInventory([edit.photo_color_map[url]])}>Select for inventory</button></>}</p>}{i!==0&&<button type="button" onClick={()=>E(o=>({...o,image_urls:[o.image_urls[i],...o.image_urls.filter((_,j)=>j!==i)]}))}>Set as Main</button>}{i>0&&<button type="button" onClick={()=>E(o=>({...o,image_urls:o.image_urls.map((v,j)=>j===i-1?o.image_urls[i]:j===i?o.image_urls[i-1]:v)}))}>Move up</button>}<button type="button" onClick={()=>E(o=>{const image_urls=o.image_urls.filter((_,j)=>j!==i);const photo_color_map={...o.photo_color_map};if(!image_urls.includes(url))delete photo_color_map[url];return {...o,image_urls,photo_color_map};})}>Remove</button></div>)}</div><h2>Product videos</h2><p>MP4 / WebM, up to 60 seconds and 50 MB per video.</p><input type="file" accept="video/mp4,video/webm" multiple onChange={e=>upload(e,'video')}/><div className="grid">{(edit.video_urls||[]).map((url,i)=><div key={url+i} className="panel"><video src={url} controls preload="none" style={{width:'100%',maxHeight:220}}/>{i>0&&<button type="button" onClick={()=>E(o=>({...o,video_urls:o.video_urls.map((v,j)=>j===i-1?o.video_urls[i]:j===i?o.video_urls[i-1]:v)}))}>Move up</button>}<button type="button" onClick={()=>E(o=>({...o,video_urls:o.video_urls.filter((_,j)=>j!==i)}))}>Remove</button></div>)}</div><label><input type="checkbox" checked={edit.active} onChange={e=>field('active',e.target.checked)}/>Publish Product</label>{edit.active&&!items.find(p=>p.id===edit.id)?.active&&(!edit.id||!loaded||!variants.some(v=>Number(v.stock)>0||v.allow_preorder===true&&Number(v.preorder_delivery_days)>0))&&<p>The product will remain a draft until selected available inventory is saved.</p>}<button type="submit" value="save-product" disabled={busy}>{busy?'Please wait...':!edit.id&&variant.gender&&ss.length&&colors.length?'Save Product & Variants':'Save Product'}</button> <button type="button" onClick={()=>closeDraft(false)}>Close (keep draft)</button> <button type="button" style={{background:'#5b2630'}} onClick={()=>closeDraft(true)}>Discard local draft</button>{msg&&<p role="status">{msg}</p>}</fieldset></form>}</>}</>}</main>;
}


