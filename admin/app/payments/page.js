
'use client';

import React,{useEffect,useState} from 'react';
import {createClient} from '@supabase/supabase-js';

const db=createClient(
 process.env.NEXT_PUBLIC_SUPABASE_URL,
 process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const money=n=>new Intl.NumberFormat('en-US',{
 style:'currency',
 currency:'USD'
}).format((n||0)/100);

async function all(table,sort){
 let rows=[];
 for(let i=0;;i+=500){
  const {data,error}=await db.from(table)
   .select('*')
   .order(sort,{ascending:false})
   .order('id')
   .range(i,i+499);
  if(error)throw error;
  rows.push(...data);
  if(data.length<500)return rows;
 }
}

export default function Payments(){

 const [orders,O]=useState([]),
 [methods,M]=useState([]),
 [history,H]=useState([]),
 [access,A]=useState(false),
 [busy,B]=useState(true),
 [msg,E]=useState(''),
 [query,Q]=useState(''),
 [filter,F]=useState('all'),
 [selected,S]=useState(''),
 [method,D]=useState(''),
 [reference,R]=useState('');

 async function load(){
  B(true);
  E('');
  try{
   const {data:{user},error}=await db.auth.getUser();

   if(error||!user)
    throw new Error('Sign in from Products first.');

   const a=await db.from('admins')
    .select('user_id')
    .eq('user_id',user.id)
    .maybeSingle();

   if(a.error||!a.data)
    throw new Error('Admin access required.');

   A(true);

   const [o,m,h]=await Promise.all([
    all('orders','created_at'),
    all('payment_methods','display_order'),
    all('payment_transactions','created_at')
   ]);

   O(o);
   M(m.sort((a,b)=>a.display_order-b.display_order));
   H(h);

  }catch(e){
   E(e.message);
  }finally{
   B(false);
  }
 }

 useEffect(()=>{
  load();
 },[]);

 const order=orders.find(o=>o.id===selected);

 async function change(status){

  if(!order||busy)return;

  if(!window.confirm(
   status==='paid'
   ?'Confirm money was received outside this system?'
   :'Confirm the full refund was already sent outside this system?'
  ))return;

  B(true);
  E('');

  try{

   const {error}=await db.rpc(
    'update_order_payment',
    {
     p_order_id:order.id,
     p_payment_status:status,
     p_payment_method:
      status==='refunded'
      ?order.payment_method
      :method,
     p_payment_reference:reference.trim()||null
    }
   );

   if(error)throw error;

   S('');
   R('');
   D('');

   await load();

  }catch(e){
   E(e.message);
   B(false);
  }
 }

 async function toggle(m){

  if(busy)return;

  B(true);

  try{

   const {error}=await db
    .from('payment_methods')
    .update({
     enabled:!m.enabled,
     updated_at:new Date().toISOString()
    })
    .eq('id',m.id);

   if(error)throw error;

   await load();

  }catch(e){
   E(e.message);
   B(false);
  }
 }

 const sum=rows=>rows.reduce(
  (a,o)=>a+(o.total_cents||0),0
 );

 const paid=sum(
  orders.filter(o=>o.payment_status==='paid')
 );

 const refunded=sum(
  orders.filter(o=>o.payment_status==='refunded')
 );

 const pending=sum(
  orders.filter(o=>
   o.payment_status==='unpaid'
   &&o.status!=='cancelled'
  )
 );

 const visible=orders.filter(o=>
  (filter==='all'||o.payment_status===filter)
  &&
  [
   o.order_number,
   o.customer_name,
   o.payment_method,
   o.payment_reference
  ].some(v=>
   String(v||'').toLowerCase()
   .includes(query.toLowerCase())
  )
 );

 return <main className="pay">

 <style>{`

 .pay{
  max-width:1200px;
  margin:auto;
  padding:20px;
  color:#ffffff;
  background:#0b0b0d;
  min-height:100vh;
  font-family:Arial,sans-serif;
  color-scheme:dark;
  box-sizing:border-box;
 }

 .pay h1{
  font-size:28px;
  margin:0;
  color:#ffffff;
 }

 .pay h2{
  font-size:18px;
  color:#ffffff;
 }

 .pay .panel,
 .pay .metric{
  background:#151517;
  border:1px solid #45454b;
  border-radius:14px;
  padding:16px;
  margin:12px 0;
  min-width:0;
 }

 .pay .metrics{
  display:grid;
  grid-template-columns:
   repeat(auto-fit,minmax(145px,1fr));
  gap:10px;
 }

 .pay .metric strong{
  display:block;
  font-size:24px;
  margin-top:8px;
  color:#ffffff;
  overflow-wrap:anywhere;
 }

 .pay button,
 .pay input,
 .pay select{
  font:inherit;
  padding:12px;
  border:1px solid #45454b;
  border-radius:8px;
  margin:4px;
  max-width:100%;
  box-sizing:border-box;
 }

 .pay input,
 .pay select{
  background:#202024;
  color:#ffffff;
 }

 .pay input::placeholder{
  color:#a1a1aa;
 }

 .pay select option{
  background:#202024;
  color:#ffffff;
 }

 .pay button{
  background:#c92532;
  color:#ffffff;
  border:1px solid #c92532;
  font-weight:600;
  cursor:pointer;
 }

 .pay button:hover:not(:disabled){
  background:#a91e29;
 }

 .pay button:disabled{
  opacity:.5;
  cursor:not-allowed;
 }

 .pay .line{
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:8px;
  flex-wrap:wrap;
  border-bottom:1px solid #333337;
  padding:12px 0;
 }

 .pay small{
  color:#b8b8bf;
 }

 .pay .scroll{
  overflow:auto;
 }

 .pay table{
  width:100%;
  border-collapse:collapse;
  white-space:nowrap;
  color:#ffffff;
 }

 .pay td,
 .pay th{
  text-align:left;
  padding:12px;
  border-bottom:1px solid #333337;
 }

 .pay th{
  background:#202024;
  color:#ffffff;
 }

 .pay .error{
  color:#ff727d;
 }

 .pay .controls{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
 }

 .pay a{
  color:#ff727d;
 }

 @media(max-width:600px){

  .pay{
   padding:15px;
  }

  .pay h1{
   font-size:25px;
  }

  .pay .metrics{
   grid-template-columns:
    repeat(2,minmax(0,1fr));
  }

  .pay .metric{
   padding:14px;
  }

  .pay .metric strong{
   font-size:22px;
  }

  .pay .controls input{
   width:100%;
  }

 }

 `}</style>

 <div className="line">

  <div>
   <small>ULTRA SNEAKERS / ADMIN</small>
   <h1>Payments Management</h1>
  </div>

  <button disabled={busy} onClick={load}>
   Refresh
  </button>

 </div>

 <p>
  <small>
   Manual records only. No money is transferred by this dashboard.
  </small>
 </p>

 {msg&&
  <p role="alert" className="error">
   {msg}
  </p>
 }

 {busy&&<p>Loading / saving…</p>}

 {!access?

 <a href="/">Go to sign in</a>

 :<>

 <div className="metrics">

 {[
  ['Total recorded paid',paid+refunded],
  ['Pending payments',pending],
  ['Total refunded',refunded],
  ['Net recorded payments',paid]
 ].map(([label,value])=>

  <div className="metric" key={label}>
   <small>{label}</small>
   <strong>{money(value)}</strong>
  </div>

 )}

 </div>

 <section className="panel">

 <h2>Payment Methods</h2>

 {methods.map(m=>

  <div className="line" key={m.id}>

   <div>
    <strong>{m.name}</strong>
    <br/>
    <small>{m.integration_type}</small>
   </div>

   <button
    disabled={busy}
    onClick={()=>toggle(m)}
   >
    {m.enabled
     ?'Enabled · Disable'
     :'Disabled · Enable'}
   </button>

  </div>

 )}

 </section>

 <section className="panel">

 <h2>Order Payments</h2>

 <div className="controls">

  <input
   placeholder="Search order, customer or reference"
   value={query}
   onChange={e=>Q(e.target.value)}
  />

  <select
   value={filter}
   onChange={e=>F(e.target.value)}
  >
   {['all','unpaid','paid','refunded'].map(v=>
    <option key={v}>{v}</option>
   )}
  </select>

 </div>

 <div className="scroll">

 <table>

  <thead>
   <tr>
    {[
     'Order',
     'Customer',
     'Amount',
     'Method',
     'Status',
     'Action'
    ].map(v=><th key={v}>{v}</th>)}
   </tr>
  </thead>

  <tbody>

   {visible.map(o=>

    <tr key={o.id}>

     <td>{o.order_number}</td>
     <td>{o.customer_name}</td>
     <td>{money(o.total_cents)}</td>
     <td>{o.payment_method||'—'}</td>
     <td>{o.payment_status}</td>

     <td>

      <button
       disabled={
        busy||
        o.payment_status==='refunded'||
        (
         o.status==='cancelled'&&
         o.payment_status==='unpaid'
        )
       }
       onClick={()=>{
        S(o.id);
        D(
         methods.find(m=>
          m.enabled&&
          m.name===o.payment_method
         )?.name||''
        );
        R('');
       }}
      >
       Manage
      </button>

     </td>

    </tr>

   )}

  </tbody>

 </table>

 {!visible.length&&
  <p>No matching orders.</p>
 }

 </div>

 {order&&

 <div className="panel">

  <h2>
   {order.order_number} · {money(order.total_cents)}
  </h2>

  {order.payment_status==='unpaid'&&

   <select
    value={method}
    onChange={e=>D(e.target.value)}
   >

    <option value="">
     Select payment method
    </option>

    {methods.filter(m=>m.enabled).map(m=>
     <option key={m.id}>{m.name}</option>
    )}

   </select>

  }

  <input
   placeholder="External transaction reference"
   value={reference}
   onChange={e=>R(e.target.value)}
  />

  {order.payment_status==='unpaid'&&

   <button
    disabled={busy||!method}
    onClick={()=>change('paid')}
   >
    Record payment
   </button>

  }

  {order.payment_status==='paid'&&

   <button
    disabled={busy}
    onClick={()=>change('refunded')}
   >
    Record full refund
   </button>

  }

  <button
   disabled={busy}
   onClick={()=>S('')}
  >
   Close
  </button>

 </div>

 }

 </section>

 <section className="panel">

 <h2>Transaction History</h2>

 <small>
  Only status changes recorded after the history feature was installed.
 </small>

 <div className="scroll">

 <table>

  <thead>
   <tr>
    {[
     'Date',
     'Order',
     'Type',
     'Amount',
     'Method',
     'Reference'
    ].map(v=><th key={v}>{v}</th>)}
   </tr>
  </thead>

  <tbody>

   {history.map(h=>

    <tr key={h.id}>

     <td>
      {new Date(h.created_at).toLocaleString()}
     </td>

     <td>{h.order_number}</td>
     <td>{h.transaction_type}</td>
     <td>{money(h.amount_cents)}</td>
     <td>{h.payment_method}</td>
     <td>{h.payment_reference||'—'}</td>

    </tr>

   )}

  </tbody>

 </table>

 {!history.length&&
  <p>No transactions recorded yet.</p>
 }

 </div>

 </section>

 </>}

 </main>;
}
