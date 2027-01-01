

'use client';

import { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const modules = [
  { icon: '💬', name: 'Customer Messages', path: '/messages', ready: true },
  { icon: '🔎', name: 'Special Requests', path: '/special-requests', ready: true },
  { icon: '▦', name: 'Dashboard', path: '/dashboard', ready: true },
  { icon: '📦', name: 'Products', path: '/', ready: true },
  { icon: '👕', name: 'Clothing', path: '/clothing', ready: true },
  { icon: '★', name: 'Reviews Management', path: '/reviews', ready: true },
  { icon: '%', name: 'Sales Tax', path: '/taxes', ready: true },
  { icon: '🛍', name: 'Orders', path: '/orders', ready: true },
  { icon: '👥', name: 'Customers', path: '/customers', ready: true },
  { icon: '▤', name: 'Inventory', path: '/inventory', ready: true },
  { icon: '💳', name: 'Payments', path: '/payments', ready: true },
  { icon: '🚚', name: 'Shipping', path: '/shipping', ready: true },
  { icon: '📊', name: 'Analytics', path: '/analytics', ready: true },
  { icon: '🏷', name: 'Discount Coupons', path: '/coupons', ready: true },
  { icon: '📢', name: 'Advertising & Promotions', path: '/advertisements', ready: true },
  { icon: '⚙', name: 'Settings', path: '/settings', ready: true }
];

export default function AdminMenu() {
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsError, setNotificationsError] = useState('');
  const [messageDetails, setMessageDetails] = useState({});


  useEffect(() => {
    let mounted = true;

    async function checkAdmin() {
      const { data, error } = await supabase.auth.getUser();

      if (!mounted) return;

      if (error || !data.user) {
        setAuthorized(false);
        setOpen(false);
        return;
      }

      const { data: admin, error: adminError } = await supabase
        .from('admins')
        .select('user_id')
        .eq('user_id', data.user.id)
        .maybeSingle();

      if (!mounted) return;

      if (adminError || !admin) {
        setAuthorized(false);
        setOpen(false);
        return;
      }

      setEmail(data.user.email || '');
      setAuthorized(true);
    }

    checkAdmin();

    const { data: listener } =
      supabase.auth.onAuthStateChange(() => {
        setAuthorized(false);
        setTimeout(checkAdmin, 0);
      });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!authorized || !open) return;
    modules.filter(item => item.ready).forEach(item => router.prefetch(item.path));
  }, [authorized, open, router]);

  useEffect(() => {
    if (!authorized) {
      setNotifications([]);
      setNotificationsOpen(false);
      setNotificationsError('');
      setMessageDetails({});
      return;
    }
    let active = true;
    async function refreshNotifications() {
      const { data, error: loadError } = await supabase
        .from('store_notifications')
        .select('id,event_key,title,body,created_at,read_at')
        .order('created_at', { ascending: false })
        .limit(30);
      if (!active) return;
      if (loadError) setNotificationsError('Unable to load notifications');
      else {
        setNotifications(data || []);
        setNotificationsError('');
        const ids = [...new Set((data || []).map(n => n.event_key?.match(/^message:([0-9a-f-]{36})$/i)?.[1]).filter(Boolean))];
        if (!ids.length) return;
        const { data: messages, error: messagesError } = await supabase.from('support_messages')
          .select('id,customer_id,body,attachment_type').in('id', ids);
        if (!active || messagesError || !messages?.length) return;
        const customerIds = [...new Set(messages.map(message => message.customer_id))];
        const { data: profiles } = await supabase.from('customer_profiles')
          .select('auth_user_id,full_name,email,phone').in('auth_user_id', customerIds);
        if (!active) return;
        const people = Object.fromEntries((profiles || []).map(profile => [profile.auth_user_id, profile]));
        setMessageDetails(Object.fromEntries(messages.map(message => [message.id, {
          customerId: message.customer_id,
          name: people[message.customer_id]?.full_name || 'Customer',
          email: people[message.customer_id]?.email || '',
          phone: people[message.customer_id]?.phone || '',
          preview: message.body?.trim() || (message.attachment_type ? 'Sent ' + message.attachment_type : 'New message')
        }])));
      }
    }
    refreshNotifications();
    const timer = setInterval(refreshNotifications, 15000);
    const onFocus = () => refreshNotifications();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [authorized]);

  async function markNotificationRead(id) {
    const { error: updateError } = await supabase
      .from('store_notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id);
    if (updateError) { setNotificationsError('Unable to mark notification as read'); return; }
    if (!updateError) {
      setNotifications((items) => items.filter((item) => item.id !== id));
    }
  }

  const unreadCount = notifications.filter((item) => !item.read_at).length;

  async function logout() {
    setError('');

    const { error } = await supabase.auth.signOut();

    if (error) {
      setError(error.message);
      return;
    }

    setAuthorized(false);
    setOpen(false);
    window.location.href = '/';
  }

  if (!authorized) return null;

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
                  <strong>{detail?.name || item.title || 'New message'}</strong>
                  {detail?.email && <small>{detail.email}</small>}
                  {detail?.phone && <small>{detail.phone}</small>}
                  <p>{detail?.preview || item.body || ''}</p>
                  {detail?.customerId && <Link href={'/messages?customer=' + encodeURIComponent(detail.customerId)} onClick={() => setNotificationsOpen(false)}>Open conversation</Link>}
                  <small>{new Date(item.created_at).toLocaleString()}</small>
                  {!item.read_at && <button type="button" onClick={() => markNotificationRead(item.id)}>Mark as read</button>}
                </div>
              );})}
            </div>
          )}
        </div>
        <div className="us-admin-indicator">
          <i /> ADMIN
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
              <strong>Administrator</strong>
              <small>{email}</small>
            </div>
          </div>

          <div className="us-section-label">
            MANAGEMENT
          </div>

          <nav className="us-navigation">
            {modules.map((item) => {
              const active = pathname === item.path;

              if (!item.ready) {
                return (
                  <div
                    key={item.name}
                    className="us-nav-item us-disabled"
                    aria-disabled="true"
                  >
                    <span className="us-nav-icon">
                      {item.icon}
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
                  prefetch={true}
                  onClick={() => setOpen(false)}
                  className={
                    'us-nav-item ' +
                    (active ? 'us-nav-active' : '')
                  }
                >
                  <span className="us-nav-icon">
                    {item.icon}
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

