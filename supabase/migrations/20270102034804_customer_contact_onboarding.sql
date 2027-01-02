-- A customer may save only their own basic contact details; CRM flags stay administrative.
create or replace function public.save_my_customer_contact(p_full_name text, p_phone text, p_source text default 'website')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(v_phone, '[^0-9]', '', 'g');
  v_email text;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode='42501'; end if;
  if length(v_name) < 2 or length(v_name) > 120 or length(v_phone)>40 or v_phone !~ '^[+0-9(). -]+$' or length(v_digits) not between 7 and 15 then
    raise exception 'Enter your full name and a valid phone number' using errcode='22023';
  end if;
  if p_source is null or p_source not in ('website','ios','android') then raise exception 'Invalid source' using errcode='22023'; end if;
  select email into v_email from auth.users where id=v_uid and deleted_at is null and not coalesce(is_anonymous,false);
  if not found then raise exception 'Account unavailable' using errcode='42501'; end if;
  insert into public.customers(id,full_name,phone) values(v_uid,v_name,v_phone)
  on conflict(id) do update set full_name=excluded.full_name,phone=excluded.phone;
  insert into public.customer_profiles(auth_user_id,full_name,email,phone,source)
  values(v_uid,v_name,v_email,v_phone,p_source)
  on conflict(auth_user_id) do update set full_name=excluded.full_name,phone=excluded.phone,email=excluded.email,updated_at=now();
end;
$$;
revoke all on function public.save_my_customer_contact(text,text,text) from public, anon;
grant execute on function public.save_my_customer_contact(text,text,text) to authenticated;
