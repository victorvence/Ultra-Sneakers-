'use client';
import {useEffect,useRef,useState} from 'react';
import {createClient} from '@supabase/supabase-js';
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((n||0)/100);
const statuses=['pending','confirmed','processing','shipped','out_for_delivery','delivered','cancelled'];
const blank={name:'',phone:'',email:'',address:'',source:'manual',shipping:'0',shippingMode:'auto',discount:'0',tax:'0',taxMode:'none',taxRate:'',method:'',notes:'',coupon:''};
const emptyData=()=>({orders:[],products:[],variants:[],customers:[],methods:[],carriers:[],events:[],testInventory:[]});
const safePhoto=url=>{try{const u=new URL(url);return u.protocol==='https:'?u.href:null;}catch{return null;}};
const shoeSizeGroupLabel=g=>({men:"Men",women:"Women",kids:"Kids"})[g]||"";
const envLabel=o=>o.is_test===true?'TEST':o.is_test===false?'LIVE':'UNKNOWN';
function stockForVariant(v,environment,testStock){
 if(!v)return null;
 const value=environment==='test'?testStock.get(v.id):environment==='live'?v.stock:null;
 return Number.isInteger(value)&&value>=0?value:null;
}
function cartIssue(lines,variants,products,environment,testStock){
 const counts=new Map();
 for(const line of lines){
  const v=variants.find(x=>x.id===line.variant_id);
  const p=products.find(x=>x.id===v?.product_id);
  if(!v||!p)return 'An item is no longer available. Remove it and select it again.';
  if(!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>2147483647)return 'Invalid item quantity.';
  if(line.price!==p.price_cents)return 'A product price has changed. Remove the item and add it again.';
  if(line.fulfillment_type==='preorder'){
   if(!v.allow_preorder)return 'Pre-order is no longer available for '+line.name+'.';
  }else if(line.fulfillment_type==='stock'){
   const available=stockForVariant(v,environment,testStock);
   const count=(counts.get(v.id)||0)+line.quantity;
   if(available===null)return environment.toUpperCase()+' stock is unavailable for '+line.name+'. Refresh data.';
   if(count>available)return 'Insufficient '+environment.toUpperCase()+' stock for '+line.name+' ('+available+' available).';
   counts.set(v.id,count);
  }else return 'Invalid fulfillment type.';
 }
 return '';
}
export default function Orders(){
 const [db]=useState(()=>createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY));
 const [data,setData]=useState(emptyData);
 const {orders,products,variants,customers,methods,carriers,events,testInventory}=data;
 const [ready,R]=useState(false),[allowed,A]=useState(false),[busy,B]=useState(false),[msg,M]=useState(''),[show,SH]=useState(false),[form,F]=useState(blank),[mode,Mode]=useState('guest'),[cid,CID]=useState(''),[cs,CS]=useState(''),[pid,PID]=useState(''),[vid,VID]=useState(''),[qty,Q]=useState(1),[type,T]=useState('stock'),[lines,L]=useState([]),[search,S]=useState(''),[filter,FL]=useState('all'),[details,D]=useState({});
 const [focusOrder,setFocusOrder]=useState('');
 const [confirmation,C]=useState(null);
 const [settings,setSettings]=useState(null);
 const [environment,ENV]=useState('test');
 const [environmentFilter,EF]=useState('live');
 const [liveConfirmed,LC]=useState(false);
 const sessionEpoch=useRef(0),inFlight=useRef(false);
 const testStock=new Map(testInventory.map(row=>[row.variant_id,row.stock]));
 const currentStock=v=>stockForVariant(v,environment,testStock);
 const stockError=cartIssue(lines,variants,products,environment,testStock);
 function resetDraft(){
  F(blank);L([]);PID('');VID('');Q(1);T('stock');CID('');CS('');Mode('guest');LC(false);
 }
 function changeEnvironment(value){
  if(busy||value===environment||!['test','live'].includes(value))return;
  resetDraft();ENV(value);C(null);M('');
 }
 function toggleCreate(){
  if(busy)return;
  C(null);M('');
  if(!show){resetDraft();ENV('test');}
  SH(!show);
 }
 function ask(id,label,fn,args){const order=orders.find(o=>o.id===id);if(!order||typeof order.is_test!=='boolean')return M('Order environment is unknown. Refresh data.');C({id,label,fn,args,isTest:order.is_test});M('');}
 function trackingLink(o){const c=carriers.find(c=>c.name.toLowerCase()===(o.shipping_carrier||'').toLowerCase()||c.code===(o.shipping_carrier||'').toLowerCase());if(!c||!o.tracking_number||!c.tracking_url_template)return null;try{const u=new URL(c.tracking_url_template.replaceAll('{tracking_number}',encodeURIComponent(o.tracking_number)));return u.protocol==='https:'?u.href:null;}catch{return null;}}
 async function all(query){let rows=[];for(let i=0;;i+=500){const r=await query().range(i,i+499);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<500)return rows;}}
 async function load(epoch=sessionEpoch.current){
 const config=await db.from('store_settings').select('free_shipping,default_shipping_cents,default_delivery_days,timezone,order_notifications_enabled,shipping_notifications_enabled').eq('id',1).single();
 if(config.error)throw config.error;
 const [orders,products,variants,customers,methods,carriers,events,testInventory]=await Promise.all([
 all(()=>db.from('orders').select('*,order_items(*)').order('created_at',{ascending:false}).order('id')),
 all(()=>db.from('products').select('*').eq('active',true).order('name').order('id')),
 all(()=>db.from('product_variants').select('*').order('id')),
 all(()=>db.from('customer_profiles').select('*').order('full_name').order('id')),
 all(()=>db.from('payment_methods').select('*').eq('enabled',true).order('display_order').order('id')),
 all(()=>db.from('shipping_carriers').select('*').order('display_order').order('id')),
 all(()=>db.from('shipping_events').select('*').order('created_at',{ascending:false}).order('id')),
 all(()=>db.from('test_inventory').select('variant_id,stock').order('variant_id'))
 ]);
 if(epoch!==sessionEpoch.current)return false;
 setSettings(config.data);setData({orders,products,variants,customers,methods,carriers,events,testInventory});
 return true;}
 useEffect(()=>{
  let live=true;const epoch=++sessionEpoch.current;
  (async()=>{try{
   const {data:{user},error}=await db.auth.getUser();if(error||!user)return;
   const r=await db.rpc('has_admin_access',{p_permission:'orders'});
   if(r.error)throw r.error;
   if(!r.data||!live||epoch!==sessionEpoch.current)return;
   const loaded=await load(epoch);
   if(loaded&&live&&epoch===sessionEpoch.current)A(true);
  }catch(e){if(live&&epoch===sessionEpoch.current)M(e.message);}
  finally{if(live)R(true);}})();
  const {data:{subscription}}=db.auth.onAuthStateChange(event=>{
   if(event==='SIGNED_OUT'){
    sessionEpoch.current++;C(null);A(false);R(true);setData(emptyData());setSettings(null);
    resetDraft();ENV('test');EF('live');SH(false);D({});M('Please sign in again.');
   }
  });
  return()=>{live=false;sessionEpoch.current++;subscription.unsubscribe();};
 },[]);
 const field=(k,v)=>{LC(false);F(f=>({...f,[k]:v}));};const edit=(id,k,v)=>{C(null);D(d=>({...d,[id]:{...d[id],[k]:v}}));};
 const active=customers.filter(c=>c.active);const selected=active.find(c=>c.id===cid);
 function choose(id){LC(false);CID(id);const c=active.find(c=>c.id===id);if(c){const a=c.shipping_address||{};F(f=>({...f,name:c.full_name,phone:c.phone||'',email:c.email||'',address:typeof a.address==='string'?a.address:Object.values(a).filter(x=>typeof x==='string').join(', ')}));}else F(f=>({...f,name:'',phone:'',email:'',address:''}));}
 const cents=v=>Math.round(Number(v)*100);const subtotal=lines.reduce((s,l)=>s+l.price*l.quantity,0);const feeFor=l=>{const v=variants.find(x=>x.id===l.variant_id),p=products.find(x=>x.id===v?.product_id);if(!settings||!p)return NaN;return settings.free_shipping||p.shipping_included?0:p.shipping_cost_cents>0?p.shipping_cost_cents:settings.default_shipping_cents;};
 const shippingTotal=form.shippingMode==='auto'?lines.reduce((sum,l)=>sum+feeFor(l)*l.quantity,0):cents(form.shipping);
 const deliveryDays=settings?lines.reduce((days,l)=>l.fulfillment_type==='preorder'?Math.max(days,variants.find(v=>v.id===l.variant_id)?.preorder_delivery_days??NaN):days,settings.default_delivery_days):NaN;
 const taxAmount=form.taxMode==='none'?0:form.taxMode==='percent'&& !form.coupon.trim()?Math.round(Math.max(0,subtotal-cents(form.discount))*Number(form.taxRate)/100):cents(form.tax);
 const total=subtotal+shippingTotal+taxAmount-cents(form.discount);
 function add(){
  const p=products.find(x=>x.id===pid),v=variants.find(x=>x.id===vid),n=Number(qty);
  if(!p||!v||v.product_id!==pid||!Number.isSafeInteger(n)||n<1||n>2147483647)return M('Choose a variant and valid quantity.');
  const old=lines.find(l=>l.variant_id===vid&&l.fulfillment_type===type);
  const draft=old?lines.map(l=>l===old?{...l,quantity:l.quantity+n}:l):[...lines,{variant_id:vid,quantity:n,fulfillment_type:type,name:p.name,label:`${v.gender} / ${v.size_label} / ${v.color}`,price:p.price_cents}];
  const issue=cartIssue(draft,variants,products,environment,testStock);
  if(issue)return M(issue);
  L(draft);LC(false);M('');
 }
 async function refresh(){
  if(inFlight.current||!allowed)return;inFlight.current=true;const epoch=sessionEpoch.current;
  C(null);B(true);LC(false);M('Refreshing...');
  try{if(await load(epoch))M('Refreshed successfully');}
  catch(e){if(epoch===sessionEpoch.current)M('Refresh failed: '+(e.message||String(e)));}
  finally{inFlight.current=false;B(false);}
 }
 async function run(fn,args,after,expectedEnvironment){
  if(inFlight.current||!allowed)return;inFlight.current=true;const epoch=sessionEpoch.current;
  C(null);B(true);M('');
  try{
   if(typeof expectedEnvironment==='boolean'){
    const check=await db.from('orders').select('is_test').eq('id',args.p_order_id).single();
    if(check.error)throw check.error;
    if(check.data?.is_test!==expectedEnvironment)throw new Error('Order environment changed. Refresh data and confirm again.');
   }
   if(epoch!==sessionEpoch.current)return;
   const r=await db.rpc(fn,args);if(r.error)throw r.error;
   if(epoch!==sessionEpoch.current)return;
   after?.(r.data);
   const created=fn==='create_order_with_environment';
   M(created?(args.p_is_test?'TEST':'LIVE')+' order created — '+r.data?.order_number+' · Shipping '+money(r.data?.shipping_cents)+' · Total '+money(r.data?.total_cents)+' · Estimated delivery '+(r.data?.estimated_delivery_at?new Date(r.data.estimated_delivery_at).toLocaleDateString('en-US',{timeZone:settings?.timezone||'America/Chicago'}):'—'):r.data?.coupon_code?'Saved successfully — '+r.data.coupon_code+' · Discount '+money(r.data.coupon_discount_cents)+' · Total '+money(r.data.total_cents):'Saved successfully');
   try{await load(epoch);}catch(e){if(epoch===sessionEpoch.current)M('Saved, but refresh failed: '+e.message);}
  }catch(e){if(epoch===sessionEpoch.current)M([fn,e.message||String(e),e.code&&('Code: '+e.code),e.details,e.hint].filter(Boolean).join(' | '));}
  finally{inFlight.current=false;B(false);}
 }
 function create(e){
  e.preventDefault();
  if(inFlight.current||!allowed)return;
  if(!['test','live'].includes(environment))return M('Select an order environment.');
  if(environment==='live'&&!liveConfirmed)return M('Confirm that this is a real LIVE order.');
  if(environment==='test'&&mode==='new')return M('TEST orders cannot register new customers.');
  if(stockError)return M(stockError);
  if(!settings||!Number.isFinite(total)||!Number.isFinite(deliveryDays)||shippingTotal<0||total>2147483647||subtotal>2147483647)return M('Check store settings and amounts.');
  if(!lines.length||!form.name.trim()||!form.address.trim()||(mode==='existing'&&!selected)||[...(form.shippingMode==='manual'?[form.shipping]:[]),form.tax,form.discount].some(v=>String(v).trim()===''||!Number.isFinite(Number(v))||Number(v)<0||cents(v)>2147483647)||total<0||!Number.isSafeInteger(taxAmount)||taxAmount<0||taxAmount>2147483647||(form.taxMode==='percent'&&(form.coupon.trim()||form.taxRate.trim()===''||!Number.isFinite(Number(form.taxRate))||Number(form.taxRate)<0||Number(form.taxRate)>100)))return M('Check customer, items and amounts.');
  if(form.coupon.trim()&&cents(form.discount)>0)return M('Manual discounts cannot be combined with coupons');
  const isTest=environment==='test';
  run('create_order_with_environment',{
   p_customer_name:form.name,p_customer_phone:form.phone,p_customer_email:form.email,
   p_shipping_address:mode==='existing'&&selected&&form.address===(typeof selected.shipping_address?.address==='string'?selected.shipping_address.address:Object.values(selected.shipping_address||{}).filter(x=>typeof x==='string').join(', '))?selected.shipping_address:{address:form.address},
   p_source:form.source,p_items:lines.map(({variant_id,quantity,fulfillment_type})=>({variant_id,quantity,fulfillment_type})),
   p_is_test:isTest,p_shipping_cents:form.shippingMode==='auto'?null:cents(form.shipping),p_discount_cents:cents(form.discount),p_tax_cents:taxAmount,p_payment_method:form.method||null,p_notes:form.notes,p_customer_profile_id:mode==='existing'?cid:null,p_save_customer:!isTest&&mode==='new',p_coupon_code:form.coupon.trim().toUpperCase()||null
  },()=>{resetDraft();ENV('test');EF(isTest?'test':'live');S('');FL('all');SH(false);});
 }
 function shippingAction(o,d,status){const carrier=d.carrier??o.shipping_carrier??'',tracking=(d.tracking??o.tracking_number??'').trim();const c=carriers.find(c=>c.name.toLowerCase()===carrier.toLowerCase()||c.code===carrier.toLowerCase());if(['shipped','out_for_delivery','delivered'].includes(status)&&(!c||!tracking))return M('Choose a valid carrier and enter a tracking number.');if(c&&!c.enabled&&(status==='shipped'&&o.status==='processing'||carrier.toLowerCase()!==(o.shipping_carrier||'').toLowerCase()))return M('Shipping carrier is disabled.');if(tracking.length>128||/[\x00-\x1f\x7f]/.test(tracking))return M('Invalid tracking number.');const date=d.date?new Date(d.date+'T12:00:00Z').toISOString():o.estimated_delivery_at??null;ask(o.id,`${o.is_test?'TEST — ':''}${status===o.status?'Save shipping details':'Mark '+status.replaceAll('_',' ')} · ${c?.name||carrier||'No carrier'} · ${tracking||'No tracking'}`, 'update_order_status',{p_order_id:o.id,p_status:status,p_tracking_number:tracking||null,p_shipping_carrier:c?.name||carrier||null,p_estimated_delivery_at:date});}
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get('order');if(id&&/^[0-9a-f-]{36}$/i.test(id)){setFocusOrder(id);EF('all');}},[]);
 const liveOrders=orders.filter(o=>o.is_test===false);
 const testOrders=orders.filter(o=>o.is_test===true);
 const scopedOrders=environmentFilter==='live'?liveOrders:environmentFilter==='test'?testOrders:orders;
 const financeOrders=environmentFilter==='test'?testOrders:liveOrders;
 const financeLabel=environmentFilter==='test'?'Simulated':'LIVE';
 const visible=scopedOrders.filter(o=>(!focusOrder||o.id===focusOrder)&&(filter==='all'||o.status===filter)&&[o.order_number,o.customer_name,o.customer_phone,o.customer_email].some(v=>String(v||'').toLowerCase().includes(search.toLowerCase())));
 const paymentOptions=methods.map(m=><option key={m.id} value={m.name}>{m.name}</option>);
 return <main className="us-orders"><style>{`
 .us-orders .env-switch{display:flex;flex-wrap:wrap;gap:8px}.us-orders .env-choice{flex:1;min-width:78px;background:#303038;border:1px solid #51515a;margin:0;color:#ddd}.us-orders .env-choice.live.active{background:#0f3829;border-color:#4ade80;color:#86efac}.us-orders .env-choice.test.active{background:#493410;border-color:#fbbf24;color:#fde68a}.us-orders .env-choice.all.active{background:#343b56;border-color:#a5b4fc;color:#c7d2fe}.us-orders .env-choice span{display:inline-block;margin-left:5px}.us-orders .env-banner{border:1px solid #555;border-radius:12px;padding:14px;margin-bottom:16px}.us-orders .env-banner.test{border-color:#b88a24;background:#2d2517}.us-orders .env-banner.live{border-color:#34885e;background:#162a21}.us-orders .env-banner h3{margin-top:0}.us-orders .env-tag{display:inline-block;font-size:11px;font-weight:bold;border-radius:5px;padding:5px 8px;margin-left:4px;vertical-align:middle}.us-orders .env-tag.test{color:#fde68a;background:#493410}.us-orders .env-tag.live{color:#86efac;background:#0f3829}.us-orders .env-tag.unknown{background:#5b2531;color:#fecdd3}.us-orders .test-note{color:#fbbf24}.us-orders .test-submit{background:#a16207}.us-orders .live-approval{display:flex;gap:10px;align-items:center;padding:12px;background:#162a21;border:1px solid #34885e;border-radius:8px;color:#d1fae5}.us-orders .live-approval input{width:auto;margin:0;accent-color:#22c55e}.us-orders button:focus-visible,.us-orders select:focus-visible{outline:2px solid #fff;outline-offset:2px}
 .us-orders{background:#111114;color:#f5f5f5;min-height:100vh;padding:24px;font-family:Arial,sans-serif;box-sizing:border-box}.us-orders *{box-sizing:border-box}.us-orders a{color:#fff}.us-orders h1{font-size:26px}.us-orders h2{font-size:19px}.us-orders .red{color:#ef2348}.us-orders .panel,.us-orders .stat{background:#202024;border:1px solid #36363b;border-radius:14px;padding:16px;margin:14px 0}.us-orders .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}.us-orders .stat strong{display:block;font-size:24px;margin-top:8px}.us-orders label{display:block;font-size:13px;color:#bbb;margin:8px 0}.us-orders input,.us-orders select,.us-orders textarea{display:block;width:100%;padding:11px;margin-top:5px;background:#111114;color:#fff;border:1px solid #555;border-radius:8px;font-size:16px}.us-orders button{background:#d90429;color:white;border:0;border-radius:8px;padding:12px 15px;font-weight:bold;cursor:pointer;margin:5px 5px 5px 0}.us-orders button:disabled{opacity:.45;cursor:not-allowed}.us-orders .secondary{background:#414149}.us-orders .muted{color:#b5b5bc;font-size:13px}.us-orders .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}.us-orders .message{padding:12px;background:#303038;border-radius:8px;overflow-wrap:anywhere}.us-orders details summary{cursor:pointer;padding:8px 0}.us-orders pre{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:600px){.us-orders{padding:14px}}
 `}</style><a href="/">← Products</a><h1>ULTRA <span className="red">SNEAKERS</span></h1><h2>Orders Dashboard</h2><p className="muted">SMART ORDER MANAGEMENT V6</p>{msg&&<p role="status" className="message">{msg}</p>}{!ready?<p>Loading...</p>:!allowed?<p>Administrator access required. <a href="/">Sign in</a></p>:<>
 <section className="panel">
  <h3>Order Environment</h3>
  <div className="env-switch" role="group" aria-label="Filter order environment">
   {[['live','LIVE',liveOrders.length],['test','TEST',testOrders.length],['all','ALL',orders.length]].map(([value,label,count])=><button type="button" className={`env-choice ${value} ${environmentFilter===value?'active':''}`} aria-pressed={environmentFilter===value} disabled={busy} key={value} onClick={()=>{EF(value);C(null);}}>{label} <span>{count}</span></button>)}
  </div>
  <p className="muted">{environmentFilter==='test'?'TEST orders only · payment amounts are simulated.':environmentFilter==='live'?'LIVE orders only · real business activity.':'All orders shown · financial cards count LIVE orders only.'}</p>
 </section>
 <div className="grid">{[['Total '+environmentFilter.toUpperCase()+' Orders',scopedOrders.length],['Pending',scopedOrders.filter(o=>o.status==='pending').length],['Processing',scopedOrders.filter(o=>['confirmed','processing'].includes(o.status)).length],['Shipped',scopedOrders.filter(o=>['shipped','out_for_delivery'].includes(o.status)).length],['Delivered',scopedOrders.filter(o=>o.status==='delivered').length],['Cancelled',scopedOrders.filter(o=>o.status==='cancelled').length],[financeLabel+' Paid Order Total',money(financeOrders.filter(o=>o.payment_status==='paid').reduce((s,o)=>s+Number(o.total_cents||0),0))],[financeLabel+' Refunded Total',money(financeOrders.filter(o=>o.payment_status==='refunded').reduce((s,o)=>s+Number(o.total_cents||0),0))]].map(([k,v])=><div className="stat" key={k}>{k}<strong>{v}</strong></div>)}</div>
 {settings&&<div className="panel"><h3>Store Settings</h3><p>Global Free Shipping: {settings.free_shipping?'ON':'OFF'} · Default Shipping / Unit: {money(settings.default_shipping_cents)}</p><p>Default Delivery: {settings.default_delivery_days} days · {settings.timezone}</p><p>Order Notifications: {settings.order_notifications_enabled?'ON':'OFF'} · Shipping Notifications: {settings.shipping_notifications_enabled?'ON':'OFF'}</p><a href="/settings">Manage Store Settings →</a></div>}<button type="button" disabled={busy} onClick={toggleCreate}>{show?'Close Form':'+ Create New Order'}</button><button type="button" className="secondary" disabled={busy} onClick={refresh}>{msg==='Refreshing...'?'Refreshing...':'Refresh'}</button><span role="status" className="muted">{msg==='Refreshing...'||msg==='Refreshed successfully'||msg.startsWith('Refresh failed:')?msg:''}</span>
 {show&&<form className="panel" onSubmit={create} onInvalid={e=>M((e.target.labels?.[0]?.textContent||e.target.name||'Form field')+': '+e.target.validationMessage)}><h2>New Order</h2><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><div className={`env-banner ${environment}`}>
  <h3>{environment.toUpperCase()} ORDER</h3>
  <p>{environment==='test'?'Simulation only. Uses separate TEST stock. Do not enter real payment details or ship a package.':'Real order. Confirmation reserves LIVE stock. Real customer and notification workflows may apply.'}</p>
  <div className="env-switch" role="group" aria-label="New order environment">
   {['test','live'].map(value=><button type="button" className={`env-choice ${value} ${environment===value?'active':''}`} aria-pressed={environment===value} key={value} onClick={()=>changeEnvironment(value)}>{value.toUpperCase()}</button>)}
  </div>
  <p className="muted">Switching environment clears the form, items and coupon.</p>
 </div>
 <label>Customer Type<select value={mode} onChange={e=>{Mode(e.target.value);choose('');}}><option value="guest">Guest Customer</option><option value="existing">Existing Customer</option><option value="new" disabled={environment==='test'}>Register New Customer (LIVE only)</option></select></label>
 {mode==='existing'&&<><label>Search Customers<input value={cs} onChange={e=>CS(e.target.value)} placeholder="Name, phone or email"/></label><label>Select Customer<select required value={cid} onChange={e=>choose(e.target.value)}><option value="">Choose customer</option>{active.filter(c=>c.id===cid||[c.full_name,c.phone,c.email].some(v=>String(v||'').toLowerCase().includes(cs.toLowerCase()))).map(c=><option key={c.id} value={c.id}>{c.full_name} — {c.email||c.phone||c.id.slice(0,8)}{c.is_vip?' · VIP':''}</option>)}</select></label>{selected&&<p>{selected.is_vip?'VIP · ':''}{orders.filter(o=>o.customer_profile_id===cid&&o.is_test===(environment==='test')).length} linked {environment.toUpperCase()} orders</p>}</>}
 {environment==='test'&&<p className="muted">Use a guest or an existing customer. TEST orders cannot register new customer profiles.</p>}{mode==='new'&&<p className="muted">A customer profile will be saved with this order. Check for duplicates first.</p>}
 <div className="grid">{[['name','Customer Name'],['phone','Phone'],['email','Email']].map(([k,label])=><label key={k}>{label}<input required={k==='name'} type={k==='email'?'email':'text'} value={form[k]} onChange={e=>field(k,e.target.value)}/></label>)}</div><label>Shipping Address<textarea required value={form.address} onChange={e=>field('address',e.target.value)}/></label><label>Order Source<select value={form.source} onChange={e=>field('source',e.target.value)}>{['manual','whatsapp','instagram','website','ios','android'].map(x=><option key={x}>{x}</option>)}</select></label>
 {!products.length&&<p>No active products.</p>}<div className="grid"><label>Product<select value={pid} onChange={e=>{PID(e.target.value);VID('');}}><option value="">Choose Product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {money(p.price_cents)}</option>)}</select></label><label>Variant · {environment.toUpperCase()} stock<select value={vid} onChange={e=>VID(e.target.value)}><option value="">Choose Variant</option>{variants.filter(v=>v.product_id===pid).map(v=><option key={v.id} value={v.id}>{v.gender} / {v.size_label} / {v.color} — {currentStock(v)===null?'Stock unavailable':currentStock(v)+' available'} {v.allow_preorder?'+ preorder':''}</option>)}</select></label><label>Quantity<input type="number" min="1" max="2147483647" step="1" value={qty} onChange={e=>Q(e.target.value)}/></label><label>Fulfillment<select value={type} onChange={e=>T(e.target.value)}><option value="stock">Stock</option><option value="preorder">Pre-order</option></select></label></div><button type="button" onClick={add}>+ Add Item</button>{lines.map((l,i)=><div className="row" key={i}><span>{l.name} · {l.label} · {l.fulfillment_type} × {l.quantity} — {money(l.price*l.quantity)}</span><button type="button" className="secondary" onClick={()=>{L(old=>old.filter((_,j)=>j!==i));LC(false);}}>Remove</button></div>)}<div className="panel"><h3>Shipping Configuration</h3><label>Shipping Mode<select value={form.shippingMode} onChange={e=>field('shippingMode',e.target.value)}><option value="auto">Automatic Shipping</option><option value="manual">Manual Shipping Override</option></select></label>{form.shippingMode==='manual'?<label>Custom Shipping ($)<input type="number" min="0" step="0.01" required value={form.shipping} onChange={e=>field('shipping',e.target.value)}/></label>:<><p className="muted">{settings?.free_shipping?'Global Free Shipping enabled.':'Automatic shipping per unit.'}</p>{lines.map((l,i)=><p key={i}>{l.name} × {l.quantity}: {Number.isFinite(feeFor(l))?money(feeFor(l)*l.quantity):'Unavailable'}</p>)}</>}<p style={{color:'#4ade80'}}>Shipping: {Number.isFinite(shippingTotal)?shippingTotal===0?'FREE':money(shippingTotal):'Unavailable'}</p><h3>Estimated Delivery</h3><strong style={{color:'#4ade80',fontSize:24}}>{Number.isFinite(deliveryDays)?`${deliveryDays} calendar days`:'Unavailable'}</strong><p className="muted">Final shipping, delivery date and coupon eligibility are calculated by the server.</p></div><p>Subtotal: {money(subtotal)}</p><div className="panel"><h3>Sales Tax — store managed</h3><label>Sales Tax<select value={form.taxMode} onChange={e=>{F(f=>({...f,taxMode:e.target.value,tax:'0',taxRate:''}));}}><option value="none">No separate tax (only where permitted)</option><option value="amount">Enter verified tax amount ($)</option><option value="percent" disabled={!!form.coupon.trim()}>Enter verified tax rate (%)</option></select></label>{form.taxMode==='amount'&&<label>Sales Tax amount ($)<input type="number" min="0" step="0.01" required value={form.tax} onChange={e=>field('tax',e.target.value)}/></label>}{form.taxMode==='percent'&&<><label>Verified rate (%)<input type="number" min="0" max="100" step="0.0001" required value={form.taxRate} onChange={e=>field('taxRate',e.target.value)}/></label><p className="muted">Calculated on merchandise after the manual discount, excluding shipping. Use the verified dollar amount instead if shipping is taxable, products have different rates, or a coupon is applied.</p></>}<p>Sales Tax: <strong>{Number.isFinite(taxAmount)?money(taxAmount):'—'}</strong></p><p className="muted">Enter only government sales tax that applies to the customer's jurisdiction. Stripe processes the final order total and does not calculate or file this tax.</p></div><label>Discount ($)<input type="number" min="0" step="0.01" required={!form.coupon.trim()} disabled={!!form.coupon.trim()} value={form.discount} onChange={e=>field('discount',e.target.value)}/></label><label>Discount Coupon (optional)<input value={form.coupon} maxLength={40} placeholder="Enter coupon code" onChange={e=>{LC(false);F(f=>({...f,coupon:e.target.value.toUpperCase(),discount:e.target.value.trim()?'0':f.discount,...(e.target.value.trim()&&f.taxMode==='percent'?{taxMode:'amount',tax:'0',taxRate:''}:{})}));}}/></label>{form.coupon.trim()&&<p className="muted">Coupon eligibility and final discount are calculated by the server when you create the order. Manual discount is disabled.</p>}<label>Payment Method<select value={form.method} onChange={e=>field('method',e.target.value)}><option value="">Not selected</option>{paymentOptions}</select></label><label>Notes<textarea value={form.notes} onChange={e=>field('notes',e.target.value)}/></label><h2>{form.coupon.trim()?'Total before coupon':'Estimated Total'}: {Number.isFinite(total)?money(total):'Unavailable'}</h2> {stockError&&<p role="alert" className="message">{stockError}</p>}
 {environment==='live'&&<label className="live-approval"><input type="checkbox" checked={liveConfirmed} onChange={e=>LC(e.target.checked)}/> I confirm this is a real LIVE order, not a test.</label>}
 <button type="submit" className={environment==='test'?'test-submit':''} disabled={busy||!lines.length||!settings||!!stockError||!Number.isFinite(total)||!Number.isFinite(deliveryDays)||(environment==='live'&&!liveConfirmed)}>{busy?'Saving...':'Create '+environment.toUpperCase()+' Order'}</button>{msg&&<p role="status" className="message">{msg}</p>}</fieldset></form>}
 {focusOrder&&<div className="panel"><strong>Order from conversation</strong><button type="button" className="secondary" onClick={()=>{setFocusOrder('');EF('live');const u=new URL(window.location.href);u.searchParams.delete('order');window.history.replaceState(null,'',u);}}>Show all orders</button></div>}
 <div className="grid"><label>Search Orders<input value={search} onChange={e=>S(e.target.value)} placeholder="Order or customer"/></label><label>Status<select value={filter} onChange={e=>FL(e.target.value)}>{['all',...statuses].map(x=><option key={x}>{x}</option>)}</select></label></div>{!visible.length&&<div className="panel">No Orders Found</div>}
 {visible.map(o=>{const d=details[o.id]||{},c=customers.find(c=>c.id===o.customer_profile_id),next={confirmed:'processing',processing:'shipped',shipped:'out_for_delivery',out_for_delivery:'delivered'}[o.status],method=d.method??(methods.some(m=>m.name===o.payment_method)?o.payment_method:'');return <section className="panel" key={o.id}><div className="row"><strong>{o.order_number} <span className={`env-tag ${o.is_test===true?'test':o.is_test===false?'live':'unknown'}`}>{envLabel(o)}</span></strong><strong>{money(o.total_cents)}</strong></div><p>{o.customer_name} · {o.source}</p>{o.is_test===true&&<p className="muted test-note">TEST simulation · no real fulfillment or payment.</p>}<p className="muted">{o.status.toUpperCase()} / {o.payment_status.toUpperCase()} · {new Date(o.created_at).toLocaleString()}</p><p>{c?`Linked customer: ${c.full_name}${c.is_vip?' · VIP':''}`:'No linked customer'}</p><details open={focusOrder===o.id?true:undefined}><summary>Order Details</summary><p>{o.customer_phone} {o.customer_email}</p><pre>{JSON.stringify(o.shipping_address,null,2)}</pre>{o.order_items?.map(i=>{const photo=safePhoto(i.selected_photo_url);return <div key={i.id} style={{display:'flex',gap:12,alignItems:'center',padding:'10px 0',borderBottom:'1px solid #52647a'}}>{photo&&<a href={photo} target="_blank" rel="noopener noreferrer" style={{flexShrink:0}}><img src={photo} alt={`Customer selected ${i.product_name}`} loading="lazy" style={{width:88,height:88,objectFit:'contain',borderRadius:10,background:'#172333'}}/></a>}<div>{photo&&<small style={{color:'#ffa3bc',fontWeight:700}}>CUSTOMER SELECTED PHOTO</small>}<p style={{margin:'4px 0'}}>{i.product_name} · {i.requested_size_group?'US '+i.size_label+' '+shoeSizeGroupLabel(i.requested_size_group):i.gender+' / '+i.size_label} / {i.color} × {i.quantity} · {i.fulfillment_type}{i.preorder_delivery_days?` (${i.preorder_delivery_days} days)`:''}</p>{i.requested_size_group&&<small style={{color:'#ffa3bc',fontWeight:700}}>CUSTOMER SIZE TYPE: {shoeSizeGroupLabel(i.requested_size_group).toUpperCase()} · Inventory: {i.gender}</small>}{photo&&<small style={{display:'block'}}>Tap photo to open original.</small>}</div></div>;})}<p>{o.notes}</p><p>Tracking: {o.shipping_carrier} {o.tracking_number}</p>{o.estimated_delivery_at&&<p>Estimated Delivery: {new Date(o.estimated_delivery_at).toLocaleDateString()}</p>}{c&&<><h3>Customer Order History</h3>{orders.filter(x=>x.customer_profile_id===c.id&&x.is_test===o.is_test).map(x=><p key={x.id}>{x.order_number} · {money(x.total_cents)} · {x.status} · {envLabel(x)}</p>)}</>}{!o.customer_profile_id&&!o.coupon_id&&<><label>Link Existing Customer<select value={d.customer||''} onChange={e=>edit(o.id,'customer',e.target.value)}><option value="">Choose customer</option>{active.map(c=><option key={c.id} value={c.id}>{c.full_name} — {c.email||c.phone||c.id.slice(0,8)}</option>)}</select></label><button disabled={busy||!d.customer} onClick={()=>{ask(o.id,'Link this order to the selected customer? Verify their identity first.','link_order_customer',{p_order_id:o.id,p_customer_profile_id:d.customer});}}>Link Customer</button></>}</details>
 <div className="panel"><h3>Discount Coupon</h3><p>Subtotal: {money(o.subtotal_cents)} · Shipping: {money(o.shipping_cents)} · Sales Tax: {money(o.tax_cents)}</p><p>Discount: {money(o.discount_cents)} · Total: {money(o.total_cents)}</p>{o.coupon_code&&<p>Coupon: <strong>{o.coupon_code}</strong> · {money(o.coupon_discount_cents)} discount</p>}{o.status==='pending'&&o.payment_status==='unpaid'?(o.coupon_id?<button type="button" className="secondary" disabled={busy} onClick={()=>{ask(o.id,'Remove coupon and restore order total?','remove_order_coupon',{p_order_id:o.id});}}>Remove Coupon</button>:o.discount_cents>0?<p className="muted">Manual discount already applied. Coupons cannot be combined.</p>:<><label>Coupon Code<input maxLength={40} disabled={busy} value={d.coupon||''} onChange={e=>edit(o.id,'coupon',e.target.value.toUpperCase())}/></label><button type="button" disabled={busy||!d.coupon?.trim()} onClick={()=>ask(o.id,'Apply '+envLabel(o)+' coupon '+d.coupon.trim()+'?','apply_order_coupon',{p_order_id:o.id,p_coupon_code:d.coupon.trim()})}>Apply Coupon</button></>):<p className="muted">Coupons can only be changed on pending unpaid orders.</p>}</div>
 {o.status==='pending'&&<button disabled={busy} onClick={()=>ask(o.id,'Confirm order and reserve '+envLabel(o)+' stock?', 'confirm_order',{p_order_id:o.id})}>Confirm Order</button>}{['pending','confirmed','processing'].includes(o.status)&&<button className="secondary" disabled={busy} onClick={()=>{ask(o.id,'Cancel this '+envLabel(o)+' order?','cancel_order',{p_order_id:o.id});}}>Cancel Order</button>}
 <div className="panel"><h3>Shipping Details</h3><p>Carrier: {o.shipping_carrier||'—'} · Tracking: {o.tracking_number||'—'}</p><p className="muted">Manual tracking · {o.estimated_delivery_at?new Date(o.estimated_delivery_at).toLocaleDateString():'No estimated delivery'}</p>{o.is_test===false&&trackingLink(o)&&<a href={trackingLink(o)} target="_blank" rel="noopener noreferrer">Track Package ↗</a>}
 {['processing','shipped','out_for_delivery','delivered'].includes(o.status)&&<><div className="grid"><label>Shipping Carrier<select disabled={busy} value={d.carrier??(carriers.find(c=>c.name.toLowerCase()===(o.shipping_carrier||'').toLowerCase()||c.code===(o.shipping_carrier||'').toLowerCase())?.name||o.shipping_carrier||'')} onChange={e=>edit(o.id,'carrier',e.target.value)}><option value="">Choose carrier</option>{carriers.filter(c=>c.enabled||c.name.toLowerCase()===(o.shipping_carrier||'').toLowerCase()).map(c=><option key={c.id} value={c.name} disabled={!c.enabled&&o.status==='processing'}>{c.name}{!c.enabled?' (disabled)':''}</option>)}{o.shipping_carrier&&!carriers.some(c=>c.name.toLowerCase()===o.shipping_carrier.toLowerCase()||c.code===o.shipping_carrier.toLowerCase())&&<option value={o.shipping_carrier}>{o.shipping_carrier} (legacy)</option>}</select></label><label>Tracking Number<input disabled={busy} maxLength={128} value={d.tracking??o.tracking_number??''} onChange={e=>edit(o.id,'tracking',e.target.value)}/></label><label>Estimated Delivery<input disabled={busy} type="date" value={d.date??(o.estimated_delivery_at||'').slice(0,10)} onChange={e=>edit(o.id,'date',e.target.value)}/></label></div><button disabled={busy} onClick={()=>shippingAction(o,d,o.status)}>Save Shipping Details</button></>}
 {next&&<button disabled={busy} onClick={()=>shippingAction(o,d,next)}>Mark {next.replaceAll('_',' ')}</button>}{o.status==='shipped'&&<button disabled={busy} onClick={()=>shippingAction(o,d,'delivered')}>Mark delivered</button>}
 <details><summary>Shipping History ({events.filter(h=>h.order_id===o.id).length})</summary>{events.filter(h=>h.order_id===o.id).map(h=><div className="panel" key={h.id}><strong>{h.event_type.replaceAll('_',' ')} · {h.new_status}</strong><p>{h.previous_status||'—'} → {h.new_status}</p><p>{h.shipping_carrier||'—'} · {h.tracking_number||'—'}</p><p className="muted">{new Date(h.created_at).toLocaleString()} · {h.event_source}</p>{h.estimated_delivery_at&&<p>Estimated: {new Date(h.estimated_delivery_at).toLocaleDateString()}</p>}</div>)}{!events.some(h=>h.order_id===o.id)&&<p>No shipping events recorded.</p>}</details></div>

 {o.payment_status==='unpaid'&&o.status!=='cancelled'&&<><label>Payment Method<select value={method} onChange={e=>edit(o.id,'method',e.target.value)}><option value="">Choose method</option>{paymentOptions}</select></label><label>Payment Reference<input value={d.reference??o.payment_reference??''} onChange={e=>edit(o.id,'reference',e.target.value)}/></label><button disabled={busy||!method} onClick={()=>{ask(o.id,o.is_test?'Record simulated TEST payment? No money should be transferred.':'Confirm money has actually been received?','update_order_payment',{p_order_id:o.id,p_payment_status:'paid',p_payment_method:method,p_payment_reference:d.reference??o.payment_reference??null});}}>{o.is_test?'Simulate Payment':'Mark as Paid'}</button></>}{o.payment_status==='paid'&&<button className="secondary" disabled={busy} onClick={()=>{ask(o.id,o.is_test?'Record a simulated TEST refund? Do not send money.':'Confirm the full refund has already been issued externally?','update_order_payment',{p_order_id:o.id,p_payment_status:'refunded'});}}>{o.is_test?'Simulate Refund':'Mark as Refunded'}</button>}{confirmation?.id===o.id&&<div className="panel" role="group" aria-label="Confirm order action"><strong>{o.order_number} · {envLabel(o)}</strong><p>{confirmation.label}</p><button type="button" disabled={busy} onClick={()=>run(confirmation.fn,confirmation.args,()=>D(old=>({...old,[o.id]:{}})),confirmation.isTest)}>Confirm action</button><button type="button" className="secondary" disabled={busy} onClick={()=>C(null)}>Cancel confirmation</button></div>}</section>;})}</>}</main>;
}
