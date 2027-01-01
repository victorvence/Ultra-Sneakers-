-- Ultra Sneakers owner-only Web Push. No historic alerts are backfilled.
-- Private credentials stay in Vault; subscriptions/delivery queue are not API tables.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists store_internal.admin_push_config (
 singleton boolean primary key default true check(singleton),
 vapid_public text
);
insert into store_internal.admin_push_config(singleton) values(true) on conflict do nothing;
do $$ begin
 if not exists(select 1 from vault.secrets where name='ultra_admin_push_worker_token') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'ultra_admin_push_worker_token','Dedicated internal admin push dispatch authentication');
 end if;
end $$;
create table if not exists store_internal.admin_push_devices (
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references auth.users(id) on delete cascade,
 endpoint text not null unique,
 p256dh text not null,
 auth_key text not null,
 created_at timestamptz not null default now()
);
create table if not exists store_internal.admin_push_queue (
 id uuid primary key default gen_random_uuid(),
 device_id uuid not null references store_internal.admin_push_devices(id) on delete cascade,
 notification_id uuid references public.store_notifications(id) on delete cascade,
 kind text not null check(kind in ('message','paid','test')),
 target_path text not null,
 created_at timestamptz not null default now(),
 attempts integer not null default 0,
 next_attempt timestamptz not null default now(),
 lease uuid,
 lease_until timestamptz,
 delivered_at timestamptz,
 failed_at timestamptz,
 unique(device_id,notification_id)
);
create index if not exists admin_push_queue_pending on store_internal.admin_push_queue(next_attempt) where delivered_at is null and failed_at is null;
alter table store_internal.admin_push_config enable row level security;
alter table store_internal.admin_push_devices enable row level security;
alter table store_internal.admin_push_queue enable row level security;
revoke all on store_internal.admin_push_config,store_internal.admin_push_devices,store_internal.admin_push_queue from public,anon,authenticated,service_role;

create or replace function store_internal.push_dispatch() returns void language plpgsql security definer set search_path='' as $$
declare token text;
begin
 select decrypted_secret into token from vault.decrypted_secrets where name='ultra_admin_push_worker_token';
 if token is null then return; end if;
 perform net.http_post(url:='https://aaxuuvogdxlqpjuumqgr.supabase.co/functions/v1/admin-push',
   headers:=jsonb_build_object('Content-Type','application/json','x-ultra-push-token',token),
   body:='{}'::jsonb, timeout_milliseconds:=30000);
exception when others then
 -- A failed external notification must never prevent checkout or chat.
 raise log 'Admin push dispatch unavailable';
end $$;
revoke all on function store_internal.push_dispatch() from public,anon,authenticated,service_role;

create or replace function store_internal.push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text; destination text; n integer; msg_customer uuid;
begin
 if not exists(select 1 from public.admins a join public.admin_profiles p using(user_id) where a.user_id=new.recipient_id and p.role_key='owner') then return new; end if;
 if new.event_key ~ '^message:[0-9a-f-]{36}$' and new.title='New customer message' then
   select customer_id into msg_customer from public.support_messages where id=split_part(new.event_key,':',2)::uuid and sender_id=customer_id;
   if msg_customer is null then return new; end if;
   kind:='message'; destination:='/messages?customer='||msg_customer;
 elsif new.event_key ~ '^paid:[0-9a-f-]{36}$' and new.title='New paid order' then
   if not exists(select 1 from public.orders where id=split_part(new.event_key,':',2)::uuid and is_test=false and payment_status='paid') then return new;end if;
   kind:='paid'; destination:='/orders?order='||split_part(new.event_key,':',2);
 else return new; end if;
 insert into store_internal.admin_push_queue(device_id,notification_id,kind,target_path)
 select d.id,new.id,kind,destination from store_internal.admin_push_devices d where d.recipient_id=new.recipient_id
 on conflict(device_id,notification_id) do nothing;
 get diagnostics n=row_count;
 if n>0 then perform store_internal.push_dispatch(); end if;
 return new;
