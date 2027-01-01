
do $test$
#variable_conflict use_variable
declare owner_id uuid; staff_id uuid:=gen_random_uuid(); customer_id uuid:=gen_random_uuid(); role_id text; product_id uuid; req_id uuid; denied boolean; j jsonb; n integer;
begin
 select p.user_id into owner_id from public.admin_profiles p join public.admins a using(user_id) where p.role_key='owner' limit 1;
 if owner_id is null then raise exception 'Missing protected owner';end if;
 begin
  insert into auth.users(id,email,role,aud,email_confirmed_at) values
   (staff_id,'staff-check-'||staff_id||'@example.invalid','authenticated','authenticated',now()),
   (customer_id,'staff-check-'||customer_id||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);execute 'set local role authenticated';
  if not public.is_store_owner() or not public.has_admin_access('manage_admins',true) then raise exception 'Owner lost access';end if;
  j:=public.staff_team_write('create_role',jsonb_build_object('name','Isolated role '||staff_id,'permissions',jsonb_build_object('products','manage','messages','read')));
  role_id:=j->>'role_key';
  execute 'reset role';
  insert into public.staff_members(user_id,email,display_name,role_key) values(staff_id,'staff-check-'||staff_id||'@example.invalid','Isolated role test',role_id);
  perform set_config('request.jwt.claim.sub',customer_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',customer_id,'role','authenticated')::text,true);execute 'set local role authenticated';
  insert into public.special_requests(model,description) values('Isolated staff test','Test') returning id into req_id;
  denied:=false;begin perform public.staff_team_snapshot();exception when insufficient_privilege then denied:=true;end;
  if not denied or public.has_admin_access('products',true) then raise exception 'Customer gained admin access';end if;
  perform set_config('request.jwt.claim.sub',staff_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true);
  if not public.has_admin_access('products',true) or not public.has_admin_access('messages',false) or public.has_admin_access('messages',true) or public.has_admin_access('payments',false) or public.has_admin_access('manage_admins',true) or public.is_store_owner() then raise exception 'Permission matrix incorrect';end if;
  if exists(select 1 from public.admins where user_id=staff_id) or exists(select 1 from public.staff_members) or exists(select 1 from public.special_requests where id=req_id) then raise exception 'Staff escaped scoped access';end if;
  denied:=false;begin perform public.staff_team_write('create_role',jsonb_build_object('name','Unauthorized','permissions','{}'::jsonb));exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Staff created a role';end if;
  insert into public.products(name,brand,model,price_cents,active,product_type) values('Staff isolated draft','Fixture','Fixture',1000,false,'footwear') returning id into product_id;
  if not exists(select 1 from public.products p where p.id=product_id) then raise exception 'Catalog creation blocked';end if;
  denied:=false;begin perform public.update_order_payment(gen_random_uuid(),'paid','card',null);exception when others then if sqlerrm='Access denied' then denied:=true;else raise;end if;end;
  if not denied then raise exception 'Staff can call payment RPC';end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  perform public.staff_team_write('edit_member',jsonb_build_object('user_id',staff_id,'display_name','Test','role_key',role_id,'overrides',jsonb_build_object('products','off','special_requests','read')));
  perform set_config('request.jwt.claim.sub',staff_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true);
  if public.has_admin_access('products',true) or exists(select 1 from public.products p where p.id=product_id) or not exists(select 1 from public.special_requests where id=req_id) then raise exception 'Overrides did not take effect';end if;
  denied:=false;begin insert into public.products(name,brand,model,price_cents,active,product_type) values('Denied','Fixture','Fixture',1000,false,'footwear');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Catalog write after revocation';end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  perform public.staff_team_write('block',jsonb_build_object('user_id',staff_id));
  perform set_config('request.jwt.claim.sub',staff_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true);
  if public.has_admin_access('special_requests',false) or exists(select 1 from public.special_requests where id=req_id) then raise exception 'Blocked session retained access';end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  denied:=false;begin perform public.staff_team_write('block',jsonb_build_object('user_id',owner_id));exception when others then if sqlerrm like '%protected%' then denied:=true;else raise;end if;end;
  if not denied then raise exception 'Owner could be blocked';end if;
  perform public.staff_team_write('remove',jsonb_build_object('user_id',staff_id));
  execute 'reset role';
  raise sqlstate 'PZ025' using message='rollback fixture only';
 exception when sqlstate 'PZ025' then null;
 end;
end $test$;
