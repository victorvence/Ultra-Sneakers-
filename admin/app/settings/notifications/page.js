'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {createClient} from '@supabase/supabase-js';
import AdminPushAlerts from '../../AdminPushAlerts';
import AdminEmailAlerts from '../../AdminEmailAlerts';
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
export default function NotificationSettings(){
 const [recipient,setRecipient]=useState('');
 const [ready,setReady]=useState(false);
 useEffect(()=>{let active=true;db.auth.getUser().then(({data})=>{if(active){setRecipient(data.user?.id||'');setReady(true);}}).catch(()=>{if(active)setReady(true);});return()=>{active=false;};},[]);
 return <main style={{maxWidth:750,margin:'0 auto',padding:20}}>
 <Link href="/settings" style={{color:'#c9d7ef'}}>‹ Back to Settings</Link>
 <h1>Notification Settings</h1>
 <p>Manage how Ultra Sneakers sends you alerts outside the admin panel.</p>
 <section className="card" aria-label="Device notification preferences">
 <h2>Push notifications</h2>
 {!ready?<p>Checking your account…</p>:recipient?<AdminPushAlerts supabase={db} recipientId={recipient}/>:<p>Sign in to manage notifications.</p>}
 </section>
 {ready&&recipient&&<AdminEmailAlerts supabase={db}/>}
 </main>;
}
