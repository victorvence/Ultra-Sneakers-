'use client';
import {useEffect,useState} from 'react';

const hasPush = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function decodeBase64(key) {
  const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4));
  return Uint8Array.from(raw, char=>char.charCodeAt(0));
}

export async function revokeAdminPushOnLogout(supabase) {
  if(!hasPush())return;
  try {
    const reg=await navigator.serviceWorker.getRegistration('/');
    const sub=await reg?.pushManager.getSubscription();
    if(sub) {
      try { await supabase.rpc('admin_push_unregister',{p_endpoint:sub.endpoint}); } catch {}
      await sub.unsubscribe();
    }
  } catch { /* Browser unavailable. Server worker also checks owner access. */ }
}

export default function AdminPushAlerts({supabase,recipientId}) {
  const [supported,setSupported]=useState(false);
  const [installNeeded,setInstallNeeded]=useState(false);
  const [reg,setReg]=useState(null);
  const [key,setKey]=useState('');
  const [on,setOn]=useState(false);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    let alive=true;
    setOn(false);setBusy(true);setMessage('');setKey('');setReg(null);
    const needsInstall=ios()&&!installed();
    setInstallNeeded(needsInstall);
    const supports=hasPush()&&!needsInstall;
    setSupported(supports);
    if(!supports){setBusy(false);return;}
    (async()=>{
      try {
        const [registration,keyResult]=await Promise.all([
          navigator.serviceWorker.register('/admin-push-sw.js',{scope:'/'}),
          supabase.rpc('admin_push_public_key')
        ]);
        const ready=await navigator.serviceWorker.ready;
        const sub=await ready.pushManager.getSubscription();
        if(!alive)return;
        setReg(registration.active ? registration : ready);
        if(keyResult.error || !keyResult.data) setMessage('Push service is not ready. Reopen this panel to retry.');
        else setKey(keyResult.data);
        if(sub) {
          const {data,error}=await supabase.rpc('admin_push_status',{p_endpoint:sub.endpoint});
          if(alive) setOn(!error&&data===true&&Notification.permission==='granted');
        }
      }catch{if(alive)setMessage('Unable to initialize device alerts. Try again.');}
      finally{if(alive)setBusy(false);}
    })();
    return()=>{alive=false;};
  },[supabase,recipientId]);

  async function enable(){
    if(!reg||!key||busy)return;
    setBusy(true);setMessage('');
    let sub;
    try {
      // iOS requires direct user interaction: request permission before awaiting network.
      const permission=await Notification.requestPermission();
      if(permission!=='granted'){setMessage('Notifications are off. Allow alerts in your device settings.');return;}
      sub=await reg.pushManager.getSubscription();
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeBase64(key)});
      const json=sub.toJSON();
      const {error}=await supabase.rpc('admin_push_register',{p_endpoint:sub.endpoint,p_p256dh:json.keys?.p256dh,p_auth:json.keys?.auth});
      if(error)throw error;
      setOn(true);setMessage('Device alerts enabled.');
    }catch{if(sub){try{await sub.unsubscribe();}catch{}}setOn(false);setMessage('Could not enable device alerts. Try again.');}
    finally{setBusy(false);}
  }
  async function disable(){
    setBusy(true);setMessage('');
    try {
      const sub=await reg?.pushManager.getSubscription();
      if(sub){
        const {error}=await supabase.rpc('admin_push_unregister',{p_endpoint:sub.endpoint});
        if(error)throw error;
        await sub.unsubscribe();
      }
      setOn(false);setMessage('Device alerts disabled.');
    }catch{setMessage('Could not disable alerts. Try again.');}
    finally{setBusy(false);}
  }
  async function test(){
    setBusy(true);setMessage('');
    try {
      const sub=await reg?.pushManager.getSubscription();
      if(!sub)throw Error('No subscription');
      const {error}=await supabase.rpc('admin_push_test',{p_endpoint:sub.endpoint});
      if(error)throw error;
      setMessage('Test queued. Check your notifications.');
    }catch{setMessage('Could not send a test. Wait 30 seconds and retry.');}
    finally{setBusy(false);}
  }
  return <div className="us-notification-item">
    <strong>Device alerts</strong>
    <p>Receive new paid order and message alerts even when the admin app is closed.</p>
    {installNeeded?<p>On iPhone, open this admin site in Safari, tap Share → Add to Home Screen, then open the installed app.</p>:
     !supported?<p>Push notifications are not supported by this browser.</p>:
     <>
       <button type="button" disabled={busy||(!key&&!on)} onClick={on?disable:enable}>{on?'Disable device alerts':'Enable device alerts'}</button>
       {on&&<button type="button" disabled={busy} onClick={test}>Send test</button>}
       {busy&&<small>Checking device…</small>}
     </>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
