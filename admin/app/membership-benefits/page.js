'use client';
import {useEffect,useState} from 'react';
import {createClient} from '@supabase/supabase-js';
const tiers=[['standard','Standard','○','#c4d4ee'],['bronze','Bronze','🥉','#efbb8b'],['silver','Silver','🥈','#e0e9fa'],['gold','Gold','🥇','#ffda87'],['premium','Premium','💎','#d6b8ff'],['vip','VIP','♛','#ff9db4']];
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const localDate=v=>{if(!v)return '';const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const toISO=v=>v?new Date(v).toISOString():null;
const effective=r=>!r.active?'Disabled':r.starts_at&&Date.parse(r.starts_at)>Date.now()?'Scheduled':r.expires_at&&Date.parse(r.expires_at)<=Date.now()?'Expired':'Active';
export default function MembershipBenefits(){
 const [db]=useState(()=>createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY));
 const [rows,R]=useState([]),[ready,Q]=useState(false),[read,A]=useState(false),[manage,G]=useState(false),[selected,T]=useState('gold'),[form,F]=useState(null),[busy,B]=useState(false),[msg,M]=useState('');
 function edit(r){F(r?{...r,value:r.discount_type==='fixed'?String(r.discount_cents/100):String(r.discount_percent),start:localDate(r.starts_at),end:localDate(r.expires_at),limit:r.usage_limit_per_customer==null?'':String(r.usage_limit_per_customer),reset:false}:null);}
 async function load(tier=selected){const {data,error}=await db.from('membership_benefits').select('*');if(error)throw error;R(data||[]);edit((data||[]).find(r=>r.tier===tier));}
 useEffect(()=>{let live=true;async function init(){try{const {data}=await db.auth.getUser();if(!data.user)return;const [r,w]=await Promise.all([db.rpc('has_admin_access',{p_permission:'coupons',p_manage:false}),db.rpc('has_admin_access',{p_permission:'coupons',p_manage:true})]);if(!live)return;A(r.data===true&&!r.error);G(w.data===true&&!w.error);if(r.data===true&&!r.error)await load('gold');}catch(e){if(live)M(e.message);}finally{if(live)Q(true);}}init();const {data:{subscription}}=db.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){A(false);G(false);R([]);F(null);}});return()=>{live=false;subscription.unsubscribe();};},[db]);
 const change=(key,value)=>F(f=>({...f,[key]:value}));
 function select(tier){if(busy)return;T(tier);edit(rows.find(r=>r.tier===tier));M('');}
 async function save(e){e.preventDefault();if(!form||!manage||busy)return;M('');
  try{
   const value=Number(form.value),limit=form.limit===''?null:Number(form.limit);
   if(!Number.isFinite(value)||value<0||(form.active&&value<=0))throw Error('Enter a valid discount greater than zero to activate it.');
   if(form.discount_type==='percentage'&&value>100)throw Error('Percentage cannot exceed 100%.');
   if(form.discount_type==='fixed'&&value>1000000)throw Error('Fixed discount exceeds the allowed amount.');
   if(limit!==null&&(!Number.isInteger(limit)||limit<1||limit>100000))throw Error('Order limit must be a positive whole number.');
   const starts_at=toISO(form.start),expires_at=toISO(form.end);
   if(starts_at&&expires_at&&Date.parse(expires_at)<=Date.parse(starts_at))throw Error('End date must be after start date.');
   if(form.active&&expires_at&&Date.parse(expires_at)<=Date.now())throw Error('Choose a future end date or disable the benefit.');
   if((form.active||form.reset)&&!window.confirm(form.reset?'Save benefit and start a new order allowance period for all customers in this tier?':'Save this automatic discount for all customers in this tier?'))return;
   B(true);
   const payload={active:form.active,discount_type:form.discount_type,discount_cents:form.discount_type==='fixed'?Math.round(value*100):0,discount_percent:form.discount_type==='percentage'?Math.round(value*100)/100:0,starts_at,expires_at,usage_limit_per_customer:limit};
   if(form.reset)payload.campaign_id=crypto.randomUUID();
   const {error}=await db.from('membership_benefits').update(payload).eq('tier',form.tier).eq('updated_at',form.updated_at).select('tier').single();
   if(error)throw Error(error.message+' Refresh before trying again.');
   await load(form.tier);M('Membership benefit saved.');
  }catch(e){M(e.message);}finally{B(false);}
 }
 if(!ready)return <main><p>Loading membership benefits…</p></main>;
 if(!read)return <main><h1>Membership Benefits</h1><p>Administrator access required.</p></main>;
 const selectedTier=tiers.find(t=>t[0]===selected);
 return <main className="benefits"><style jsx global>{`
 .benefits{max-width:1050px;margin:auto;padding:16px}.benefits .tier-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin:16px 0}.benefits .tier-choice{background:rgba(86,114,153,.18);border:1px solid rgba(198,217,251,.24);border-radius:14px;color:#f5f7fc;padding:13px;min-height:105px;margin:0;text-align:left}.benefits .tier-choice strong{display:block;font-size:18px;margin:5px 0}.benefits .tier-choice small{display:block;color:#bac9dd}.benefits .benefit-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}.benefits .benefit-field{display:flex;flex-direction:column;gap:6px}.benefits input:not([type=checkbox]),.benefits select{width:100%;box-sizing:border-box}.benefits .checkline{display:flex;align-items:center;gap:10px;margin:12px 0}.benefits .checkline input{width:auto}.benefits .benefit-preview{border:1px solid rgba(221,233,255,.25);border-radius:12px;padding:13px;background:rgba(148,174,215,.1);margin:8px 0}.benefits .notice{padding:10px;border:1px solid #d197b0;border-radius:10px}
 `}</style><h1>Membership Benefits</h1><p>Automatically reward every customer in a membership tier. No coupon needed. Configure a dollar amount or percentage, dates and number of eligible orders.</p><p><small>Benefits start disabled. The best eligible coupon or member discount is applied, without stacking. Previously placed orders keep their reviewed price.</small></p>
 <div className="tier-grid">{tiers.map(([k,label,icon,tint])=>{const r=rows.find(x=>x.tier===k);return <button type="button" className="tier-choice" key={k} disabled={busy} aria-pressed={selected===k} onClick={()=>select(k)} style={{borderColor:selected===k?tint:undefined}}><strong style={{color:tint}}>{icon} {label}</strong><small>{r?effective(r):'Loading'}</small><strong style={{color:tint}}>{r?.discount_type==='percentage'?r.discount_percent+'%':money(r?.discount_cents||0)}</strong></button>;})}</div>
 {msg&&<p className="notice" role="status">{msg}</p>}
 {form&&<form className="card" onSubmit={save}><h2 style={{color:selectedTier[3]}}>{selectedTier[2]} {selectedTier[1]} member benefit</h2>
 <label className="checkline"><input type="checkbox" checked={form.active} disabled={!manage||busy} onChange={e=>change('active',e.target.checked)}/> Enable automatic member discount</label>
 <div className="benefit-grid"><label className="benefit-field">Discount type<select value={form.discount_type} disabled={!manage||busy} onChange={e=>{F(f=>({...f,discount_type:e.target.value,value:'0'}));}}><option value="fixed">Fixed amount ($)</option><option value="percentage">Percentage (%)</option></select></label>
 <label className="benefit-field">Discount {form.discount_type==='fixed'?'($)':'(%)'}<input required type="number" min="0" max={form.discount_type==='fixed'?1000000:100} step=".01" value={form.value} disabled={!manage||busy} onChange={e=>change('value',e.target.value)}/></label>
 <label className="benefit-field">Orders per customer (blank = unlimited)<input type="number" min="1" max="100000" step="1" value={form.limit} disabled={!manage||busy} onChange={e=>change('limit',e.target.value)} placeholder="Unlimited"/></label>
 <label className="benefit-field">Starts (local time; optional)<input type="datetime-local" value={form.start} disabled={!manage||busy} onChange={e=>change('start',e.target.value)}/></label>
 <label className="benefit-field">Ends (local time; optional)<input type="datetime-local" value={form.end} disabled={!manage||busy} onChange={e=>change('end',e.target.value)}/></label></div>
 <p><small>Pending unpaid orders reserve an allowance; cancellation releases it. Paid orders count even if later refunded. Editing a rule keeps usage in the current allowance period.</small></p>
 <label className="checkline"><input type="checkbox" checked={form.reset} disabled={!manage||busy} onChange={e=>change('reset',e.target.checked)}/> Start a new allowance period (reset prior usage for this tier)</label>
 <div className="benefit-preview"><small>Customer checkout preview</small><h3 style={{color:selectedTier[3]}}>{selectedTier[2]} {selectedTier[1]} Member · You saved {form.discount_type==='fixed'?money(Math.round(Number(form.value||0)*100)):form.value+'%'}</h3><small>Actual savings depend on the order subtotal and eligibility.</small></div>
 <button type="submit" disabled={!manage||busy}>{busy?'Saving…':'Save benefit'}</button><button type="button" className="muted" disabled={busy} onClick={()=>load().catch(e=>M(e.message))}>Refresh</button>
 </form>}</main>;
}