exception when others then raise log 'Admin push enqueue unavailable'; return new;
end $$;
revoke all on function store_internal.push_enqueue() from public,anon,authenticated,service_role;
drop trigger if exists ultra_admin_push_enqueue on public.store_notifications;
create trigger ultra_admin_push_enqueue after insert on public.store_notifications for each row execute function store_internal.push_enqueue();

-- A narrow authenticated API; only the owner can opt this device into push.
create or replace function public.admin_push_public_key() returns text language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 return (select vapid_public from store_internal.admin_push_config where singleton);
end $$;
create or replace function public.admin_push_register(p_endpoint text,p_p256dh text,p_auth text) returns uuid language plpgsql security definer set search_path='' as $$
declare device uuid;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 -- Only well-known browser push services; no arbitrary URLs or custom ports.
 if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~ '^https://(web[.]push[.]apple[.]com|[a-z0-9-]+[.]push[.]apple[.]com|fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com)/[^[:space:]#]+$'
 or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then
   raise exception 'Invalid push subscription';
 end if;
 if (select count(*) from store_internal.admin_push_devices where recipient_id=auth.uid())>=20 and not exists(select 1 from store_internal.admin_push_devices where endpoint=p_endpoint and recipient_id=auth.uid()) then raise exception 'Device limit reached';end if;
 insert into store_internal.admin_push_devices(recipient_id,endpoint,p256dh,auth_key) values(auth.uid(),p_endpoint,p_p256dh,p_auth)
 on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key
 where store_internal.admin_push_devices.recipient_id=auth.uid()
 returning id into device;
 if device is null then raise exception 'Subscription belongs to another account';end if;
 return device;
end $$;
create or replace function public.admin_push_status(p_endpoint text) returns boolean language sql stable security definer set search_path='' as $$
 select public.is_store_owner() and exists(select 1 from store_internal.admin_push_devices where recipient_id=auth.uid() and endpoint=p_endpoint)
$$;
create or replace function public.admin_push_unregister(p_endpoint text) returns void language sql security definer set search_path='' as $$
 delete from store_internal.admin_push_devices where recipient_id=auth.uid() and endpoint=p_endpoint
$$;
create or replace function public.admin_push_test(p_endpoint text) returns void language plpgsql security definer set search_path='' as $$
declare device uuid;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select id into device from store_internal.admin_push_devices where recipient_id=auth.uid() and endpoint=p_endpoint;
 if device is null then raise exception 'Enable push on this device first';end if;
 if exists(select 1 from store_internal.admin_push_queue where device_id=device and kind='test' and created_at>now()-interval '30 seconds') then raise exception 'Wait 30 seconds before another test';end if;
 insert into store_internal.admin_push_queue(device_id,kind,target_path) values(device,'test','/');
 perform store_internal.push_dispatch();
end $$;
revoke all on function public.admin_push_public_key(),public.admin_push_register(text,text,text),public.admin_push_status(text),public.admin_push_unregister(text),public.admin_push_test(text) from public,anon,authenticated;
grant execute on function public.admin_push_public_key(),public.admin_push_register(text,text,text),public.admin_push_status(text),public.admin_push_unregister(text),public.admin_push_test(text) to authenticated;

