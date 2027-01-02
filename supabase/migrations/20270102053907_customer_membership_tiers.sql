-- A tier is display-only. Existing VIP profiles remain VIP and old clients using is_vip stay compatible.
alter table public.customer_profiles add column if not exists customer_tier text;
alter table public.customer_profiles add constraint customer_profiles_tier_check check (customer_tier is null or customer_tier in ('standard','bronze','silver','gold','premium','vip'));
create or replace function public.sync_customer_tier_legacy() returns trigger
language plpgsql set search_path='' as $$
begin
  if TG_OP='INSERT' then
    if NEW.customer_tier is null then NEW.customer_tier := case when NEW.is_vip then 'vip' else 'standard' end; end if;
  elsif NEW.customer_tier is not distinct from OLD.customer_tier and NEW.is_vip is distinct from OLD.is_vip then
    NEW.customer_tier := case when NEW.is_vip then 'vip' else 'standard' end;
  end if;
  NEW.is_vip := coalesce(NEW.customer_tier,case when NEW.is_vip then 'vip' else 'standard' end)='vip';
  return NEW;
end; $$;
revoke all on function public.sync_customer_tier_legacy() from public, anon, authenticated;
create trigger sync_customer_tier_legacy before insert or update of customer_tier,is_vip on public.customer_profiles for each row execute function public.sync_customer_tier_legacy();
create or replace function public.get_my_customer_tier() returns text
language sql stable security definer set search_path='' as $$
select case when auth.uid() is null then null else coalesce(
 (select coalesce(p.customer_tier,case when p.is_vip then 'vip' else 'standard' end)
  from public.customer_profiles p where p.auth_user_id=auth.uid()), 'standard') end;
$$;
revoke all on function public.get_my_customer_tier() from public, anon;
grant execute on function public.get_my_customer_tier() to authenticated;
create or replace function public.search_customer_directory(p_search text default '',p_tier text default 'all') returns setof public.customer_profiles
language sql stable security invoker set search_path='' as $$
select p.* from public.customer_profiles p
where public.has_admin_access('customers',false)
 and (coalesce(p_tier,'all')='all' or coalesce(p.customer_tier,case when p.is_vip then 'vip' else 'standard' end)=p_tier)
 and (nullif(btrim(p_search),'') is null or position(lower(left(btrim(p_search),200)) in lower(coalesce(p.full_name,'')))>0
   or position(lower(left(btrim(p_search),200)) in lower(coalesce(p.email,'')))>0
   or position(lower(left(btrim(p_search),200)) in lower(coalesce(p.phone,'')))>0)
order by p.created_at desc,p.id desc;
$$;
revoke all on function public.search_customer_directory(text,text) from public, anon;
grant execute on function public.search_customer_directory(text,text) to authenticated;
create index if not exists customer_profiles_created_idx on public.customer_profiles(created_at desc,id desc);
