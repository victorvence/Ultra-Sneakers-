

'use client';

import { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import {createRefreshGate} from './admin-performance.mjs';
import bootsCategoryIcon from './boots-category-icon.mjs';
import { revokeAdminPushOnLogout } from './AdminPushAlerts';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const modules = [
  { icon: '💬', name: 'Customer Messages', path: '/messages', permission: 'messages', ready: true },
  { icon: '🔎', name: 'Special Requests', path: '/special-requests', permission: 'special_requests', ready: true },
  { icon: '🔗', name: 'Shareable Offers', path: '/shareable-offers', permission: 'special_requests', ready: true },
  { icon: '▦', name: 'Dashboard', path: '/dashboard', permission: 'dashboard', ready: true },
  { icon: '📦', name: 'All Products', path: '/', permission: 'products', ready: true },
  { icon: '👟', name: 'Sneakers', path: '/sneakers', permission: 'products', ready: true },
  { icon: '👕', name: 'Clothing', path: '/clothing', permission: 'products', ready: true },
  { icon: '👖', name: 'Pants', path: '/pants', permission: 'products', ready: true },
  { icon: '👜', name: 'Bags', path: '/bags', permission: 'products', ready: true },
  { icon: '🧢', name: 'Caps', path: '/caps', permission: 'products', ready: true },
  { icon: '🩴', name: 'Slides & Slippers', path: '/slides', permission: 'products', ready: true },
  { icon: '👠', name: 'Heels', path: '/heels', permission: 'products', ready: true },
  { image: bootsCategoryIcon, name: 'Boots', path: '/boots', permission: 'products', ready: true },
  { icon: '🧦', name: 'Socks', path: '/socks', permission: 'products', ready: true },
  { icon: '▰', name: 'Belts', path: '/belts', permission: 'products', ready: true },
  { icon: '★', name: 'Reviews Management', path: '/reviews', permission: 'reviews', ready: true },
  { icon: '%', name: 'Sales Tax', path: '/taxes', permission: 'taxes', ready: true },
  { icon: '🛍', name: 'Orders', path: '/orders', permission: 'orders', ready: true },
  { icon: '👥', name: 'Customers', path: '/customers', permission: 'customers', ready: true },
  { icon: '▤', name: 'Inventory', path: '/inventory', permission: 'inventory', ready: true },
  { icon: '💳', name: 'Payments', path: '/payments', permission: 'payments', ready: true },
  { icon: '🚚', name: 'Shipping', path: '/shipping', permission: 'shipping', ready: true },
  { icon: '📊', name: 'Analytics', path: '/analytics', permission: 'analytics', ready: true },
  { icon: '🏅', name: 'Membership Benefits', path: '/membership-benefits', permission: 'coupons', ready: true },
  { icon: '🏷', name: 'Discount Coupons', path: '/coupons', permission: 'coupons', ready: true },
  { icon: '📢', name: 'Advertising & Promotions', path: '/advertisements', permission: 'advertisements', ready: true },
  { icon: '🔐', name: 'Team & Access', path: '/team', ownerOnly: true, ready: true },
  { icon: '⚙', name: 'Settings', path: '/settings', ownerOnly: true, ready: true },
  { icon: '🔔', name: 'Notification Settings', path: '/settings/notifications', ownerOnly: true, ready: true }
];

export default function AdminMenu({children}) {
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [ready,setReady]=useState(false);
  const [signedIn,setSignedIn]=useState(false);
  const [access,setAccess]=useState(null);
  const [signInBusy,setSignInBusy]=useState(false);
  const visibleModules=modules.filter(item=>item.ownerOnly?access?.owner:!!access?.permissions?.[item.permission]);
  const currentModule=modules.find(item=>item.path===pathname);
  const pageAllowed=visibleModules.some(item=>item.path===pathname);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [recipientId,setRecipientId]=useState('');
  const [unreadCount,setUnreadCount]=useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsError, setNotificationsError] = useState('');
  const [messageDetails, setMessageDetails] = useState({});


  useEffect(() => {
    let mounted = true;
    let sequence=0,lastUserId='';
    const gate=createRefreshGate({visible:()=>document.visibilityState!=='hidden'});
    let queuedTimer;
    function clearAccess(){
      setSignedIn(false);setAuthorized(false);setAccess(null);setRecipientId('');setOpen(false);
    }
    async function checkAdmin(force=false) {
      if(!mounted||!gate.begin(force))return;
      const seq=++sequence;
      try{
        const {data,error}=await supabase.auth.getUser();
        if(!mounted || seq!==sequence)return;
        if(error||!data.user){
          lastUserId='';clearAccess();setReady(true);return;
        }
        const user=data.user;
        if(lastUserId&&lastUserId!==user.id){setAuthorized(false);setAccess(null);setRecipientId('');setOpen(false);}
        lastUserId=user.id;
        setSignedIn(true);
        setEmail(user.email||'');
        // The same server-side permissions RPC is still required on every
        // verification. No authorization results are cached across accounts.
        const {data:permissions,error:permissionError}=await supabase.rpc('get_my_admin_access');
        if(!mounted || seq!==sequence)return;
        if(permissionError||!permissions){
          setAccess(null);setAuthorized(false);setRecipientId('');setOpen(false);
          setError('Unable to verify administrative access. Try signing in again.');
        }else{
          setAccess(permissions);
          setAuthorized(!!permissions.owner || Object.keys(permissions.permissions||{}).length>0);
          setRecipientId(user.id);
          setError('');
        }
        setReady(true);
      }catch{
        if(mounted&&seq===sequence){clearAccess();setError('Unable to verify administrative access. Try signing in again.');setReady(true);}
      }finally{
        if(gate.finish()&&mounted)queuedTimer=setTimeout(()=>checkAdmin(true),0);
      }
    }
    const refresh=()=>checkAdmin(false);
    checkAdmin(true);
    const {data:listener}=supabase.auth.onAuthStateChange((event,session)=>{
      if(event==='INITIAL_SESSION')return; // initial server verification is already in flight
      if(event==='SIGNED_OUT'){
        ++sequence;lastUserId='';gate.cancelQueued();clearAccess();setReady(true);return;
      }
      const changed=!!session?.user?.id&&session.user.id!==lastUserId;
      if(changed){++sequence;clearAccess();setReady(false);}
      clearTimeout(queuedTimer);
      queuedTimer=setTimeout(()=>checkAdmin(changed),0);
    });
    const timer=setInterval(refresh,20000);
    const onVisible=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',onVisible);
    return ()=>{mounted=false;clearTimeout(queuedTimer);clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',onVisible);listener.subscription.unsubscribe();};
  }, []);

  useEffect(()=>{
    if(authorized && pathname==='/' && !pageAllowed && visibleModules.length)router.replace(visibleModules[0].path);
  },[authorized,pathname,pageAllowed,visibleModules.map(x=>x.path).join(','),router]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!authorized || !recipientId) {
      setNotifications([]);setUnreadCount(0);
      setNotificationsOpen(false);
      setNotificationsError('');
      setMessageDetails({});
      return;
    }
    let active = true, sequence=0, visible=[];
    const refreshGate=createRefreshGate({visible:()=>document.visibilityState!=='hidden'});
    setNotifications([]);setUnreadCount(0);setMessageDetails({});
    async function refreshNotifications(force=false) {
      if(!active||!refreshGate.begin(force)){if(force)++sequence;return;}
      const current=++sequence;
      try{
      const { data, count, error: loadError } = await supabase
        .from('store_notifications')
        .select('id,event_key,title,body,created_at,read_at',{count:'exact'})
        .eq('recipient_id',recipientId).is('read_at',null)
        .order('created_at', { ascending: false })
        .limit(30);
      if (!active || current!==sequence) return;
      if (loadError) setNotificationsError('Unable to load notifications');
      else {
        visible=data||[];setNotifications(visible);setUnreadCount(count??visible.length);
        setNotificationsError('');
        const ids = [...new Set((data || []).map(n => n.event_key?.match(/^message:([0-9a-f-]{36})$/i)?.[1]).filter(Boolean))];
        if (!ids.length){setMessageDetails({});return;}
        const { data: messages, error: messagesError } = await supabase.from('support_messages')
          .select('id,customer_id,body,attachment_type').in('id', ids);
        if (!active || current!==sequence || messagesError || !messages?.length) return;
        const customerIds = [...new Set(messages.map(message => message.customer_id))];
        const { data: profiles } = await supabase.from('customer_profiles')
          .select('auth_user_id,full_name,email,phone').in('auth_user_id', customerIds);
        if (!active || current!==sequence) return;
        const people = Object.fromEntries((profiles || []).map(profile => [profile.auth_user_id, profile]));
        setMessageDetails(Object.fromEntries(messages.map(message => [message.id, {
          customerId: message.customer_id,
          name: people[message.customer_id]?.full_name || 'Customer',
          email: people[message.customer_id]?.email || '',
          phone: people[message.customer_id]?.phone || '',
          preview: message.body?.trim() || (message.attachment_type ? 'Sent ' + message.attachment_type : 'New message')
        }])));
      }
      }finally{if(refreshGate.finish()&&active)void refreshNotifications(true);}
    }
    refreshNotifications(true);
    const timer = setInterval(()=>refreshNotifications(), 15000);
    const onFocus = () => refreshNotifications();
    const onVisible=()=>{if(document.visibilityState==='visible')onFocus();};
    // Successful writes in the conversation page update the bell immediately,
    // while the refresh reconciles the exact count (even beyond 30 visible alerts).
    const onNotificationsRead = event => {
      const ids=event.detail?.recipientId===recipientId?event.detail.ids:[];
      if(!Array.isArray(ids)||!ids.length)return;
      const readIds=new Set(ids);
      const previous=visible.length;
      visible=visible.filter(item=>!readIds.has(item.id));
      const removed=previous-visible.length;
      setNotifications(visible);
      if(removed)setUnreadCount(count=>Math.max(0,count-removed));
      refreshNotifications(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('ultra:notifications-read',onNotificationsRead);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange',onVisible);
      window.removeEventListener('ultra:notifications-read',onNotificationsRead);
    };
  }, [authorized,recipientId]);

  async function markNotificationRead(id) {
    if(!recipientId)return false;
    const { data, error: updateError } = await supabase
      .from('store_notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('recipient_id',recipientId).eq('id',id).is('read_at',null).select('id');
    if (updateError) { setNotificationsError('Unable to mark notification as read'); return false; }
    const ids=(data||[]).map(row=>row.id);
    // If another tab already read it, remove stale UI and reconcile.
    window.dispatchEvent(new CustomEvent('ultra:notifications-read',{detail:{recipientId,ids:ids.length?ids:[id]}}));
    return true;
  }

  async function openNotification(item,detail) {
    if(!await markNotificationRead(item.id))return;
    setNotificationsOpen(false);
    let customerId=detail?.customerId;
    const messageId=item.event_key?.match(/^message:([0-9a-f-]{36})$/i)?.[1];
    if(!customerId&&messageId&&access?.permissions?.messages){
      const {data}=await supabase.from('support_messages').select('customer_id').eq('id',messageId).maybeSingle();
      customerId=data?.customer_id;
    }
    if(customerId&&(access?.owner||access?.permissions?.messages)){
      if(pathname==='/messages')window.dispatchEvent(new CustomEvent('ultra:open-support-customer',{detail:{customerId}}));
      router.push('/messages?customer='+encodeURIComponent(customerId));
    }else{
      const orderId=item.event_key?.match(/^(?:paid|shipped|delivered|tracking):([0-9a-f-]{36})(?::|$)/i)?.[1];
      if(orderId&&(access?.owner||access?.permissions?.orders))router.push('/orders?order='+encodeURIComponent(orderId));
    }
  }

  async function logout() {
    setError('');

    await revokeAdminPushOnLogout(supabase);
    const { error } = await supabase.auth.signOut();

    if (error) {
      setError(error.message);
      return;
    }

    setAuthorized(false);
    setOpen(false);
    window.location.href = '/';
  }

  async function signIn(e){
    e.preventDefault();setSignInBusy(true);setError('');
    const form=e.currentTarget;const data=new FormData(form);
    try{
      const {error}=await supabase.auth.signInWithPassword({email:String(data.get('email')).trim(),password:String(data.get('password'))});
      if(error)setError(error.message);
    }finally{form.reset();setSignInBusy(false);}
  }
  if(!ready)return <main><p>Loading secure admin access…</p></main>;
  if(!authorized)return <main style={{maxWidth:500,margin:'50px auto',padding:20}}>
    <h1>ULTRA <span style={{color:'#ef2348'}}>SNEAKERS</span></h1>
    {signedIn?<section className="card"><h2>Access unavailable</h2><p>Your account has no enabled administrative permissions. Contact the owner.</p><button onClick={logout}>Sign out</button></section>:
    <form className="card login" onSubmit={signIn}><h2>Administrator Login</h2><label>Email<input name="email" type="email" autoComplete="username" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label><button disabled={signInBusy}>{signInBusy?'Signing in…':'Sign in'}</button></form>}
    {error&&<p role="alert">{error}</p>}
  </main>;


  return (
    <>
      <header className="us-admin-header">
        <button
          type="button"
          className="us-menu-toggle"
          onClick={() => setOpen(true)}
          aria-label="Open admin menu"
          aria-expanded={open}
        >
          ☰
        </button>

        <div className="us-header-brand">
          <img src="/ultra-mark.png?v=crystal" alt="" className="us-brand-icon" width="42" height="42" />
          <div className="us-brand-copy">ULTRA <span>SNEAKERS</span>
            <small>ADMIN CONTROL CENTER</small>
          </div>
        </div>

        <div className="us-notification-area">
          <button type="button" className="us-notification-bell"
            aria-label={unreadCount + ' unread notifications'}
            aria-expanded={notificationsOpen}
            onClick={() => setNotificationsOpen((value) => !value)}>
            🔔{unreadCount > 0 && <span className="us-notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </button>
          {notificationsOpen && (
            <div className="us-notification-panel" role="region" aria-label="Notifications">
              <strong>Notifications</strong>
              {notificationsError && <p role="alert">{notificationsError}</p>}
              {notifications.filter(item => !item.read_at).length === 0 && !notificationsError && <p>No unread notifications.</p>}
              {notifications.filter(item => !item.read_at).map((item) => {
                const messageId = item.event_key?.match(/^message:([0-9a-f-]{36})$/i)?.[1];
                const detail = messageDetails[messageId];
                return (
                <div key={item.id} className={'us-notification-item ' + (!item.read_at ? 'us-notification-unread' : '')}>
                  <button type="button" className="us-notification-open" onClick={()=>openNotification(item,detail)}>
                    <strong>{detail?.name || item.title || 'New message'}</strong>
                    {detail?.email && <small>{detail.email}</small>}
                    {detail?.phone && <small>{detail.phone}</small>}
                    <span className="us-notification-preview">{detail?.preview || item.body || ''}</span>
                    <small>{new Date(item.created_at).toLocaleString()}</small>
                    <span className="us-notification-open-label">{messageId?'Open conversation':'Open notification'} ›</span>
                  </button>
                  <button type="button" onClick={() => markNotificationRead(item.id)}>Mark as read</button>
                </div>
              );})}
            </div>
          )}
        </div>
        <div className="us-admin-indicator">
          <i /> {access?.owner?"OWNER":"STAFF"}
        </div>
      </header>

      {open && (
        <div
          className="us-menu-overlay"
          onClick={() => setOpen(false)}
        />
      )}

      {open && (
        <aside className="us-admin-sidebar">
          <div className="us-sidebar-top">
            <div className="us-sidebar-brand">
              <img src="/ultra-mark.png?v=crystal" alt="" className="us-brand-icon" width="42" height="42" />
              <div className="us-brand-copy">ULTRA <span>SNEAKERS</span></div>
            </div>

            <button
              type="button"
              className="us-close-menu"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              ×
            </button>
          </div>

          <div className="us-admin-profile">
            <img src="/ultra-mark.png?v=crystal" alt="Ultra Sneakers" className="us-avatar" width="46" height="46" />
            <div className="us-profile-info">
              <strong>{access?.role||"Administrator"}</strong>
              <small>{email}</small>
            </div>
          </div>

          <div className="us-section-label">
            MANAGEMENT
          </div>

          <nav className="us-navigation">
            {visibleModules.map((item) => {
              const active = pathname === item.path;

              if (!item.ready) {
                return (
                  <div
                    key={item.name}
                    className="us-nav-item us-disabled"
                    aria-disabled="true"
                  >
                    <span className="us-nav-icon">
                      {item.image ? <img src={item.image} alt="" aria-hidden="true" width="24" height="24" style={{objectFit:'contain',display:'block'}} /> : item.icon}
                    </span>

                    <span className="us-nav-name">
                      {item.name}
                    </span>

                    <small className="us-soon">
                      SOON
                    </small>
                  </div>
                );
              }

              return (
                <Link
                  key={item.name}
                  href={item.path}
                  prefetch={false}
                  onClick={() => setOpen(false)}
                  className={
                    'us-nav-item ' +
                    (active ? 'us-nav-active' : '')
                  }
                >
                  <span className="us-nav-icon">
                    {item.image ? <img src={item.image} alt="" aria-hidden="true" width="24" height="24" style={{objectFit:'contain',display:'block'}} /> : item.icon}
                  </span>

                  <span className="us-nav-name">
                    {item.name}
                  </span>

                  <span>›</span>
                </Link>
              );
            })}
          </nav>

          <div className="us-sidebar-bottom">
            {error && (
              <p className="us-menu-error">
                {error}
              </p>
            )}

            <button
              type="button"
              className="us-logout"
              onClick={logout}
            >
              ↪ Logout
            </button>

            <small>
              ULTRA SNEAKERS © 2026
            </small>

            <small>
              Admin Control Center v1.0
            </small>
          </div>
        </aside>
      )}

      {pageAllowed ? <>
        {currentModule?.permission && access?.permissions?.[currentModule.permission]==='read' && <p role="status" style={{margin:'12px auto',maxWidth:1100,padding:12,border:'1px solid #6d6475',borderRadius:10}}>View-only access. Changes are blocked by the server.</p>}
        {pathname==='/settings' && access?.owner && <div style={{maxWidth:1100,margin:'16px auto 0',padding:'0 20px'}}><Link href='/settings/notifications' style={{display:'block',border:'1px solid #62718b',borderRadius:12,padding:'14px 16px',background:'#1f2d44',color:'#fff',fontWeight:700,textDecoration:'none'}}>🔔 Notification Settings ›</Link></div>}
        {children}
      </> : <main><section className="card"><h2>Access restricted</h2><p>You do not have permission to open this module.</p>{visibleModules[0]&&<Link href={visibleModules[0].path}>Go to {visibleModules[0].name}</Link>}</section></main>}
      <style jsx global>{`
        .us-admin-header,
        .us-admin-sidebar,
        .us-admin-sidebar *,
        .us-admin-header * {
          box-sizing: border-box;
        }

        .us-admin-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 14px 16px;
          background: #111114;
          border-bottom: 1px solid #303036;
          color: #ffffff;
          position: sticky;
          top: 0;
          z-index: 1000;
          font-family: Arial, sans-serif;
        }

        .us-notification-area { position: relative; flex-shrink: 0; }
        .us-notification-bell { position: relative; background: #242429; border: 1px solid #38383e; border-radius: 10px; color: white; min-width: 44px; height: 44px; cursor: pointer; font-size: 19px; }
        .us-notification-count { position: absolute; top: -6px; right: -6px; background: #ef2348; color: white; border-radius: 20px; min-width: 19px; padding: 2px 4px; font: bold 11px Arial,sans-serif; }
        .us-notification-panel { position: absolute; right: 0; top: 50px; width: min(340px, 90vw); max-height: 65vh; overflow-y: auto; background: #17171c; border: 1px solid #38383e; border-radius: 12px; padding: 14px; z-index: 1100; box-shadow: 0 12px 30px #0008; }
        .us-notification-panel > strong { display: block; margin-bottom: 12px; }
        .us-notification-item { padding: 10px 0; border-top: 1px solid #38383e; font-size: 12px; overflow-wrap: anywhere; }
        .us-notification-item p { margin: 5px 0; color: #ccc; }
        .us-notification-item small { display: block; color: #999; }
        .us-notification-item button { margin-top: 8px; border: 1px solid #ef2348; border-radius: 7px; background: transparent; color: #ff6a86; padding: 5px 8px; cursor: pointer; }
        .us-notification-item button.us-notification-open { display:block;width:100%;text-align:left;border:0;background:transparent;color:inherit;padding:0;margin:0;font:inherit; }
        .us-notification-preview { display:block;margin:5px 0;color:#ccc;white-space:pre-wrap; }
        .us-notification-open-label { display:block;color:#ff8ca4;font-weight:700;margin-top:6px; }
        .us-notification-unread { border-left: 3px solid #ef2348; padding-left: 8px; }
        .us-menu-toggle {
          background: #242429;
          color: white;
          border: 1px solid #38383e;
          border-radius: 10px;
          width: 44px;
          height: 44px;
          padding: 0;
          flex-shrink: 0;
          font-size: 24px;
          cursor: pointer;
        }

        .us-brand-icon {
          width: 42px;
          height: 42px;
          object-fit: contain;
          background: #100208;
          border-radius: 11px;
          flex-shrink: 0;
        }

        .us-header-brand, .us-sidebar-brand {
          display: flex;
          align-items: center;
          gap: 9px;
          min-width: 0;
        }

        .us-brand-copy {
          min-width: 0;
          line-height: 1.1;
        }

        .us-header-brand {
          font-size: 19px;
          font-weight: 900;
          letter-spacing: 1px;
          flex: 1;
        }

        .us-header-brand span,
        .us-sidebar-brand span {
          color: #ef2348;
        }

        .us-header-brand small {
          display: block;
          color: #929299;
          font-size: 9px;
          letter-spacing: 1.5px;
          margin-top: 5px;
        }

        .us-admin-indicator {
          font-size: 10px;
          color: #b7b7bf;
          display: flex;
          align-items: center;
          gap: 5px;
        }

        .us-admin-indicator i {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #22c55e;
        }

        .us-menu-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.72);
          backdrop-filter: blur(4px);
          z-index: 9998;
        }

        .us-admin-sidebar {
          position: fixed;
          top: 0;
          left: 0;
          bottom: 0;
          width: 320px;
          max-width: 88vw;
          background: #141417;
          color: #ffffff;
          border-right: 1px solid #303036;
          z-index: 9999;
          display: flex;
          flex-direction: column;
          overflow-y: auto;
          font-family: Arial, sans-serif;
          padding-top: env(safe-area-inset-top);
          padding-bottom: env(safe-area-inset-bottom);
        }

        .us-sidebar-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 24px 18px;
          border-bottom: 1px solid #303036;
        }

        .us-sidebar-brand {
          font-size: 20px;
          font-weight: 900;
          letter-spacing: 1px;
        }

        .us-close-menu {
          border: none;
          background: #29292e;
          color: white;
          border-radius: 8px;
          width: 34px;
          height: 34px;
          padding: 0;
          font-size: 26px;
          cursor: pointer;
        }

        .us-admin-profile {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 22px 18px;
        }

        .us-avatar {
          width: 46px;
          height: 46px;
          flex-shrink: 0;
          background: #100208;
          border-radius: 14px;
          object-fit: contain;
        }

        .us-profile-info {
          min-width: 0;
        }

        .us-profile-info strong {
          font-size: 15px;
        }

        .us-profile-info small {
          display: block;
          color: #96969e;
          font-size: 11px;
          margin-top: 5px;
          overflow-wrap: anywhere;
        }

        .us-section-label {
          color: #818189;
          font-size: 10px;
          letter-spacing: 2px;
          padding: 10px 20px;
        }

        .us-navigation {
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 8px 12px;
        }

        .us-nav-item {
          display: flex;
          align-items: center;
          gap: 13px;
          min-height: 48px;
          padding: 12px;
          color: #e1e1e5;
          border-radius: 9px;
          text-decoration: none;
          font-size: 14px;
          border: 1px solid transparent;
        }

        .us-nav-item:hover {
          background: #242429;
        }

        .us-nav-active {
          background: #32131d;
          border-color: #692033;
          color: #ff365e;
          font-weight: 700;
        }

        .us-nav-icon {
          font-size: 19px;
          width: 24px;
          text-align: center;
          flex-shrink: 0;
        }

        .us-nav-name {
          flex: 1;
        }

        .us-disabled {
          color: #96969e;
          cursor: default;
        }

        .us-soon {
          font-size: 8px;
          color: #aaaab1;
          background: #29292f;
          padding: 5px 7px;
          border-radius: 5px;
          letter-spacing: 1px;
        }

        .us-sidebar-bottom {
          margin-top: auto;
          padding: 20px;
          border-top: 1px solid #303036;
        }

        .us-logout {
          width: 100%;
          padding: 13px;
          border-radius: 9px;
          border: 1px solid #692033;
          background: #32131d;
          color: #ff365e;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          margin-bottom: 18px;
        }

        .us-sidebar-bottom small {
          display: block;
          text-align: center;
          color: #777780;
          font-size: 10px;
          margin-top: 5px;
        }

        .us-menu-error {
          color: #ff365e;
          font-size: 12px;
        }

        @media (max-width: 400px) {
          .us-header-brand {
            font-size: 16px;
          }

          .us-admin-indicator {
            display: none;
          }
        }
      `}</style>
    </>
  );
}

