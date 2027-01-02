create or replace function public.submit_account_recovery_request(p_full_name text,p_phone text,p_contact_email text,p_kind text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_name text:=btrim(coalesce(p_full_name,''));v_phone text:=btrim(coalesce(p_phone,''));v_email text:=lower(btrim(coalesce(p_contact_email,'')));v_digits text;
begin
 v_digits:=regexp_replace(v_phone,'[^0-9]','','g');
 if length(v_name) not between 2 and 120 or length(v_phone)>40 or v_phone !~ '^[+0-9(). -]+$' or length(v_digits) not between 7 and 15 or length(v_email)>254 or (v_email<>'' and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') or p_kind is null or p_kind not in ('email','password') then raise exception 'Enter your name and phone, and a valid contact email if provided' using errcode='22023';end if;
 -- No lookup of auth.users: the same response applies to unknown and registered accounts.
 perform pg_advisory_xact_lock(18503714);
 if (select count(*) from public.account_recovery_requests where created_at>now()-interval '1 day')>=200 then return true;end if;
 if exists(select 1 from public.account_recovery_requests where (regexp_replace(phone,'[^0-9]','','g')=v_digits or (v_email<>'' and lower(contact_email)=v_email)) and kind=p_kind and created_at>now()-interval '10 minutes') then return true;end if;
 if (select count(*) from public.account_recovery_requests where (regexp_replace(phone,'[^0-9]','','g')=v_digits or (v_email<>'' and lower(contact_email)=v_email)) and created_at>now()-interval '1 day')>=3 then return true;end if;
 insert into public.account_recovery_requests(full_name,phone,contact_email,kind) values(v_name,v_phone,v_email,p_kind);
 return true;
end;$$;
revoke all on function public.submit_account_recovery_request(text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_account_recovery_request(text,text,text,text) to anon, authenticated;
