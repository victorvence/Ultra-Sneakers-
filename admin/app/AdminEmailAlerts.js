'use client';
import {useEffect,useState} from 'react';
export default function AdminEmailAlerts({supabase:db}){
 const [config,setConfig]=useState(null),[providerChoice,setProviderChoice]=useState('resend'),[draft,setDraft]=useState({orders_enabled:false,messages_enabled:false}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 function apply(value){setConfig(value);setProviderChoice(value?.provider||'resend');setDraft({orders_enabled:!!value?.orders_enabled,messages_enabled:!!value?.messages_enabled});}
 async function refresh(){
  setBusy(true);setError('');setNotice('');
  try{const {data,error}=await db.rpc('admin_email_alert_status');if(error)throw error;apply(data);}
  catch{setConfig(null);setError('Email settings are not available yet.');}finally{setBusy(false);}
 }
 useEffect(()=>{refresh();},[]);
 async function save(){
  setBusy(true);setError('');setNotice('');
  try{const {data,error}=await db.rpc('set_admin_email_alert_preferences',{p_orders:draft.orders_enabled,p_messages:draft.messages_enabled});if(error)throw error;apply(data);setNotice('Email alert preferences saved.');}
  catch(e){setError(e.message||'Unable to save email preferences.');}finally{setBusy(false);}
 }
 async function selectProvider(){
  setBusy(true);setError('');setNotice('');
  try{const {data,error}=await db.rpc('set_admin_email_provider',{p_provider:providerChoice});if(error)throw error;apply(data);setNotice('Provider selected. Re-enable the desired alert categories after setup.');}
  catch(e){setError(e.message||'Unable to select provider.');}finally{setBusy(false);}
 }
 const enabled=!!config?.provider_configured&&!!config?.verified_email;
 const dirty=!!config&&(draft.orders_enabled!==!!config.orders_enabled||draft.messages_enabled!==!!config.messages_enabled);
 return <section className="card" aria-label="Email alerts" style={{padding:18,border:'1px solid #ffffff25',borderRadius:16,background:'#17171b',margin:'16px 0'}}>
  <h2 style={{marginTop:0}}>Email alerts</h2>
  <p>Receive new paid order and customer message alerts at your verified administrator account email. Emails include a secure panel link, not customer message contents or payment details.</p>
  {config&&<><label style={{display:'block',margin:'12px 0'}}>Email provider <select value={providerChoice} disabled={busy} onChange={e=>setProviderChoice(e.target.value)}><option value="brevo">Brevo (verify your sender email)</option><option value="resend">Resend (verified domain)</option></select></label>
  <button type="button" disabled={busy||providerChoice===(config.provider||'resend')} onClick={selectProvider}>Choose provider</button>
  <p><strong>Active provider:</strong> {config.provider==='brevo'?'Brevo':'Resend'}</p>
  <p><strong>Status:</strong> {config.provider_configured?'Provider configured':'Email provider setup required'}</p><p><strong>Recipient:</strong> {config.verified_email||'Account email not verified'}</p>
  {!config.provider_configured&&<p role="status" style={{color:'#ffd397'}}>Email delivery is not active. {config.provider==='brevo'?'Verify your sender email in Brevo and securely connect its API key before enabling these alerts.':'Verify your sending domain in Resend and securely connect its API key before enabling these alerts.'}</p>}
  <label style={{display:'block',margin:'12px 0'}}><input type="checkbox" disabled={busy||(!enabled&&!draft.orders_enabled)} checked={draft.orders_enabled} onChange={e=>setDraft(v=>({...v,orders_enabled:e.target.checked}))}/> New paid orders</label>
  <label style={{display:'block',margin:'12px 0'}}><input type="checkbox" disabled={busy||(!enabled&&!draft.messages_enabled)} checked={draft.messages_enabled} onChange={e=>setDraft(v=>({...v,messages_enabled:e.target.checked}))}/> New customer messages</label>
  <button type="button" disabled={busy||!dirty||(!enabled&&(draft.orders_enabled||draft.messages_enabled))} onClick={save}>Save email preferences</button></>}
  <button type="button" disabled={busy} onClick={refresh} style={{marginLeft:8}}>Refresh email status</button>
  {!!error&&<p role="alert" style={{color:'#ff9cae'}}>{error}</p>}{!!notice&&<p role="status">{notice}</p>}
 </section>;
}
