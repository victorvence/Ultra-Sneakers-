-- Owner email channel, opt-in only. No backfill or test sends. Requires already
-- deployed pg_net/pg_cron, and private Vault secrets for verified provider setup:
-- ultra_admin_resend_api_key, ultra_admin_email_from.
begin;
create table store_internal.admin_email_preferences (
 admin_id uuid primary key references auth.users(id) on delete cascade,
 verified_email text not null, orders_enabled boolean not null default false,
 messages_enabled boolean not null default false, updated_at timestamptz not null default now()
);
create table store_internal.admin_email_queue (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null unique references public.store_notifications(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('paid','message')), target_id uuid not null,
 created_at timestamptz not null default now(), attempts integer not null default 0,
 next_attempt timestamptz not null default now(), lease uuid, lease_until timestamptz,
 accepted_at timestamptz, failed_at timestamptz
);
create index admin_email_queue_due on store_internal.admin_email_queue(next_attempt)
 where accepted_at is null and failed_at is null;
alter table store_internal.admin_email_preferences enable row level security;
alter table store_internal.admin_email_queue enable row level security;
revoke all on store_internal.admin_email_preferences,store_internal.admin_email_queue from public,anon,authenticated,service_role;

do $$ begin
 if not exists(select 1 from vault.secrets where name='ultra_admin_email_worker_token') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'ultra_admin_email_worker_token','Dedicated HMAC key for private admin email dispatch');
 end if;
end $$;
create function store_internal.admin_email_provider_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from vault.decrypted_secrets where name='ultra_admin_resend_api_key' and nullif(trim(decrypted_secret),'') is not null)
    and exists(select 1 from vault.decrypted_secrets where name='ultra_admin_email_from' and nullif(trim(decrypted_secret),'') is not null)
$$;
create function store_internal.admin_email_recipient(p_admin uuid,p_kind text) returns text
language sql stable security definer set search_path='' as $$
 select u.email from auth.users u join public.admin_profiles ap on ap.user_id=u.id and ap.role_key='owner'
 join public.admins a on a.user_id=u.id join store_internal.admin_email_preferences p on p.admin_id=u.id and p.verified_email=u.email
 where u.id=p_admin and u.email_confirmed_at is not null and nullif(trim(u.email),'') is not null
 and ((p_kind='paid' and p.orders_enabled) or (p_kind='message' and p.messages_enabled))
$$;
revoke all on function store_internal.admin_email_provider_ready(),store_internal.admin_email_recipient(uuid,text) from public,anon,authenticated,service_role;

create function public.admin_email_alert_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare addr text; p store_internal.admin_email_preferences%rowtype;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select email into addr from auth.users where id=auth.uid() and email_confirmed_at is not null;
 select * into p from store_internal.admin_email_preferences where admin_id=auth.uid();
 return jsonb_build_object('provider_configured',store_internal.admin_email_provider_ready(),'verified_email',addr,
 'orders_enabled',coalesce(p.verified_email=addr and p.orders_enabled,false),
 'messages_enabled',coalesce(p.verified_email=addr and p.messages_enabled,false));
