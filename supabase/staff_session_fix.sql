CREATE OR REPLACE FUNCTION public.staff_team_write(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_id uuid; v_role text; v_name text; v_perms jsonb; v_old public.staff_members%rowtype; v_new public.staff_members%rowtype; v_status text;
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if p_action in ('create_role','update_role') then
  v_name:=trim(p_data->>'name'); v_perms:=coalesce(p_data->'permissions','{}'::jsonb);
  perform public.staff_validate_permissions(v_perms);
  if v_name is null or length(v_name) not between 1 and 80 then raise exception 'Enter a role name';end if;
  if p_action='create_role' then
   v_role:='custom_'||replace(gen_random_uuid()::text,'-','');
   insert into public.admin_roles(role_key,role_name,description,display_order,assignment_enabled) values(v_role,v_name,coalesce(p_data->>'description',''),100,true);
  else
   v_role:=p_data->>'role_key';
   if v_role is null or v_role='owner' then raise exception 'Owner role is protected';end if;
   update public.admin_roles set role_name=v_name,description=coalesce(p_data->>'description',''),assignment_enabled=coalesce((p_data->>'enabled')::boolean,true) where role_key=v_role;
   if not found then raise exception 'Role not found';end if;
  end if;
  insert into public.admin_role_permissions(role_key,permission_key,can_read,can_manage)
   select v_role,p.permission_key,coalesce(v_perms->>p.permission_key,'off') in ('read','manage'),coalesce(v_perms->>p.permission_key,'off')='manage'
   from public.admin_permissions p where p.permission_key not in ('manage_admins','security','settings')
   on conflict(role_key,permission_key) do update set can_read=excluded.can_read,can_manage=excluded.can_manage;
  return jsonb_build_object('role_key',v_role);
 elsif p_action in ('edit_member','block','unblock','remove','credentials_reset') then
  v_id:=(p_data->>'user_id')::uuid;
  if v_id=auth.uid() or exists(select 1 from public.admins a where a.user_id=v_id) then raise exception 'Owner and legacy administrator accounts are protected'; end if;
  select * into v_old from public.staff_members where user_id=v_id for update;
  if not found or v_old.status='removed' then raise exception 'Staff member not found or already removed';end if;
  if p_action='edit_member' then
   v_role:=p_data->>'role_key';v_name:=trim(p_data->>'display_name');v_perms:=coalesce(p_data->'overrides','{}'::jsonb);
   perform public.staff_validate_permissions(v_perms);
   if not exists(select 1 from public.admin_roles r where r.role_key=v_role and r.role_key<>'owner' and (r.assignment_enabled or r.role_key=v_old.role_key)) then raise exception 'Role not available';end if;
   if v_name is null or length(v_name) not between 1 and 120 then raise exception 'Enter name';end if;
   update public.staff_members set role_key=v_role,display_name=v_name,overrides=v_perms,updated_at=now() where user_id=v_id returning * into v_new;
  else
   v_status:=case p_action when 'block' then 'blocked' when 'unblock' then 'active' when 'remove' then 'removed' else v_old.status end;
   if p_action='unblock' and not exists(select 1 from public.admin_roles r where r.role_key=v_old.role_key and r.assignment_enabled) then raise exception 'Enable the role before unblocking the member';end if;
   update public.staff_members set status=v_status,credentials_changed_at=case when p_action in ('credentials_reset','block','unblock','remove') then now() else credentials_changed_at end,updated_at=now() where user_id=v_id returning * into v_new;
  end if;
  insert into public.admin_audit_logs(performed_by,module,table_name,record_id,action,previous_values,new_values,changed_fields,event_source)
   values(auth.uid(),'Admin Security','staff_members',v_id::text,case when p_action='remove' then 'DELETE' else 'UPDATE' end,
   jsonb_build_object('role',v_old.role_key,'status',v_old.status,'overrides',v_old.overrides),
   jsonb_build_object('role',v_new.role_key,'status',v_new.status,'overrides',v_new.overrides),
   array[p_action],'authenticated');
  return jsonb_build_object('user_id',v_id,'status',v_new.status);
 else raise exception 'Unknown staff action';
 end if;
end $function$
