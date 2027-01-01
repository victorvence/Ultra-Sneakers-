-- Alternative transactional email provider. One active provider at a time;
-- existing jobs retain the provider that received the event and are never rerouted.
begin;
create table store_internal.admin_email_provider_config(
 singleton boolean primary key default true check(singleton),
 provider text not null check(provider in ('resend','brevo')),
 updated_at timestamptz not null default now()
);
insert into store_internal.admin_email_provider_config(singleton,provider) values(true,'resend');
alter table store_internal.admin_email_provider_config enable row level security;
revoke all on store_internal.admin_email_provider_config from public,anon,authenticated,service_role;
alter table store_internal.admin_email_queue add column provider text not null default 'resend' check(provider in ('resend','brevo'));

create function store_internal.admin_email_provider_name() returns text
language sql stable security definer set search_path='' as $$
 select provider from store_internal.admin_email_provider_config where singleton
$$;
create function store_internal.admin_email_provider_is_ready(p_provider text) returns boolean
language sql stable security definer set search_path='' as $$
 select case p_provider
 when 'brevo' then exists(select 1 from vault.decrypted_secrets where name='ultra_admin_brevo_api_key' and nullif(trim(decrypted_secret),'') is not null)
  and exists(select 1 from vault.decrypted_secrets where name='ultra_admin_brevo_sender_email' and decrypted_secret ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$')
 when 'resend' then exists(select 1 from vault.decrypted_secrets where name='ultra_admin_resend_api_key' and nullif(trim(decrypted_secret),'') is not null)
  and exists(select 1 from vault.decrypted_secrets where name='ultra_admin_email_from' and nullif(trim(decrypted_secret),'') is not null)
 else false end
$$;
create or replace function store_internal.admin_email_provider_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select store_internal.admin_email_provider_is_ready(store_internal.admin_email_provider_name())
$$;
revoke all on function store_internal.admin_email_provider_name(),store_internal.admin_email_provider_is_ready(text),store_internal.admin_email_provider_ready() from public,anon,authenticated,service_role;

create or replace function public.admin_email_alert_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare addr text; p store_internal.admin_email_preferences%rowtype;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select email into addr from auth.users where id=auth.uid() and email_confirmed_at is not null;
 select * into p from store_internal.admin_email_preferences where admin_id=auth.uid();
 return jsonb_build_object('provider',store_internal.admin_email_provider_name(),'provider_configured',store_internal.admin_email_provider_ready(),'verified_email',addr,
 'orders_enabled',coalesce(p.verified_email=addr and p.orders_enabled,false),
 'messages_enabled',coalesce(p.verified_email=addr and p.messages_enabled,false));
end $$;

create function public.set_admin_email_provider(p_provider text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old_provider text;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if p_provider not in ('resend','brevo') or p_provider is null then raise exception 'Invalid provider';end if;
 select provider into old_provider from store_internal.admin_email_provider_config where singleton for update;
 if old_provider is distinct from p_provider then
  update store_internal.admin_email_provider_config set provider=p_provider,updated_at=now() where singleton;
  -- Explicit re-opt-in required for a different provider. Cancel old jobs
  -- rather than rerouting them; a send already handed to a provider cannot be recalled.
  update store_internal.admin_email_preferences set orders_enabled=false,messages_enabled=false,updated_at=now();
  update store_internal.admin_email_queue set failed_at=now() where accepted_at is null and failed_at is null and (lease_until is null or lease_until<now());
 end if;
 return public.admin_email_alert_status();
end $$;
revoke all on function public.set_admin_email_provider(text) from public,anon,authenticated,service_role;
grant execute on function public.set_admin_email_provider(text) to authenticated;

create or replace function store_internal.admin_email_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; target uuid; event_id uuid; n integer; active_provider text;
begin
 if new.event_key !~ '^(paid|message):[0-9a-f-]{36}$' then return new;end if;
 k:=split_part(new.event_key,':',1);event_id:=split_part(new.event_key,':',2)::uuid;
 active_provider:=store_internal.admin_email_provider_name();
 if not store_internal.admin_email_provider_is_ready(active_provider) or store_internal.admin_email_recipient(new.recipient_id,k) is null then return new;end if;
 if k='paid' and new.title='New paid order' then
  select id into target from public.orders where id=event_id and not is_test and payment_status='paid';
 elsif k='message' and new.title='New customer message' then
  select customer_id into target from public.support_messages where id=event_id and sender_id=customer_id;
 end if;
 if target is null then return new;end if;
 insert into store_internal.admin_email_queue(notification_id,recipient_id,kind,target_id,provider)
 values(new.id,new.recipient_id,k,target,active_provider) on conflict(notification_id) do nothing;
 get diagnostics n=row_count;
 if n>0 then perform store_internal.admin_email_dispatch();end if;
 return new;
exception when others then raise log 'Admin email enqueue unavailable';return new;
end $$;

create or replace function public.admin_email_worker_claim(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare api_key text; sender text; result jsonb; active_provider text;
begin
 perform store_internal.admin_email_check_token(p_token);
 active_provider:=store_internal.admin_email_provider_name();
 if not store_internal.admin_email_provider_is_ready(active_provider) then return jsonb_build_object('jobs','[]'::jsonb);end if;
 select decrypted_secret into api_key from vault.decrypted_secrets where name=case active_provider when 'brevo' then 'ultra_admin_brevo_api_key' else 'ultra_admin_resend_api_key' end;
 select decrypted_secret into sender from vault.decrypted_secrets where name=case active_provider when 'brevo' then 'ultra_admin_brevo_sender_email' else 'ultra_admin_email_from' end;
 if nullif(trim(api_key),'') is null or nullif(trim(sender),'') is null then return jsonb_build_object('jobs','[]'::jsonb);end if;
 update store_internal.admin_email_queue q set failed_at=now()
 where q.accepted_at is null and q.failed_at is null and (q.lease_until is null or q.lease_until<now()) and (
 q.provider<>active_provider or q.created_at<now()-case q.provider when 'brevo' then interval '12 minutes' else interval '2 hours' end or q.attempts>=3 or store_internal.admin_email_recipient(q.recipient_id,q.kind) is null
 or (q.kind='paid' and not exists(select 1 from public.orders o where o.id=q.target_id and not o.is_test and o.payment_status='paid')));
 with wanted as (
  select q.id from store_internal.admin_email_queue q where q.accepted_at is null and q.failed_at is null and q.provider=active_provider and q.next_attempt<=now()
   and (q.lease_until is null or q.lease_until<now()) order by q.created_at limit 20 for update skip locked
 ), claimed as (
  update store_internal.admin_email_queue q set attempts=q.attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'
  from wanted w where q.id=w.id returning q.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease,'kind',kind,'target_id',target_id,
 'recipient',store_internal.admin_email_recipient(recipient_id,kind))),'[]'::jsonb) into result from claimed;
 return jsonb_build_object('provider',active_provider,'api_key',api_key,'sender',sender,'jobs',result);
end $$;

create or replace function public.admin_email_worker_finish(p_token text,p_id uuid,p_lease uuid,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform store_internal.admin_email_check_token(p_token);
 if p_outcome='accepted' then
  update store_internal.admin_email_queue set accepted_at=now(),lease=null,lease_until=null where id=p_id and lease=p_lease and failed_at is null;
 elsif p_outcome='retry' then
  update store_internal.admin_email_queue set next_attempt=now()+make_interval(mins=>attempts*case provider when 'brevo' then 2 else 5 end),lease=null,lease_until=null where id=p_id and lease=p_lease and failed_at is null and accepted_at is null;
 else
  update store_internal.admin_email_queue set failed_at=now(),lease=null,lease_until=null where id=p_id and lease=p_lease and accepted_at is null;
 end if;
end $$;
commit;
