-- pg_net requests are queued by Supabase's extension owner. Use a short-lived
-- HMAC rather than putting the long-lived vault secret into HTTP headers.
begin;
do $$
declare secret_id uuid;
begin
 select id into secret_id from vault.secrets where name='ultra_admin_push_worker_token';
 perform vault.update_secret(secret_id,encode(extensions.gen_random_bytes(32),'hex'));
end $$;
create or replace function store_internal.push_dispatch() returns void language plpgsql security definer set search_path='' as $$
declare secret text; stamp text; signed_token text;
begin
 select decrypted_secret into secret from vault.decrypted_secrets where name='ultra_admin_push_worker_token';
 if secret is null then return; end if;
 stamp:=floor(extract(epoch from clock_timestamp()))::bigint::text;
 signed_token:=stamp||'.'||encode(extensions.hmac(stamp,secret,'sha256'),'hex');
 perform net.http_post(url:='https://aaxuuvogdxlqpjuumqgr.supabase.co/functions/v1/admin-push',
   headers:=jsonb_build_object('Content-Type','application/json','x-ultra-push-token',signed_token),
   body:='{}'::jsonb, timeout_milliseconds:=30000);
exception when others then raise log 'Admin push dispatch unavailable';
end $$;
create or replace function store_internal.push_check_token(p_token text) returns void language plpgsql security definer set search_path='' as $$
declare stamp text; secret text; current_epoch bigint;
begin
 if p_token is null or p_token !~ '^[0-9]{10}[.][a-f0-9]{64}$' then raise exception 'Unauthorized' using errcode='42501';end if;
 stamp:=split_part(p_token,'.',1);
 current_epoch:=floor(extract(epoch from clock_timestamp()))::bigint;
 if stamp::bigint < current_epoch-120 or stamp::bigint > current_epoch+10 then raise exception 'Unauthorized' using errcode='42501';end if;
 select decrypted_secret into secret from vault.decrypted_secrets where name='ultra_admin_push_worker_token';
 if secret is null or split_part(p_token,'.',2) is distinct from encode(extensions.hmac(stamp,secret,'sha256'),'hex') then
 raise exception 'Unauthorized' using errcode='42501';end if;
end $$;
revoke all on function store_internal.push_dispatch(),store_internal.push_check_token(text) from public,anon,authenticated,service_role;
commit;