-- Only the worker (service role + dedicated token) may fetch secrets and deliveries.
create or replace function store_internal.push_check_token(p_token text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_token is null or length(p_token)<>64 or not exists(select 1 from vault.decrypted_secrets where name='ultra_admin_push_worker_token' and decrypted_secret=p_token) then
 raise exception 'Unauthorized' using errcode='42501';end if;
end $$;
revoke all on function store_internal.push_check_token(text) from public,anon,authenticated,service_role;

create or replace function public.admin_push_worker_config(p_token text,p_public text default null,p_private text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pub text; priv text;
begin
 perform store_internal.push_check_token(p_token);
 select vapid_public into pub from store_internal.admin_push_config where singleton for update;
 if pub is null and p_public ~ '^[A-Za-z0-9_-]{87}$' and p_private ~ '^[A-Za-z0-9_-]{43}$' then
   perform vault.create_secret(p_private,'ultra_admin_push_vapid_private','VAPID signing key for admin push');
   update store_internal.admin_push_config set vapid_public=p_public where singleton; pub:=p_public;
 end if;
 select decrypted_secret into priv from vault.decrypted_secrets where name='ultra_admin_push_vapid_private';
 return jsonb_build_object('publicKey',pub,'privateKey',priv);
end $$;
create or replace function public.admin_push_worker_claim(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform store_internal.push_check_token(p_token);
 -- Recheck owner and subscription at dispatch. Discard expired or already-read alerts.
 update store_internal.admin_push_queue q set failed_at=now()
 where q.delivered_at is null and q.failed_at is null and (q.created_at<now()-interval '1 day' or (q.attempts>=6 and (q.lease_until is null or q.lease_until<now())) or
 not exists(select 1 from store_internal.admin_push_devices d join public.admins a on a.user_id=d.recipient_id join public.admin_profiles p on p.user_id=a.user_id where d.id=q.device_id and p.role_key='owner') or
 (q.notification_id is not null and not exists(select 1 from public.store_notifications n where n.id=q.notification_id and n.read_at is null)));
 with wanted as (
  select q.id from store_internal.admin_push_queue q where q.delivered_at is null and q.failed_at is null and q.next_attempt<=now() and (q.lease_until is null or q.lease_until<now())
  order by q.created_at limit 25 for update skip locked
 ), claimed as (
  update store_internal.admin_push_queue q set attempts=q.attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'
  from wanted w where q.id=w.id returning q.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lease',c.lease,'kind',c.kind,'path',c.target_path,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key)), '[]'::jsonb)
 into result from claimed c join store_internal.admin_push_devices d on d.id=c.device_id;
 return result;
end $$;
create or replace function public.admin_push_worker_finish(p_token text,p_id uuid,p_lease uuid,p_outcome text) returns void language plpgsql security definer set search_path='' as $$
declare d uuid;
begin
 perform store_internal.push_check_token(p_token);
 if p_outcome='gone' then
  select device_id into d from store_internal.admin_push_queue where id=p_id and lease=p_lease and delivered_at is null and failed_at is null;
  delete from store_internal.admin_push_devices where id=d;
 elsif p_outcome='sent' then
  update store_internal.admin_push_queue set delivered_at=now(),lease=null,lease_until=null where id=p_id and lease=p_lease and failed_at is null;
 elsif p_outcome='retry' then
  update store_internal.admin_push_queue set next_attempt=now()+make_interval(secs=>least(3600,30*power(2,attempts)::integer)),lease=null,lease_until=null where id=p_id and lease=p_lease and failed_at is null;
 else update store_internal.admin_push_queue set failed_at=now(),lease=null,lease_until=null where id=p_id and lease=p_lease and delivered_at is null;
 end if;
end $$;
revoke all on function public.admin_push_worker_config(text,text,text), public.admin_push_worker_claim(text),public.admin_push_worker_finish(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_push_worker_config(text,text,text),public.admin_push_worker_claim(text),public.admin_push_worker_finish(text,uuid,uuid,text) to service_role;
create or replace function store_internal.push_tick() returns void language plpgsql security definer set search_path='' as $$
begin
 delete from store_internal.admin_push_queue where created_at<now()-interval '7 days';
 if exists(select 1 from store_internal.admin_push_config where vapid_public is null) or
 exists(select 1 from store_internal.admin_push_queue where delivered_at is null and failed_at is null and next_attempt<=now() and (lease_until is null or lease_until<now()))
 then perform store_internal.push_dispatch();end if;
end $$;
revoke all on function store_internal.push_tick() from public,anon,authenticated,service_role;
select cron.schedule('ultra-admin-push-retry','* * * * *','select store_internal.push_tick();');
commit;
