
create or replace function public.staff_register_created(p_actor uuid,p_user_id uuid,p_email text,p_name text,p_role_key text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.admins a join public.admin_profiles p using(user_id) where a.user_id=p_actor and p.role_key='owner') then raise exception 'Owner access required' using errcode='42501';end if;
 if p_actor=p_user_id or exists(select 1 from public.admins where user_id=p_user_id) or not exists(select 1 from auth.users u where u.id=p_user_id and lower(u.email)=lower(p_email)) then raise exception 'Invalid staff account';end if;
 if not exists(select 1 from public.admin_roles r where r.role_key=p_role_key and r.role_key<>'owner' and r.assignment_enabled) then raise exception 'Role not available';end if;
 insert into public.staff_members(user_id,email,display_name,role_key) values(p_user_id,lower(p_email),trim(p_name),p_role_key);
 insert into public.admin_audit_logs(performed_by,module,table_name,record_id,action,new_values,changed_fields,event_source)
 values(p_actor,'Admin Security','staff_members',p_user_id::text,'INSERT',jsonb_build_object('role',p_role_key,'status','active'),array['create_member'],'authenticated');
end $$;
revoke all on function public.staff_register_created(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.staff_register_created(uuid,uuid,text,text,text) to service_role;