end $$;
create function public.set_admin_email_alert_preferences(p_orders boolean,p_messages boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare addr text;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select email into addr from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if nullif(trim(addr),'') is null then raise exception 'Verify your account email first' using errcode='42501';end if;
 if (coalesce(p_orders,false) or coalesce(p_messages,false)) and not store_internal.admin_email_provider_ready() then
  raise exception 'Email provider is not configured' using errcode='55000';end if;
 insert into store_internal.admin_email_preferences values(auth.uid(),addr,coalesce(p_orders,false),coalesce(p_messages,false),now())
 on conflict(admin_id) do update set verified_email=excluded.verified_email,orders_enabled=excluded.orders_enabled,messages_enabled=excluded.messages_enabled,updated_at=now();
 update store_internal.admin_email_queue set failed_at=now()
 where recipient_id=auth.uid() and accepted_at is null and failed_at is null and (lease_until is null or lease_until<now())
 and ((kind='paid' and not coalesce(p_orders,false)) or (kind='message' and not coalesce(p_messages,false)));
 return public.admin_email_alert_status();
end $$;
revoke all on function public.admin_email_alert_status(),public.set_admin_email_alert_preferences(boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.admin_email_alert_status(),public.set_admin_email_alert_preferences(boolean,boolean) to authenticated;

create function store_internal.admin_email_dispatch() returns void
language plpgsql security definer set search_path='' as $$
declare secret text; stamp text; signed_token text;
begin
 if not store_internal.admin_email_provider_ready() then return;end if;
 select decrypted_secret into secret from vault.decrypted_secrets where name='ultra_admin_email_worker_token';
 if secret is null then return;end if;
 stamp:=floor(extract(epoch from clock_timestamp()))::bigint::text;
 signed_token:=stamp||'.'||encode(extensions.hmac(stamp,secret,'sha256'),'hex');
 perform net.http_post(url:='https://aaxuuvogdxlqpjuumqgr.supabase.co/functions/v1/admin-email',
 headers:=jsonb_build_object('Content-Type','application/json','x-ultra-email-token',signed_token),body:='{}'::jsonb,timeout_milliseconds:=30000);
exception when others then raise log 'Admin email dispatch unavailable';
end $$;
create function store_internal.admin_email_check_token(p_token text) returns void
language plpgsql security definer set search_path='' as $$
declare stamp text; secret text; current_epoch bigint;
begin
 if p_token is null or p_token !~ '^[0-9]{10}[.][a-f0-9]{64}$' then raise exception 'Unauthorized' using errcode='42501';end if;
 stamp:=split_part(p_token,'.',1);current_epoch:=floor(extract(epoch from clock_timestamp()))::bigint;
 if stamp::bigint<current_epoch-120 or stamp::bigint>current_epoch+10 then raise exception 'Unauthorized' using errcode='42501';end if;
 select decrypted_secret into secret from vault.decrypted_secrets where name='ultra_admin_email_worker_token';
 if secret is null or split_part(p_token,'.',2) is distinct from encode(extensions.hmac(stamp,secret,'sha256'),'hex') then
  raise exception 'Unauthorized' using errcode='42501';end if;
end $$;
revoke all on function store_internal.admin_email_dispatch(),store_internal.admin_email_check_token(text) from public,anon,authenticated,service_role;

create function store_internal.admin_email_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; target uuid; event_id uuid; n integer;
begin
 if new.event_key !~ '^(paid|message):[0-9a-f-]{36}$' then return new;end if;
 k:=split_part(new.event_key,':',1);event_id:=split_part(new.event_key,':',2)::uuid;
 if not store_internal.admin_email_provider_ready() or store_internal.admin_email_recipient(new.recipient_id,k) is null then return new;end if;
 if k='paid' and new.title='New paid order' then
  select id into target from public.orders where id=event_id and not is_test and payment_status='paid';
 elsif k='message' and new.title='New customer message' then
  select customer_id into target from public.support_messages where id=event_id and sender_id=customer_id;
 end if;
 if target is null then return new;end if;
 insert into store_internal.admin_email_queue(notification_id,recipient_id,kind,target_id)
 values(new.id,new.recipient_id,k,target) on conflict(notification_id) do nothing;
 get diagnostics n=row_count;
 if n>0 then perform store_internal.admin_email_dispatch();end if;
 return new;
exception when others then raise log 'Admin email enqueue unavailable';return new;
end $$;
revoke all on function store_internal.admin_email_enqueue() from public,anon,authenticated,service_role;
create trigger ultra_admin_email_enqueue after insert on public.store_notifications for each row execute function store_internal.admin_email_enqueue();

-- RPCs accessible only to service_role, plus a valid short-lived HMAC. Neither
-- provider secret nor recipient address ever goes into pg_net or its responses.
create function public.admin_email_worker_claim(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare api_key text; sender text; result jsonb;
begin
 perform store_internal.admin_email_check_token(p_token);
 select decrypted_secret into api_key from vault.decrypted_secrets where name='ultra_admin_resend_api_key';
 select decrypted_secret into sender from vault.decrypted_secrets where name='ultra_admin_email_from';
 if nullif(trim(api_key),'') is null or nullif(trim(sender),'') is null then return jsonb_build_object('jobs','[]'::jsonb);end if;
 update store_internal.admin_email_queue q set failed_at=now()
 where q.accepted_at is null and q.failed_at is null and (q.lease_until is null or q.lease_until<now()) and (
 q.created_at<now()-interval '2 hours' or q.attempts>=3 or store_internal.admin_email_recipient(q.recipient_id,q.kind) is null
 or (q.kind='paid' and not exists(select 1 from public.orders o where o.id=q.target_id and not o.is_test and o.payment_status='paid')));
 with wanted as (
  select q.id from store_internal.admin_email_queue q where q.accepted_at is null and q.failed_at is null and q.next_attempt<=now()
   and (q.lease_until is null or q.lease_until<now()) order by q.created_at limit 20 for update skip locked
 ), claimed as (
  update store_internal.admin_email_queue q set attempts=q.attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'
  from wanted w where q.id=w.id returning q.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease,'kind',kind,'target_id',target_id,
 'recipient',store_internal.admin_email_recipient(recipient_id,kind))),'[]'::jsonb) into result from claimed;
 return jsonb_build_object('api_key',api_key,'sender',sender,'jobs',result);
end $$;
create function public.admin_email_worker_finish(p_token text,p_id uuid,p_lease uuid,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform store_internal.admin_email_check_token(p_token);
 if p_outcome='accepted' then
  update store_internal.admin_email_queue set accepted_at=now(),lease=null,lease_until=null where id=p_id and lease=p_lease and failed_at is null;
 elsif p_outcome='retry' then
  update store_internal.admin_email_queue set next_attempt=now()+make_interval(mins=>attempts*5),lease=null,lease_until=null where id=p_id and lease=p_lease and failed_at is null and accepted_at is null;
 else
  update store_internal.admin_email_queue set failed_at=now(),lease=null,lease_until=null where id=p_id and lease=p_lease and accepted_at is null;
 end if;
end $$;
revoke all on function public.admin_email_worker_claim(text),public.admin_email_worker_finish(text,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.admin_email_worker_claim(text),public.admin_email_worker_finish(text,uuid,uuid,text) to service_role;
create function store_internal.admin_email_tick() returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from store_internal.admin_email_queue where created_at<now()-interval '14 days';
 if exists(select 1 from store_internal.admin_email_queue where accepted_at is null and failed_at is null and next_attempt<=now()
 and (lease_until is null or lease_until<now())) then perform store_internal.admin_email_dispatch();end if;
end $$;
revoke all on function store_internal.admin_email_tick() from public,anon,authenticated,service_role;
select cron.schedule('ultra-admin-email-retry','* * * * *','select store_internal.admin_email_tick();');
commit;
