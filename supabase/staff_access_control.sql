
-- Staff accounts never join legacy public.admins (that table grants unrestricted access).
-- Owner privileges and existing account records remain unchanged.
create table public.staff_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null,
 display_name text not null check (length(trim(display_name)) between 1 and 120),
 role_key text not null references public.admin_roles(role_key) check(role_key <> 'owner'),
 status text not null default 'active' check(status in ('active','blocked','removed')),
 overrides jsonb not null default '{}' check(jsonb_typeof(overrides)='object'),
 credentials_changed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.staff_members enable row level security;
revoke all on public.staff_members from public,anon,authenticated;
grant select on public.staff_members to authenticated;
grant all on public.staff_members to service_role;
create or replace function public.is_store_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admins a join public.admin_profiles p using(user_id) where a.user_id=auth.uid() and p.role_key='owner')
$$;
revoke all on function public.is_store_owner() from public,anon;
grant execute on function public.is_store_owner() to authenticated, service_role;
create policy "Only owner sees staff directory" on public.staff_members for select to authenticated using ((select public.is_store_owner()));

insert into public.admin_permissions(permission_key,permission_name) values
 ('messages','Customer Messages'),('special_requests','Special Requests'),('reviews','Reviews'),('advertisements','Advertising & Promotions'),('taxes','Sales Tax')
 on conflict(permission_key) do nothing;

-- Current owner remains protected by its existing trigger. Non-owner staff is provisioned
-- separately and existing unrestricted admin assignment remains disabled.
update public.admin_roles set assignment_enabled=true where role_key<>'owner';
insert into public.admin_role_permissions(role_key,permission_key,can_read,can_manage) values
 ('administrator','messages',true,true),('administrator','special_requests',true,true),
 ('administrator','reviews',true,true),('administrator','advertisements',true,true),
 ('sales_manager','special_requests',true,true),('sales_manager','advertisements',true,true),
 ('customer_support','messages',true,true),('customer_support','special_requests',true,true),
 ('finance_manager','taxes',true,true)
 on conflict(role_key,permission_key) do nothing;

create or replace function public.has_admin_access(p_permission text,p_manage boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (
   -- Existing owner / legacy administrators keep their original privileges; the team
   -- management endpoints additionally demand the protected owner profile.
   exists(select 1 from public.admins a where a.user_id=auth.uid())
   or (
     p_permission not in ('manage_admins','security','settings')
     and exists(
      select 1 from public.staff_members s
      join public.admin_roles r on r.role_key=s.role_key
      join public.admin_permissions d on d.permission_key=p_permission
      left join public.admin_role_permissions rp on rp.role_key=s.role_key and rp.permission_key=p_permission
      where s.user_id=auth.uid() and s.status='active' and r.assignment_enabled
       and (s.credentials_changed_at is null or exists (
        select 1 from auth.sessions sess where sess.id::text=auth.jwt()->>'session_id' and sess.user_id=s.user_id and sess.created_at>=s.credentials_changed_at
       ))
       and case s.overrides->>p_permission
         when 'off' then false when 'read' then not p_manage when 'manage' then true
         else coalesce(case when p_manage then rp.can_manage else rp.can_read end,false)
       end
     )
   )
 )
$$;
revoke all on function public.has_admin_access(text,boolean) from public,anon;
grant execute on function public.has_admin_access(text,boolean) to authenticated,service_role;
create or replace function public.get_my_admin_access() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'owner',public.is_store_owner(),
 'role',coalesce((select 'Owner' where public.is_store_owner()),(select r.role_name from public.staff_members s join public.admin_roles r using(role_key) where s.user_id=auth.uid() and s.status='active' and r.assignment_enabled),'Administrator'),
 'permissions',coalesce((select jsonb_object_agg(p.permission_key,case when public.has_admin_access(p.permission_key,true) then 'manage' else 'read' end) from public.admin_permissions p where public.has_admin_access(p.permission_key,false)),'{}'::jsonb))
$$;
revoke all on function public.get_my_admin_access() from public,anon;
grant execute on function public.get_my_admin_access() to authenticated;
create or replace function public.staff_team_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_store_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 return jsonb_build_object(
 'roles',(select coalesce(jsonb_agg(to_jsonb(r) order by r.display_order,r.role_name),'[]'::jsonb) from public.admin_roles r),
 'permissions',(select coalesce(jsonb_agg(to_jsonb(p) order by p.permission_name),'[]'::jsonb) from public.admin_permissions p where p.permission_key not in ('manage_admins','security','settings')),
 'defaults',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from public.admin_role_permissions p),
 'members',(select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc),'[]'::jsonb) from public.staff_members s),
 'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select created_at,action,record_id,changed_fields,performed_by from public.admin_audit_logs where module='Admin Security' order by created_at desc limit 30) a));
end $$;
revoke all on function public.staff_team_snapshot() from public,anon;
grant execute on function public.staff_team_snapshot() to authenticated;
-- Validate all permissions and reject owner-only permissions even if called outside the UI.
create or replace function public.staff_validate_permissions(p_values jsonb,p_inherit boolean default false) returns void
language plpgsql stable security definer set search_path='' as $$
begin
 if jsonb_typeof(p_values) is distinct from 'object' or exists(
 select 1 from jsonb_each_text(p_values) e where e.value not in ('off','read','manage') or e.value is null
 or e.key in ('manage_admins','security','settings') or not exists(select 1 from public.admin_permissions p where p.permission_key=e.key)
 ) then raise exception 'Invalid permission selection'; end if;
end $$;
revoke all on function public.staff_validate_permissions(jsonb,boolean) from public,anon,authenticated;
create or replace function public.staff_team_write(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
   update public.staff_members set status=v_status,credentials_changed_at=case when p_action in ('credentials_reset','block','remove') then now() else credentials_changed_at end,updated_at=now() where user_id=v_id returning * into v_new;
  end if;
  insert into public.admin_audit_logs(performed_by,module,table_name,record_id,action,previous_values,new_values,changed_fields,event_source)
   values(auth.uid(),'Admin Security','staff_members',v_id::text,case when p_action='remove' then 'DELETE' else 'UPDATE' end,
   jsonb_build_object('role',v_old.role_key,'status',v_old.status,'overrides',v_old.overrides),
   jsonb_build_object('role',v_new.role_key,'status',v_new.status,'overrides',v_new.overrides),
   array[p_action],'authenticated');
  return jsonb_build_object('user_id',v_id,'status',v_new.status);
 else raise exception 'Unknown staff action';
 end if;
end $$;
revoke all on function public.staff_team_write(text,jsonb) from public,anon;
grant execute on function public.staff_team_write(text,jsonb) to authenticated;

create policy staff_module_read on public.advertisements for select to authenticated using (public.has_admin_access('advertisements',false));
create policy staff_module_read on public.coupons for select to authenticated using (public.has_admin_access('coupons',false) or public.has_admin_access('orders',false));
create policy staff_module_read on public.coupon_products for select to authenticated using (public.has_admin_access('coupons',false));
create policy staff_module_read on public.coupon_redemptions for select to authenticated using (public.has_admin_access('coupons',false));
create policy staff_module_read on public.customer_profiles for select to authenticated using (public.has_admin_access('customers',false) or public.has_admin_access('orders',false) or public.has_admin_access('messages',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false));
create policy staff_module_read on public.customers for select to authenticated using (public.has_admin_access('customers',false) or public.has_admin_access('orders',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false));
create policy staff_module_read on public.inventory_movements for select to authenticated using (public.has_admin_access('inventory',false) or public.has_admin_access('analytics',false));
create policy staff_module_read on public.order_classification_history for select to authenticated using (public.has_admin_access('analytics',false) or public.has_admin_access('orders',false));
create policy staff_module_read on public.order_expenses for select to authenticated using (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false));
create policy staff_module_read on public.order_item_costs for select to authenticated using (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false));
create policy staff_module_read on public.product_costs for select to authenticated using (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false));
create policy staff_module_read on public.orders for select to authenticated using (public.has_admin_access('orders',false) or public.has_admin_access('shipping',false) or public.has_admin_access('payments',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false) or public.has_admin_access('taxes',false) or public.has_admin_access('customers',false));
create policy staff_module_read on public.order_items for select to authenticated using (public.has_admin_access('orders',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false) or public.has_admin_access('customers',false) or public.has_admin_access('payments',false));
create policy staff_module_read on public.payment_methods for select to authenticated using (public.has_admin_access('payments',false) or public.has_admin_access('orders',false));
create policy staff_module_read on public.payment_transactions for select to authenticated using (public.has_admin_access('payments',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false));
create policy staff_module_read on public.product_reviews for select to authenticated using (public.has_admin_access('reviews',false));
create policy staff_module_read on public.sales_tax_rules for select to authenticated using (public.has_admin_access('taxes',false));
create policy staff_module_read on public.sales_tax_settings for select to authenticated using (public.has_admin_access('taxes',false));
create policy staff_module_read on public.shipping_carriers for select to authenticated using (public.has_admin_access('shipping',false) or public.has_admin_access('orders',false));
create policy staff_module_read on public.shipping_events for select to authenticated using (public.has_admin_access('shipping',false) or public.has_admin_access('orders',false));
create policy staff_module_read on public.shipping_notifications for select to authenticated using (public.has_admin_access('shipping',false));
create policy staff_module_read on public.store_settings for select to authenticated using (public.has_admin_access('orders',false) or public.has_admin_access('shipping',false) or public.has_admin_access('dashboard',false) or public.has_admin_access('analytics',false) or public.has_admin_access('payments',false));
create policy staff_module_read on public.test_inventory for select to authenticated using (public.has_admin_access('orders',false) or public.has_admin_access('inventory',false));
create policy staff_module_manage on public.advertisements for all to authenticated using (public.has_admin_access('advertisements',true)) with check (public.has_admin_access('advertisements',true));
create policy staff_module_manage on public.coupons for all to authenticated using (public.has_admin_access('coupons',true)) with check (public.has_admin_access('coupons',true));
create policy staff_module_manage on public.coupon_products for all to authenticated using (public.has_admin_access('coupons',true)) with check (public.has_admin_access('coupons',true));
create policy staff_module_insert on public.customer_profiles for insert to authenticated with check (public.has_admin_access('customers',true));
create policy staff_module_manage on public.customer_profiles for update to authenticated using (public.has_admin_access('customers',true)) with check (public.has_admin_access('customers',true));
create policy staff_module_manage on public.customers for update to authenticated using (public.has_admin_access('customers',true)) with check (public.has_admin_access('customers',true));
create policy staff_module_manage on public.order_expenses for all to authenticated using (public.has_admin_access('analytics',true)) with check (public.has_admin_access('analytics',true));
create policy staff_module_manage on public.order_item_costs for all to authenticated using (public.has_admin_access('analytics',true)) with check (public.has_admin_access('analytics',true));
create policy staff_module_manage on public.product_costs for all to authenticated using (public.has_admin_access('analytics',true)) with check (public.has_admin_access('analytics',true));
create policy staff_module_manage on public.payment_methods for all to authenticated using (public.has_admin_access('payments',true)) with check (public.has_admin_access('payments',true));
create policy staff_module_update on public.product_reviews for update to authenticated using (public.has_admin_access('reviews',true)) with check (public.has_admin_access('reviews',true));
create policy staff_module_manage on public.sales_tax_rules for all to authenticated using (public.has_admin_access('taxes',true)) with check (public.has_admin_access('taxes',true));
create policy staff_module_manage on public.sales_tax_settings for update to authenticated using (public.has_admin_access('taxes',true)) with check (public.has_admin_access('taxes',true));
create policy staff_module_manage on public.shipping_carriers for all to authenticated using (public.has_admin_access('shipping',true)) with check (public.has_admin_access('shipping',true));

-- Public catalog editing is isolated from exclusive private offers; special request
-- staff may view such offers but only create them through the guarded RPC.
create policy staff_catalog_read on public.products for select to authenticated using (
 (private_offer_request_id is null and (public.has_admin_access('products',false) or public.has_admin_access('inventory',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false) or public.has_admin_access('orders',false)))
 or (private_offer_request_id is not null and public.has_admin_access('special_requests',false))
);
create policy staff_catalog_manage on public.products for all to authenticated
 using (private_offer_request_id is null and public.has_admin_access('products',true))
 with check (private_offer_request_id is null and public.has_admin_access('products',true));
create policy staff_catalog_variant_read on public.product_variants for select to authenticated using (
 exists(select 1 from public.products p where p.id=product_id and (
  (p.private_offer_request_id is null and (public.has_admin_access('products',false) or public.has_admin_access('inventory',false) or public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false) or public.has_admin_access('orders',false)))
  or (p.private_offer_request_id is not null and public.has_admin_access('special_requests',false))
 ))
);
create policy staff_catalog_variant_manage on public.product_variants for all to authenticated using (
 public.has_admin_access('products',true) and exists(select 1 from public.products p where p.id=product_id and p.private_offer_request_id is null)
) with check (public.has_admin_access('products',true) and exists(select 1 from public.products p where p.id=product_id and p.private_offer_request_id is null));
create policy staff_catalog_image_read on storage.objects for select to authenticated using (bucket_id='product-images' and public.has_admin_access('products',false));
create policy staff_catalog_image_manage on storage.objects for all to authenticated using (bucket_id='product-images' and public.has_admin_access('products',true)) with check (bucket_id='product-images' and public.has_admin_access('products',true));
create policy staff_catalog_video_read on storage.objects for select to authenticated using (bucket_id='product-videos' and public.has_admin_access('products',false));
create policy staff_catalog_video_upload on storage.objects for insert to authenticated with check (bucket_id='product-videos' and (storage.foldername(name))[1]=auth.uid()::text and public.has_admin_access('products',true));
create policy staff_catalog_video_delete on storage.objects for delete to authenticated using (bucket_id='product-videos' and public.has_admin_access('products',true));
create policy staff_advertising_media_read on storage.objects for select to authenticated using (bucket_id='advertisements' and public.has_admin_access('advertisements',false));
create policy staff_advertising_media_manage on storage.objects for all to authenticated using (bucket_id='advertisements' and public.has_admin_access('advertisements',true)) with check (bucket_id='advertisements' and public.has_admin_access('advertisements',true));
create policy staff_review_media_read on storage.objects for select to authenticated using (bucket_id='review-media' and public.has_admin_access('reviews',false));
create policy staff_message_read on public.support_messages for select to authenticated using (public.has_admin_access('messages',false));
create policy staff_thread_read on public.support_threads for select to authenticated using (public.has_admin_access('messages',false));
create policy staff_support_media_read on storage.objects for select to authenticated using (bucket_id='support-private' and public.has_admin_access('messages',false));
-- support_is_admin is the legacy write guard for messaging and blocking threads.
create or replace function public.support_is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select public.has_admin_access('messages',true)
$$;
alter policy "special_acceptances_read" on public.special_request_acceptances using (((customer_id = ( SELECT auth.uid() AS uid)) OR public.has_admin_access('special_requests',false)));
alter policy "special_requests_admin_update" on public.special_requests using ((public.has_admin_access('special_requests',true) AND (NOT (EXISTS ( SELECT 1
   FROM special_request_acceptances a
  WHERE (a.request_id = special_requests.id)))))) with check (public.has_admin_access('special_requests',true));
alter policy "special_requests_read" on public.special_requests using (((customer_id = ( SELECT auth.uid() AS uid)) OR public.has_admin_access('special_requests',false)));
alter policy "special_offer_admin_media_read" on storage.objects using (((bucket_id = 'special-offer-media'::text) AND public.has_admin_access('special_requests',false)));
alter policy "special_offer_admin_media_upload" on storage.objects with check (((bucket_id = 'special-offer-media'::text) AND public.has_admin_access('special_requests',true) AND (EXISTS ( SELECT 1
   FROM special_requests r
  WHERE ((r.id)::text = split_part(objects.name, '/'::text, 1))))));
alter policy "special_offer_admin_orphan_media_delete" on storage.objects using (((bucket_id = 'special-offer-media'::text) AND public.has_admin_access('special_requests',true) AND (NOT (EXISTS ( SELECT 1
   FROM products p
  WHERE ((objects.name = ANY (p.private_offer_image_paths)) OR (objects.name = ANY (p.private_offer_video_paths))))))));
alter policy "special_request_photo_read" on storage.objects using (((bucket_id = 'special-requests-private'::text) AND ((split_part(name, '/'::text, 1) = (( SELECT auth.uid() AS uid))::text) OR public.has_admin_access('special_requests',false))));
CREATE OR REPLACE FUNCTION public.adjust_inventory(p_variant_id uuid, p_quantity_change integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_variant public.product_variants%ROWTYPE;
    v_new_stock bigint;
    v_movement_id uuid;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or ((public.has_admin_access('inventory',true) or public.has_admin_access('products',true)) and exists(select 1 from public.product_variants v join public.products p on p.id=v.product_id where v.id=p_variant_id and p.private_offer_request_id is null))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_quantity_change IS NULL
       OR p_quantity_change = 0 THEN
        RAISE EXCEPTION 'Invalid quantity';
    END IF;

    SELECT *
    INTO v_variant
    FROM public.product_variants
    WHERE id = p_variant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant not found';
    END IF;

    v_new_stock :=
        v_variant.stock::bigint
        + p_quantity_change::bigint;

    IF v_new_stock < 0 THEN
        RAISE EXCEPTION 'Insufficient stock';
    END IF;

    IF v_new_stock > 2147483647 THEN
        RAISE EXCEPTION 'Stock limit exceeded';
    END IF;

    UPDATE public.product_variants
    SET stock = v_new_stock::integer
    WHERE id = p_variant_id
    RETURNING * INTO v_variant;

    RETURN to_jsonb(v_variant);

END;
$function$;
CREATE OR REPLACE FUNCTION public.adjust_order_inventory(p_order_id uuid, p_variant_id uuid, p_quantity_change integer, p_movement_source text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order public.orders%ROWTYPE;
    v_variant public.product_variants%ROWTYPE;
    v_previous_stock integer;
    v_new_stock bigint;
    v_movement_id uuid;
    v_previous_ids uuid[];
    v_reason text;

BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_quantity_change IS NULL
       OR p_quantity_change = 0 THEN
        RAISE EXCEPTION 'Invalid quantity';
    END IF;

    IF p_movement_source IS NULL
       OR p_movement_source NOT IN (
           'order_confirmation',
           'order_cancellation'
       ) THEN
        RAISE EXCEPTION 'Invalid movement source';
    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF p_movement_source = 'order_confirmation'
    THEN

        IF v_order.status <> 'pending'
           OR p_quantity_change >= 0 THEN
            RAISE EXCEPTION
                'Invalid confirmation movement';
        END IF;

        v_reason := 'Stock reserved for order';

    ELSE

        IF v_order.status NOT IN (
            'pending',
            'confirmed',
            'processing'
        ) OR p_quantity_change <= 0 THEN
            RAISE EXCEPTION
                'Invalid cancellation movement';
        END IF;

        v_reason :=
            'Stock returned from cancelled order';

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.order_items
        WHERE order_id = p_order_id
          AND variant_id = p_variant_id
          AND fulfillment_type = 'stock'
    ) THEN
        RAISE EXCEPTION
            'Variant does not belong to order';
    END IF;

    SELECT *
    INTO v_variant
    FROM public.product_variants
    WHERE id = p_variant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant not found';
    END IF;


    -- ======================================
    -- SELECT CORRECT INVENTORY
    -- ======================================

    IF v_order.is_test THEN

        SELECT stock
        INTO v_previous_stock
        FROM public.test_inventory
        WHERE variant_id = p_variant_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Test inventory record not found';
        END IF;

    ELSE

        v_previous_stock := v_variant.stock;

    END IF;


    -- VALIDATE STOCK QUANTITY

    v_new_stock :=
        v_previous_stock::bigint
        + p_quantity_change::bigint;

    IF v_new_stock < 0 THEN
        RAISE EXCEPTION 'Insufficient stock';
    END IF;

    IF v_new_stock > 2147483647 THEN
        RAISE EXCEPTION 'Stock limit exceeded';
    END IF;


    -- ======================================
    -- TEST INVENTORY MOVEMENT
    -- ======================================

    IF v_order.is_test THEN

        UPDATE public.test_inventory
        SET
            stock = v_new_stock::integer,
            updated_at = now()
        WHERE variant_id = p_variant_id;

        INSERT INTO public.inventory_movements (
            variant_id,
            product_id,
            size_label,
            color,
            gender,
            previous_stock,
            new_stock,
            movement_type,
            performed_by,
            movement_source,
            movement_reason,
            order_id,
            order_number,
            is_test,
            notes
        )
        VALUES (
            v_variant.id,
            v_variant.product_id,
            v_variant.size_label,
            v_variant.color,
            v_variant.gender,
            v_previous_stock,
            v_new_stock::integer,
            CASE
                WHEN p_quantity_change > 0
                THEN 'stock_in'
                ELSE 'stock_out'
            END,
            auth.uid(),
            p_movement_source,
            v_reason,
            v_order.id,
            v_order.order_number,
            true,
            'Independent TEST inventory'
        );

        RETURN;

    END IF;


    -- ======================================
    -- LIVE INVENTORY MOVEMENT
    -- ======================================

    SELECT COALESCE(
        array_agg(id),
        ARRAY[]::uuid[]
    )
    INTO v_previous_ids
    FROM public.inventory_movements
    WHERE variant_id = p_variant_id
      AND created_at >= transaction_timestamp();

    UPDATE public.product_variants
    SET stock = v_new_stock::integer
    WHERE id = p_variant_id;

    SELECT id
    INTO STRICT v_movement_id
    FROM public.inventory_movements
    WHERE variant_id = p_variant_id
      AND previous_stock = v_previous_stock
      AND new_stock = v_new_stock::integer
      AND performed_by = auth.uid()
      AND created_at >= transaction_timestamp()
      AND NOT (id = ANY(v_previous_ids));

    UPDATE public.inventory_movements
    SET
        movement_source = p_movement_source,
        movement_reason = v_reason,
        order_id = v_order.id,
        order_number = v_order.order_number,
        is_test = false
    WHERE id = v_movement_id;

END;
$function$;
CREATE OR REPLACE FUNCTION public.apply_order_coupon(p_order_id uuid, p_coupon_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_order public.orders%ROWTYPE;
    v_coupon public.coupons%ROWTYPE;
    v_profile public.customer_profiles%ROWTYPE;
    v_customer_id uuid;
    v_discount integer;

BEGIN

    -- ADMIN ACCESS ONLY

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN

        RAISE EXCEPTION
            'Admin access required'
            USING ERRCODE = '42501';

    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF v_order.status <> 'pending'
    OR v_order.payment_status <> 'unpaid'
    THEN

        RAISE EXCEPTION
            'Order must be pending and unpaid';

    END IF;

    -- PREVENT DISCOUNT STACKING

    IF v_order.coupon_id IS NOT NULL THEN

        RAISE EXCEPTION
            'A coupon is already applied';

    END IF;

    IF v_order.discount_cents > 0 THEN

        RAISE EXCEPTION
            'Order already has a manual discount';

    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.coupon_redemptions
        WHERE order_id = p_order_id
         AND status IN ('reserved', 'redeemed')
    ) THEN

        RAISE EXCEPTION
            'Order already has coupon history';

    END IF;

    -- FIND AND LOCK COUPON

    SELECT *
    INTO v_coupon
    FROM public.coupons

    WHERE code = upper(
        trim(p_coupon_code)
    )

    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid coupon code';
    END IF;

    -- VALIDATE ALL RULES

    PERFORM public.validate_coupon_for_order(
        v_coupon.id,
        p_order_id
    );

    -- CALCULATE SERVER-SIDE DISCOUNT

    v_discount :=
        public.calculate_coupon_discount(
            v_coupon.id,
            p_order_id
        );

    -- CUSTOMER SNAPSHOT

    v_customer_id := v_order.customer_id;

    IF v_order.customer_profile_id
        IS NOT NULL
    THEN

        SELECT *
        INTO v_profile
        FROM public.customer_profiles
        WHERE id =
            v_order.customer_profile_id;

        v_customer_id := COALESCE(
            v_customer_id,
            v_profile.auth_user_id
        );

    ELSIF v_customer_id IS NOT NULL THEN

        SELECT *
        INTO v_profile
        FROM public.customer_profiles
        WHERE auth_user_id = v_customer_id;

    END IF;

    -- RESERVE COUPON USAGE

    INSERT INTO public.coupon_redemptions (

        coupon_id,
        order_id,
        customer_id,
        customer_profile_id,
        coupon_code,
        discount_type,
        discount_cents,
        status,
        is_test

    )
    VALUES (

        v_coupon.id,
        p_order_id,
        v_customer_id,
        v_profile.id,
        v_coupon.code,
        v_coupon.discount_type,
        v_discount,
        'reserved',
        v_order.is_test

    );

    -- UPDATE ORDER TOTAL

    UPDATE public.orders

    SET
        coupon_id = v_coupon.id,
        coupon_code = v_coupon.code,
        coupon_discount_cents = v_discount,
        discount_cents = v_discount,
        updated_at = now()

    WHERE id = p_order_id

    RETURNING *
    INTO v_order;

    RETURN to_jsonb(v_order);

END;
$function$;
CREATE OR REPLACE FUNCTION public.calculate_order_delivery(p_order_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE
    v_settings record;
    v_order record;
    v_preorder_days integer;
    v_delivery_days integer;
    v_estimated_delivery timestamptz;

BEGIN

    -- ADMIN SECURITY

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
        USING ERRCODE = '42501';
    END IF;


    -- STORE SETTINGS

    SELECT
        default_delivery_days,
        timezone
    INTO v_settings
    FROM public.store_settings
    WHERE id = 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Store settings not found';
    END IF;


    -- ORDER INFORMATION

    SELECT
        id,
        created_at
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;


    -- VALIDATE ORDER ITEMS

    IF NOT EXISTS (
        SELECT 1
        FROM public.order_items
        WHERE order_id = p_order_id
    ) THEN
        RAISE EXCEPTION
            'Order items not found';
    END IF;


    -- VALIDATE PREORDER DELIVERY DAYS

    IF EXISTS (
        SELECT 1
        FROM public.order_items
        WHERE order_id = p_order_id
          AND fulfillment_type = 'preorder'
          AND (
              preorder_delivery_days IS NULL
              OR preorder_delivery_days <= 0
          )
    ) THEN
        RAISE EXCEPTION
            'Invalid preorder delivery days';
    END IF;


    -- LONGEST PREORDER DELIVERY TIME

    SELECT COALESCE(
        MAX(preorder_delivery_days),
        0
    )
    INTO v_preorder_days
    FROM public.order_items
    WHERE order_id = p_order_id
      AND fulfillment_type = 'preorder';


    -- FINAL DELIVERY DAYS

    v_delivery_days := GREATEST(
        v_settings.default_delivery_days,
        v_preorder_days
    );


    -- CALCULATE ESTIMATED DELIVERY
    -- USING STORE TIMEZONE

    v_estimated_delivery := (
        (
            v_order.created_at
            AT TIME ZONE v_settings.timezone
        )
        + make_interval(
            days => v_delivery_days
        )
    ) AT TIME ZONE v_settings.timezone;


    RETURN v_estimated_delivery;

END;

$function$;
CREATE OR REPLACE FUNCTION public.calculate_order_shipping(p_items jsonb, p_manual_shipping_cents integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_settings record;
    v_item jsonb;
    v_product record;
    v_quantity integer;
    v_item_shipping integer;
    v_shipping bigint := 0;
BEGIN
    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
        USING ERRCODE = '42501';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
    THEN
        RAISE EXCEPTION 'Invalid order items';
    END IF;

    IF jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Order items are required';
    END IF;

    IF p_manual_shipping_cents IS NOT NULL
       AND p_manual_shipping_cents < 0
    THEN
        RAISE EXCEPTION 'Invalid manual shipping cost';
    END IF;

    SELECT *
    INTO v_settings
    FROM public.store_settings
    WHERE id = 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Store settings not found';
    END IF;

    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_items)
    LOOP
        IF jsonb_typeof(v_item) <> 'object'
           OR NULLIF(v_item->>'variant_id', '') IS NULL
        THEN
            RAISE EXCEPTION 'Invalid order item';
        END IF;

        v_quantity := COALESCE(
            (v_item->>'quantity')::integer, 0
        );

        IF v_quantity <= 0 THEN
            RAISE EXCEPTION 'Invalid quantity';
        END IF;

        SELECT
            p.shipping_included,
            p.shipping_cost_cents
        INTO v_product
        FROM public.product_variants v
        JOIN public.products p
            ON p.id = v.product_id
        WHERE v.id = (v_item->>'variant_id')::uuid
          AND p.active = true;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Product or variant unavailable';
        END IF;

        IF v_settings.free_shipping
           OR v_product.shipping_included
        THEN
            v_item_shipping := 0;

        ELSIF v_product.shipping_cost_cents > 0
        THEN
            v_item_shipping :=
                v_product.shipping_cost_cents;

        ELSE
            v_item_shipping :=
                v_settings.default_shipping_cents;
        END IF;

        IF p_manual_shipping_cents IS NULL THEN
            v_shipping := v_shipping
                + (v_item_shipping::bigint * v_quantity);

            IF v_shipping > 2147483647 THEN
                RAISE EXCEPTION
                    'Shipping amount exceeds allowed limit';
            END IF;
        END IF;

    END LOOP;

    RETURN COALESCE(
        p_manual_shipping_cents,
        v_shipping::integer
    );
END;
$function$;
CREATE OR REPLACE FUNCTION public.cancel_order(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_status text;
    v_item record;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    SELECT status
    INTO v_status
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF v_status = 'cancelled' THEN
        RAISE EXCEPTION
            'Order already cancelled';
    END IF;

    IF v_status NOT IN (
        'pending',
        'confirmed',
        'processing'
    ) THEN
        RAISE EXCEPTION
            'Shipped or delivered orders cannot be cancelled';
    END IF;

    FOR v_item IN

        SELECT *
        FROM public.order_items
        WHERE order_id = p_order_id
        ORDER BY variant_id, id
        FOR UPDATE

    LOOP

        IF v_item.reserved_stock > 0 THEN

            IF v_item.variant_id IS NULL THEN
                RAISE EXCEPTION
                    'Missing reserved variant';
            END IF;

            PERFORM public.adjust_order_inventory(
                p_order_id,
                v_item.variant_id,
                v_item.reserved_stock,
                'order_cancellation'
            );

            UPDATE public.order_items
            SET reserved_stock = 0
            WHERE id = v_item.id;

        END IF;

    END LOOP;

    UPDATE public.orders
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE id = p_order_id;

END;
$function$;
CREATE OR REPLACE FUNCTION public.confirm_order(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order public.orders%ROWTYPE;
    v_item record;
    v_variant record;

BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF v_order.status <> 'pending' THEN
        RAISE EXCEPTION
            'Only pending orders can be confirmed';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.order_items
        WHERE order_id = p_order_id
    ) THEN
        RAISE EXCEPTION 'Order has no items';
    END IF;

    FOR v_item IN

        SELECT *
        FROM public.order_items
        WHERE order_id = p_order_id
        ORDER BY variant_id, id
        FOR UPDATE

    LOOP

        IF v_item.variant_id IS NULL THEN
            RAISE EXCEPTION
                'Missing product variant';
        END IF;

        IF v_item.reserved_stock <> 0 THEN
            RAISE EXCEPTION
                'Stock already reserved';
        END IF;

        SELECT *
        INTO v_variant
        FROM public.product_variants
        WHERE id = v_item.variant_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Variant not found';
        END IF;

        IF v_item.product_id IS DISTINCT FROM
            v_variant.product_id THEN

            RAISE EXCEPTION
                'Product variant mismatch';

        END IF;

        IF v_item.fulfillment_type = 'stock'
        THEN

            -- The inventory engine selects
            -- LIVE or TEST and validates stock.

            PERFORM public.adjust_order_inventory(
                p_order_id,
                v_item.variant_id,
                -v_item.quantity,
                'order_confirmation'
            );

            UPDATE public.order_items
            SET reserved_stock = v_item.quantity
            WHERE id = v_item.id;

        ELSIF v_item.fulfillment_type = 'preorder'
        THEN

            IF NOT v_variant.allow_preorder THEN
                RAISE EXCEPTION
                    'Pre-order unavailable';
            END IF;

            UPDATE public.order_items
            SET preorder_delivery_days =
                v_variant.preorder_delivery_days
            WHERE id = v_item.id;

        ELSE

            RAISE EXCEPTION
                'Invalid fulfillment type';

        END IF;

    END LOOP;

    UPDATE public.orders
    SET
        status = 'confirmed',
        updated_at = now()
    WHERE id = p_order_id;

END;
$function$;
CREATE OR REPLACE FUNCTION public.create_order_in_environment(p_customer_name text, p_customer_phone text, p_customer_email text, p_shipping_address jsonb, p_source text, p_items jsonb, p_shipping_cents integer, p_discount_cents integer, p_tax_cents integer, p_payment_method text, p_notes text, p_is_test boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order_id uuid;
    v_item jsonb;
    v_product record;
    v_variant record;
    v_quantity integer;
    v_available_stock integer;
    v_fulfillment text;
    v_subtotal bigint := 0;
    v_result jsonb;

BEGIN

    -- ADMIN SECURITY

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    -- ENVIRONMENT VALIDATION

    IF p_is_test IS NULL THEN
        RAISE EXCEPTION
            'Order environment is required';
    END IF;

    -- CUSTOMER VALIDATION

    IF NULLIF(trim(p_customer_name), '') IS NULL
    THEN
        RAISE EXCEPTION
            'Customer name is required';
    END IF;

    IF p_source IS NULL OR p_source NOT IN (
        'manual',
        'whatsapp',
        'instagram',
        'website',
        'ios',
        'android'
    ) THEN
        RAISE EXCEPTION 'Invalid order source';
    END IF;

    -- ORDER ITEMS VALIDATION

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
    THEN
        RAISE EXCEPTION 'Invalid order items';
    END IF;

    IF jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Order has no items';
    END IF;

    -- SHIPPING ADDRESS VALIDATION

    IF p_shipping_address IS NULL
       OR jsonb_typeof(p_shipping_address)
          <> 'object'
    THEN
        RAISE EXCEPTION
            'Invalid shipping address';
    END IF;

    -- FINANCIAL VALIDATION

    IF p_shipping_cents IS NULL
       OR p_discount_cents IS NULL
       OR p_tax_cents IS NULL
       OR p_shipping_cents < 0
       OR p_discount_cents < 0
       OR p_tax_cents < 0
    THEN
        RAISE EXCEPTION
            'Invalid order amounts';
    END IF;


    -- ======================================
    -- CREATE ORDER IN CORRECT ENVIRONMENT
    -- ======================================

    INSERT INTO public.orders (
        customer_name,
        customer_phone,
        customer_email,
        shipping_address,
        source,
        subtotal_cents,
        shipping_cents,
        discount_cents,
        tax_cents,
        payment_method,
        payment_status,
        status,
        notes,
        is_test
    )
    VALUES (
        trim(p_customer_name),
        p_customer_phone,
        p_customer_email,
        p_shipping_address,
        p_source,
        0,
        p_shipping_cents,
        0,
        p_tax_cents,
        p_payment_method,
        'unpaid',
        'pending',
        p_notes,
        p_is_test
    )
    RETURNING id INTO v_order_id;


    -- ======================================
    -- PROCESS ORDER ITEMS
    -- ======================================

    FOR v_item IN

        SELECT value
        FROM jsonb_array_elements(p_items)

    LOOP

        v_quantity :=
            (v_item->>'quantity')::integer;

        v_fulfillment :=
            COALESCE(
                v_item->>'fulfillment_type',
                'stock'
            );

        IF v_quantity IS NULL
           OR v_quantity <= 0
        THEN
            RAISE EXCEPTION
                'Invalid quantity';
        END IF;

        SELECT *
        INTO v_variant
        FROM public.product_variants
        WHERE id =
            (v_item->>'variant_id')::uuid;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Variant not found';
        END IF;

        SELECT *
        INTO v_product
        FROM public.products
        WHERE id = v_variant.product_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Product not found';
        END IF;

        IF NOT v_product.active THEN
            RAISE EXCEPTION
                'Product is inactive';
        END IF;


        -- ==================================
        -- STOCK ENVIRONMENT VALIDATION
        -- ==================================

        IF v_fulfillment = 'stock' THEN

            IF p_is_test THEN

                SELECT stock
                INTO v_available_stock
                FROM public.test_inventory
                WHERE variant_id = v_variant.id;

                IF NOT FOUND THEN
                    RAISE EXCEPTION
                        'Test inventory not found';
                END IF;

            ELSE

                v_available_stock :=
                    v_variant.stock;

            END IF;

            -- Include duplicate variant lines
            -- already added to this order.

            IF v_available_stock::bigint <
                v_quantity::bigint + (
                    SELECT COALESCE(SUM(quantity), 0)
                    FROM public.order_items
                    WHERE order_id = v_order_id
                      AND variant_id = v_variant.id
                      AND fulfillment_type = 'stock'
                )
            THEN
                RAISE EXCEPTION
                    'Insufficient % stock for %',
                    CASE
                        WHEN p_is_test THEN 'TEST'
                        ELSE 'LIVE'
                    END,
                    v_product.name;
            END IF;

        ELSIF v_fulfillment = 'preorder' THEN

            IF NOT v_variant.allow_preorder THEN
                RAISE EXCEPTION
                    'Pre-order unavailable';
            END IF;

        ELSE

            RAISE EXCEPTION
                'Invalid fulfillment type';

        END IF;


        -- ==================================
        -- SAVE ORDER ITEM
        -- ==================================

        INSERT INTO public.order_items (
            order_id,
            product_id,
            variant_id,
            product_name,
            size_label,
            color,
            gender,
            quantity,
            unit_price_cents,
            fulfillment_type,
            preorder_delivery_days,
            reserved_stock
        )
        VALUES (
            v_order_id,
            v_product.id,
            v_variant.id,
            v_product.name,
            v_variant.size_label,
            v_variant.color,
            v_variant.gender,
            v_quantity,
            v_product.price_cents,
            v_fulfillment,
            CASE
                WHEN v_fulfillment = 'preorder'
                THEN v_variant.preorder_delivery_days
                ELSE NULL
            END,
            0
        );

        v_subtotal :=
            v_subtotal
            + (
                v_product.price_cents::bigint
                * v_quantity::bigint
            );

        IF v_subtotal > 2147483647 THEN
            RAISE EXCEPTION
                'Order subtotal exceeds limit';
        END IF;

    END LOOP;


    -- ======================================
    -- VALIDATE ORDER TOTAL
    -- ======================================

    IF p_discount_cents::bigint >
        v_subtotal
        + p_shipping_cents::bigint
        + p_tax_cents::bigint
    THEN
        RAISE EXCEPTION
            'Discount exceeds order total';
    END IF;

    IF v_subtotal
       + p_shipping_cents::bigint
       + p_tax_cents::bigint > 2147483647
    THEN
        RAISE EXCEPTION
            'Order total exceeds limit';
    END IF;


    -- SAVE FINAL TOTAL

    UPDATE public.orders
    SET
        subtotal_cents = v_subtotal::integer,
        discount_cents = p_discount_cents,
        updated_at = now()
    WHERE id = v_order_id;

    SELECT to_jsonb(o)
    INTO v_result
    FROM public.orders o
    WHERE id = v_order_id;

    RETURN v_result;

END;
$function$;
CREATE OR REPLACE FUNCTION public.create_order_with_coupon(p_customer_name text, p_customer_phone text, p_customer_email text, p_shipping_address jsonb, p_source text, p_items jsonb, p_shipping_cents integer DEFAULT NULL::integer, p_discount_cents integer DEFAULT 0, p_tax_cents integer DEFAULT 0, p_payment_method text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_customer_profile_id uuid DEFAULT NULL::uuid, p_save_customer boolean DEFAULT false, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE
    v_order jsonb;
    v_order_id uuid;
    v_coupon_code text;
    v_shipping_cents integer;
    v_estimated_delivery timestamptz;

BEGIN

    -- ADMIN SECURITY

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
        USING ERRCODE = '42501';
    END IF;


    -- NORMALIZE COUPON

    v_coupon_code := NULLIF(
        upper(trim(p_coupon_code)),
        ''
    );


    -- PREVENT DISCOUNT STACKING

    IF v_coupon_code IS NOT NULL
       AND p_discount_cents > 0
    THEN
        RAISE EXCEPTION
            'Manual discounts cannot be combined with coupons';
    END IF;


    -- AUTOMATIC SHIPPING CALCULATION

    v_shipping_cents :=
        public.calculate_order_shipping(
            p_items,
            p_shipping_cents
        );


    -- CREATE ORDER AND CUSTOMER

    v_order := public.create_order_with_customer(
        p_customer_name,
        p_customer_phone,
        p_customer_email,
        p_shipping_address,
        p_source,
        p_items,
        v_shipping_cents,
        p_discount_cents,
        p_tax_cents,
        p_payment_method,
        p_notes,
        p_customer_profile_id,
        p_save_customer
    );


    -- VERIFY ORDER

    v_order_id := (v_order->>'id')::uuid;

    IF v_order_id IS NULL THEN
        RAISE EXCEPTION 'Order creation failed';
    END IF;


    -- APPLY COUPON

    IF v_coupon_code IS NOT NULL THEN

        v_order := public.apply_order_coupon(
            v_order_id,
            v_coupon_code
        );

    END IF;


    -- CALCULATE ESTIMATED DELIVERY

    v_estimated_delivery :=
        public.calculate_order_delivery(
            v_order_id
        );

    IF v_estimated_delivery IS NULL THEN
        RAISE EXCEPTION
            'Delivery calculation failed';
    END IF;


    -- SAVE ESTIMATED DELIVERY

    UPDATE public.orders AS o
    SET estimated_delivery_at =
            v_estimated_delivery,
        updated_at = now()
    WHERE o.id = v_order_id
    RETURNING to_jsonb(o)
    INTO v_order;


    -- RETURN FINAL ORDER

    RETURN v_order;

END;

$function$;
CREATE OR REPLACE FUNCTION public.create_order_with_customer(p_customer_name text, p_customer_phone text, p_customer_email text, p_shipping_address jsonb, p_source text, p_items jsonb, p_shipping_cents integer DEFAULT 0, p_discount_cents integer DEFAULT 0, p_tax_cents integer DEFAULT 0, p_payment_method text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_customer_profile_id uuid DEFAULT NULL::uuid, p_save_customer boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_customer public.customer_profiles%ROWTYPE;

    v_profile_id uuid;
    v_order_id uuid;
    v_order jsonb;

BEGIN

    -- ADMIN SECURITY

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN

        RAISE EXCEPTION 'Access denied'
        USING ERRCODE = '42501';

    END IF;


    -- VALIDATE CUSTOMER INFORMATION

    IF NULLIF(trim(p_customer_name), '') IS NULL
    THEN

        RAISE EXCEPTION
            'Customer name is required';

    END IF;


    IF p_shipping_address IS NULL

       OR jsonb_typeof(p_shipping_address)
          <> 'object'

       OR p_shipping_address = '{}'::jsonb

    THEN

        RAISE EXCEPTION
            'Shipping address is required';

    END IF;


    IF p_save_customer IS NULL THEN

        RAISE EXCEPTION
            'Invalid customer preference';

    END IF;


    -- PREVENT CONFLICTING CUSTOMER OPTIONS

    IF p_customer_profile_id IS NOT NULL

       AND p_save_customer

    THEN

        RAISE EXCEPTION
            'Select an existing customer or create a new one';

    END IF;


    -- EXISTING CUSTOMER

    IF p_customer_profile_id IS NOT NULL THEN

        SELECT *
        INTO v_customer

        FROM public.customer_profiles

        WHERE id = p_customer_profile_id

        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION
                'Customer not found';

        END IF;


        IF NOT v_customer.active THEN

            RAISE EXCEPTION
                'Customer is inactive';

        END IF;


        v_profile_id := v_customer.id;


    -- REGISTER NEW CUSTOMER

    ELSIF p_save_customer THEN

        INSERT INTO public.customer_profiles (

            full_name,
            phone,
            email,
            source,
            shipping_address,
            is_vip,
            active

        )

        VALUES (

            trim(p_customer_name),

            NULLIF(trim(p_customer_phone), ''),

            NULLIF(
                lower(trim(p_customer_email)),
                ''
            ),

            p_source,

            p_shipping_address,

            false,

            true

        )

        RETURNING id INTO v_profile_id;

    END IF;


    -- CREATE ORDER USING EXISTING FUNCTION

    v_order := public.create_order(

        p_customer_name,

        NULLIF(trim(p_customer_phone), ''),

        NULLIF(trim(p_customer_email), ''),

        p_shipping_address,

        p_source,

        p_items,

        p_shipping_cents,

        p_discount_cents,

        p_tax_cents,

        NULLIF(trim(p_payment_method), ''),

        p_notes

    );


    v_order_id := (v_order ->> 'id')::uuid;


    IF v_order_id IS NULL THEN

        RAISE EXCEPTION
            'Order creation failed';

    END IF;


    -- LINK CUSTOMER TO ORDER

    IF v_profile_id IS NOT NULL THEN

        v_order := public.link_order_customer(

            v_order_id,

            v_profile_id

        );

    END IF;


    RETURN v_order;

END;
$function$;
CREATE OR REPLACE FUNCTION public.create_order_with_environment(p_customer_name text, p_customer_phone text, p_customer_email text, p_shipping_address jsonb, p_source text, p_items jsonb, p_is_test boolean, p_shipping_cents integer DEFAULT NULL::integer, p_discount_cents integer DEFAULT 0, p_tax_cents integer DEFAULT 0, p_payment_method text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_customer_profile_id uuid DEFAULT NULL::uuid, p_save_customer boolean DEFAULT false, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order jsonb;
    v_order_id uuid;
    v_coupon_code text;
    v_shipping_cents integer;
    v_estimated_delivery timestamptz;

BEGIN

    -- ======================================
    -- 1. ADMIN SECURITY
    -- ======================================

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_is_test IS NULL THEN
        RAISE EXCEPTION
            'Order environment is required';
    END IF;

    IF p_save_customer IS NULL THEN
        RAISE EXCEPTION
            'Invalid customer preference';
    END IF;

    IF p_shipping_address IS NULL
       OR jsonb_typeof(p_shipping_address)
          <> 'object'
       OR p_shipping_address = '{}'::jsonb
    THEN
        RAISE EXCEPTION
            'Shipping address is required';
    END IF;


    -- ======================================
    -- 2. NORMALIZE COUPON
    -- ======================================

    v_coupon_code :=
        NULLIF(upper(trim(p_coupon_code)), '');

    IF v_coupon_code IS NOT NULL
       AND p_discount_cents > 0
    THEN
        RAISE EXCEPTION
            'Manual discounts cannot be combined with coupons';
    END IF;


    -- ======================================
    -- 3. LIVE ORDER CREATION
    -- ======================================

    IF p_is_test = false THEN

        RETURN public.create_order_with_coupon(
            p_customer_name,
            p_customer_phone,
            p_customer_email,
            p_shipping_address,
            p_source,
            p_items,
            p_shipping_cents,
            p_discount_cents,
            p_tax_cents,
            p_payment_method,
            p_notes,
            p_customer_profile_id,
            p_save_customer,
            v_coupon_code
        );

    END IF;


    -- ======================================
    -- 4. TEST CUSTOMER PROTECTION
    -- ======================================

    IF p_save_customer THEN

        RAISE EXCEPTION
            'TEST orders cannot register new customers';

    END IF;


    -- ======================================
    -- 5. AUTOMATIC SHIPPING
    -- ======================================

    v_shipping_cents :=
        public.calculate_order_shipping(
            p_items,
            p_shipping_cents
        );


    -- ======================================
    -- 6. CREATE IN TEST ENVIRONMENT
    -- ======================================

    v_order :=
        public.create_order_in_environment(
            p_customer_name,
            NULLIF(trim(p_customer_phone), ''),
            NULLIF(trim(p_customer_email), ''),
            p_shipping_address,
            p_source,
            p_items,
            v_shipping_cents,
            p_discount_cents,
            p_tax_cents,
            NULLIF(trim(p_payment_method), ''),
            p_notes,
            true
        );

    v_order_id := (v_order->>'id')::uuid;

    IF v_order_id IS NULL THEN
        RAISE EXCEPTION
            'Order creation failed';
    END IF;


    -- ======================================
    -- 7. OPTIONAL EXISTING CUSTOMER
    -- ======================================

    IF p_customer_profile_id IS NOT NULL THEN

        v_order :=
            public.link_order_customer(
                v_order_id,
                p_customer_profile_id
            );

    END IF;


    -- ======================================
    -- 8. APPLY COUPON IN TEST ENVIRONMENT
    -- ======================================

    IF v_coupon_code IS NOT NULL THEN

        v_order :=
            public.apply_order_coupon(
                v_order_id,
                v_coupon_code
            );

    END IF;


    -- ======================================
    -- 9. CALCULATE ESTIMATED DELIVERY
    -- ======================================

    v_estimated_delivery :=
        public.calculate_order_delivery(
            v_order_id
        );

    IF v_estimated_delivery IS NULL THEN

        RAISE EXCEPTION
            'Delivery calculation failed';

    END IF;


    -- ======================================
    -- 10. SAVE FINAL ORDER
    -- ======================================

    UPDATE public.orders AS o
    SET
        estimated_delivery_at =
            v_estimated_delivery,
        updated_at = now()
    WHERE o.id = v_order_id
    RETURNING to_jsonb(o)
    INTO v_order;

    RETURN v_order;

END;
$function$;
CREATE OR REPLACE FUNCTION public.get_cost_completeness(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

    v_profit jsonb;

    v_start_at timestamptz;

    v_end_at timestamptz;

    v_result jsonb;

BEGIN

    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Reuse existing financial period

    v_profit :=
        public.get_profit_performance(p_days);

    v_start_at :=
        (v_profit->>'start_at')::timestamptz;

    v_end_at :=
        (v_profit->>'end_at')::timestamptz;


    -- ======================================
    -- PRODUCT COST MONITORING
    -- ======================================

    WITH product_status AS (

        SELECT

            p.id AS product_id,

            p.name AS product_name,

            p.brand,

            p.model,

            p.active,

            c.purchase_cost_cents,

            CASE

                WHEN c.product_id IS NULL
                THEN 'missing_record'

                WHEN c.purchase_cost_cents IS NULL
                THEN 'missing_cost'

                ELSE 'configured'

            END AS cost_status

        FROM public.products p

        LEFT JOIN public.product_costs c

            ON c.product_id = p.id

    ),

    product_summary AS (

        SELECT

            COUNT(*) AS total_products,

            COUNT(*) FILTER (
                WHERE active
            ) AS active_products,

            COUNT(*) FILTER (
                WHERE cost_status = 'configured'
            ) AS configured_products,

            COUNT(*) FILTER (
                WHERE cost_status <> 'configured'
            ) AS missing_cost_products,

            COUNT(*) FILTER (
                WHERE active
                  AND cost_status <> 'configured'
            ) AS active_missing_cost_products,

            COUNT(*) FILTER (
                WHERE cost_status = 'missing_record'
            ) AS missing_cost_records,

            COUNT(*) FILTER (
                WHERE purchase_cost_cents = 0
            ) AS zero_cost_products

        FROM product_status

    ),


    -- ======================================
    -- ELIGIBLE LIVE ORDER MONITORING
    -- ======================================

    eligible_orders AS (

        SELECT *

        FROM public.analytics_order_financials

        WHERE payment_status = 'paid'

          AND status = 'delivered'

          AND paid_at >= v_start_at

          AND paid_at < v_end_at

    ),

    item_status AS (

        SELECT

            i.order_id,

            COUNT(*) AS total_item_lines,

            COUNT(*) FILTER (

                WHERE c.unit_purchase_cost_cents
                    IS NULL

            ) AS missing_item_cost_lines,

            COUNT(*) FILTER (

                WHERE c.order_item_id IS NULL

            ) AS missing_item_cost_records

        FROM public.order_items i

        JOIN eligible_orders o

            ON o.order_id = i.order_id

        LEFT JOIN public.order_item_costs c

            ON c.order_item_id = i.id

        GROUP BY i.order_id

    ),

    order_status AS (

        SELECT

            o.order_id,

            o.order_number,

            o.source,

            o.status,

            o.payment_status,

            o.paid_at,

            o.net_sales_cents,

            o.costs_complete,

            COALESCE(i.total_item_lines, 0)
                AS total_item_lines,

            COALESCE(i.missing_item_cost_lines, 0)
                AS missing_item_cost_lines,

            COALESCE(i.missing_item_cost_records, 0)
                AS missing_item_cost_records,

            (
                COALESCE(i.total_item_lines, 0) = 0
            ) AS missing_order_items,

            (
                o.product_cost_cents IS NULL
            ) AS missing_product_cost,

            (
                o.actual_shipping_cost_cents IS NULL
            ) AS missing_shipping_cost,

            (
                o.payment_fee_cents IS NULL
            ) AS missing_payment_fee,

            (
                o.other_expenses_cents IS NULL
            ) AS missing_other_expenses,

            (
                e.order_id IS NULL
            ) AS missing_expense_record

        FROM eligible_orders o

        LEFT JOIN item_status i

            ON i.order_id = o.order_id

        LEFT JOIN public.order_expenses e

            ON e.order_id = o.order_id

    ),

    order_summary AS (

        SELECT

            COUNT(*) AS eligible_orders,

            COUNT(*) FILTER (
                WHERE costs_complete
            ) AS complete_orders,

            COUNT(*) FILTER (
                WHERE NOT costs_complete
            ) AS incomplete_orders,

            COUNT(*) FILTER (
                WHERE missing_product_cost
            ) AS orders_missing_product_cost,

            COUNT(*) FILTER (
                WHERE missing_shipping_cost
            ) AS orders_missing_shipping_cost,

            COUNT(*) FILTER (
                WHERE missing_payment_fee
            ) AS orders_missing_payment_fee,

            COUNT(*) FILTER (
                WHERE missing_other_expenses
            ) AS orders_missing_other_expenses,

            COUNT(*) FILTER (
                WHERE missing_expense_record
            ) AS orders_missing_expense_record,

            COUNT(*) FILTER (
                WHERE missing_order_items
            ) AS orders_missing_items,

            COALESCE(
                SUM(missing_item_cost_lines), 0
            ) AS missing_item_cost_lines,

            COALESCE(
                SUM(missing_item_cost_records), 0
            ) AS missing_item_cost_records,

            COALESCE(

                SUM(net_sales_cents)
                FILTER (WHERE NOT costs_complete),

                0

            ) AS incomplete_order_revenue_cents

        FROM order_status

    )


    -- ======================================
    -- FINAL FINANCIAL HEALTH REPORT
    -- ======================================

    SELECT jsonb_build_object(

        'environment', 'LIVE',

        'currency', 'USD',

        'days', p_days,

        'timezone', v_profit->>'timezone',

        'start_date', v_profit->>'start_date',

        'end_date', v_profit->>'end_date',

        'start_at', v_start_at,

        'end_at', v_end_at,

        'order_basis', 'paid_and_delivered',

        'date_basis', 'paid_at',


        -- Product cost configuration

        'products',

        (

            SELECT

                to_jsonb(p)

                || jsonb_build_object(

                    'coverage_percent',

                    CASE

                        WHEN total_products = 0
                        THEN NULL::numeric

                        ELSE ROUND(

                            configured_products
                            * 100.0

                            / total_products,

                            2

                        )

                    END,

                    'configuration_status',

                    CASE

                        WHEN total_products = 0
                        THEN 'no_products'

                        WHEN missing_cost_products > 0
                        THEN 'missing_costs'

                        ELSE 'complete'

                    END

                )

            FROM product_summary p

        ),


        -- Order financial completeness

        'orders',

        (

            SELECT

                to_jsonb(o)

                || jsonb_build_object(

                    'coverage_percent',

                    CASE

                        WHEN eligible_orders = 0
                        THEN NULL::numeric

                        ELSE ROUND(

                            complete_orders
                            * 100.0

                            / eligible_orders,

                            2

                        )

                    END,

                    'financial_status',

                    CASE

                        WHEN eligible_orders = 0
                        THEN 'no_eligible_orders'

                        WHEN incomplete_orders > 0
                        THEN 'missing_costs'

                        ELSE 'complete'

                    END

                )

            FROM order_summary o

        ),


        -- Product alerts

        'product_alerts',

        (

            SELECT COALESCE(

                jsonb_agg(

                    to_jsonb(p)

                    ORDER BY

                        p.active DESC,

                        p.product_name,

                        p.product_id

                ),

                '[]'::jsonb

            )

            FROM (

                SELECT *

                FROM product_status

                WHERE cost_status <> 'configured'

                ORDER BY

                    active DESC,

                    product_name,

                    product_id

                LIMIT 100

            ) p

        ),


        -- Order alerts

        'order_alerts',

        (

            SELECT COALESCE(

                jsonb_agg(

                    to_jsonb(o)

                    ORDER BY

                        o.paid_at DESC,

                        o.order_id

                ),

                '[]'::jsonb

            )

            FROM (

                SELECT *

                FROM order_status

                WHERE NOT costs_complete

                ORDER BY

                    paid_at DESC,

                    order_id

                LIMIT 100

            ) o

        ),


        -- Alert list limits

        'alert_limit', 100,

        'product_alerts_truncated',

        (

            SELECT missing_cost_products > 100

            FROM product_summary

        ),

        'order_alerts_truncated',

        (

            SELECT incomplete_orders > 100

            FROM order_summary

        ),


        -- Overall financial health

        'health_status',

        CASE

            WHEN EXISTS (

                SELECT 1

                FROM order_summary

                WHERE incomplete_orders > 0

            )

            THEN 'financial_attention_required'


            WHEN EXISTS (

                SELECT 1

                FROM product_summary

                WHERE missing_cost_products > 0

            )

            THEN 'product_configuration_required'


            WHEN EXISTS (

                SELECT 1

                FROM product_summary

                WHERE total_products = 0

            )

            THEN 'no_products'


            WHEN EXISTS (

                SELECT 1

                FROM order_summary

                WHERE eligible_orders = 0

            )

            THEN 'ready_no_sales'


            ELSE 'healthy'

        END

    )

    INTO v_result;


    RETURN v_result;

END;

$function$;
CREATE OR REPLACE FUNCTION public.get_dashboard_financials(p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE
    v_result jsonb;

BEGIN

    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('dashboard',false))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Validate selected period

    IF p_start_at IS NOT NULL
       AND p_end_at IS NOT NULL
       AND p_start_at >= p_end_at
    THEN

        RAISE EXCEPTION
            'Invalid financial date range';

    END IF;


    -- Financial calculations

    WITH financials AS (

        SELECT *
        FROM public.analytics_order_financials

    ),

    created_orders AS (

        SELECT *
        FROM financials
        WHERE
            (p_start_at IS NULL
             OR created_at >= p_start_at)
        AND
            (p_end_at IS NULL
             OR created_at < p_end_at)

    ),

    paid_orders AS (

        SELECT *
        FROM financials
        WHERE payment_status = 'paid'
        AND
            (p_start_at IS NULL
             OR paid_at >= p_start_at)
        AND
            (p_end_at IS NULL
             OR paid_at < p_end_at)

    ),

    refunded_orders AS (

        SELECT *
        FROM financials
        WHERE payment_status = 'refunded'
        AND
            (p_start_at IS NULL
             OR refunded_at >= p_start_at)
        AND
            (p_end_at IS NULL
             OR refunded_at < p_end_at)

    ),

    delivered_paid AS (

        SELECT *
        FROM paid_orders
        WHERE status = 'delivered'

    )

    SELECT jsonb_build_object(

        'currency', 'USD',

        'environment', 'LIVE',

        'start_at', p_start_at,

        'end_at', p_end_at,


        -- Order statistics

        'total_orders',
        (SELECT COUNT(*)
         FROM created_orders),

        'cancelled_orders',
        (SELECT COUNT(*)
         FROM created_orders
         WHERE status = 'cancelled'),

        'delivered_orders',
        (SELECT COUNT(*)
         FROM created_orders
         WHERE status = 'delivered'),

        'paid_orders',
        (SELECT COUNT(*)
         FROM paid_orders),

        'pending_payments',
        (SELECT COUNT(*)
         FROM created_orders
         WHERE payment_status = 'unpaid'
           AND status <> 'cancelled'),

        'pending_payment_cents',
        (SELECT COALESCE(SUM(total_cents), 0)
         FROM created_orders
         WHERE payment_status = 'unpaid'
           AND status <> 'cancelled'),


        -- Revenue statistics

        'gross_product_sales_cents',
        (SELECT COALESCE(SUM(subtotal_cents), 0)
         FROM paid_orders),

        'shipping_revenue_cents',
        (SELECT COALESCE(SUM(shipping_cents), 0)
         FROM paid_orders),

        'discounts_cents',
        (SELECT COALESCE(SUM(discount_cents), 0)
         FROM paid_orders),

        'taxes_collected_cents',
        (SELECT COALESCE(SUM(tax_cents), 0)
         FROM paid_orders),

        'net_paid_sales_cents',
        (SELECT COALESCE(SUM(net_sales_cents), 0)
         FROM paid_orders),

        'recorded_paid_cents',
        (SELECT COALESCE(SUM(recorded_paid_cents), 0)
         FROM paid_orders),

        'refunded_cents',
        (SELECT COALESCE(SUM(refunded_cents), 0)
         FROM refunded_orders),

        'refunded_orders',
        (SELECT COUNT(*)
         FROM refunded_orders),

        'cancelled_paid_cents',
        (SELECT COALESCE(SUM(recorded_paid_cents), 0)
         FROM paid_orders
         WHERE status = 'cancelled'),

        'average_paid_order_cents',
        (SELECT COALESCE(
            ROUND(AVG(total_cents)), 0
         )
         FROM paid_orders),


        -- Product and expense statistics
        -- Paid and delivered orders only

        'profit_eligible_orders',
        (SELECT COUNT(*)
         FROM delivered_paid),

        'orders_with_complete_costs',
        (SELECT COUNT(*)
         FROM delivered_paid
         WHERE costs_complete = true),

        'orders_with_missing_costs',
        (SELECT COUNT(*)
         FROM delivered_paid
         WHERE costs_complete = false),

        'known_product_cost_cents',
        (SELECT COALESCE(SUM(product_cost_cents), 0)
         FROM delivered_paid),

        'known_shipping_expenses_cents',
        (SELECT COALESCE(
            SUM(actual_shipping_cost_cents), 0
         )
         FROM delivered_paid),

        'known_payment_fees_cents',
        (SELECT COALESCE(SUM(payment_fee_cents), 0)
         FROM delivered_paid),

        'known_other_expenses_cents',
        (SELECT COALESCE(SUM(other_expenses_cents), 0)
         FROM delivered_paid),


        -- Profit protection
        -- Never treat missing costs as zero

        'order_profit_cents',

        CASE

            WHEN EXISTS (
                SELECT 1
                FROM delivered_paid
                WHERE costs_complete = false
            )
            THEN NULL::numeric

            ELSE (
                SELECT COALESCE(
                    SUM(order_profit_cents), 0
                )
                FROM delivered_paid
            )

        END,


        -- Weighted profit margin

        'profit_margin_percent',

        CASE

            WHEN EXISTS (
                SELECT 1
                FROM delivered_paid
                WHERE costs_complete = false
            )
            THEN NULL::numeric

            ELSE (

                SELECT ROUND(
                    SUM(order_profit_cents)
                    * 100.0
                    / NULLIF(SUM(net_sales_cents), 0),
                    2
                )
                FROM delivered_paid

            )

        END

    )

    INTO v_result;

    RETURN v_result;

END;

$function$;
CREATE OR REPLACE FUNCTION public.get_expense_breakdown(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

    v_profit jsonb;

    v_start_at timestamptz;

    v_end_at timestamptz;

    v_result jsonb;

BEGIN

    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Reuse existing profit engine

    v_profit :=
        public.get_profit_performance(p_days);

    v_start_at :=
        (v_profit->>'start_at')::timestamptz;

    v_end_at :=
        (v_profit->>'end_at')::timestamptz;


    -- ======================================
    -- ELIGIBLE LIVE ORDERS
    -- ======================================

    WITH eligible_orders AS (

        SELECT *

        FROM public.analytics_order_financials

        WHERE payment_status = 'paid'

          AND status = 'delivered'

          AND paid_at >= v_start_at

          AND paid_at < v_end_at

    ),


    -- ======================================
    -- EXPENSE CATEGORIES
    -- ======================================

    categories AS (

        SELECT *

        FROM (

            VALUES

                ('product_costs',
                 'Product Costs', 1),

                ('shipping_expenses',
                 'Shipping Expenses', 2),

                ('payment_fees',
                 'Payment Fees', 3),

                ('other_expenses',
                 'Other Expenses', 4)

        ) AS c(
            category,
            category_name,
            display_order
        )

    ),


    -- ======================================
    -- EXPENSE RECORDS
    -- ======================================

    expense_records AS (

        SELECT

            o.order_id,

            e.category,

            e.amount_cents

        FROM eligible_orders o

        CROSS JOIN LATERAL (

            VALUES

                (
                    'product_costs',
                    o.product_cost_cents::numeric
                ),

                (
                    'shipping_expenses',
                    o.actual_shipping_cost_cents::numeric
                ),

                (
                    'payment_fees',
                    o.payment_fee_cents::numeric
                ),

                (
                    'other_expenses',
                    o.other_expenses_cents::numeric
                )

        ) AS e(
            category,
            amount_cents
        )

    ),


    -- ======================================
    -- CATEGORY STATISTICS
    -- ======================================

    expense_summary AS (

        SELECT

            category,

            COUNT(*) AS eligible_orders,

            COUNT(amount_cents)
                AS known_orders,

            COUNT(*) FILTER (
                WHERE amount_cents IS NULL
            ) AS missing_orders,

            COUNT(*) FILTER (
                WHERE amount_cents = 0
            ) AS zero_cost_orders,

            COALESCE(
                SUM(amount_cents), 0
            ) AS known_amount_cents,

            ROUND(
                AVG(amount_cents), 2
            ) AS average_known_cost_cents

        FROM expense_records

        GROUP BY category

    ),

    category_results AS (

        SELECT

            c.category,

            c.category_name,

            c.display_order,

            COALESCE(s.eligible_orders, 0)
                AS eligible_orders,

            COALESCE(s.known_orders, 0)
                AS known_orders,

            COALESCE(s.missing_orders, 0)
                AS missing_orders,

            COALESCE(s.zero_cost_orders, 0)
                AS zero_cost_orders,

            COALESCE(s.known_amount_cents, 0)
                AS known_amount_cents,

            s.average_known_cost_cents,

            CASE

                WHEN COALESCE(
                    s.missing_orders, 0
                ) > 0

                THEN NULL::numeric

                ELSE COALESCE(
                    s.known_amount_cents, 0
                )

            END AS total_amount_cents,

            CASE

                WHEN COALESCE(
                    s.eligible_orders, 0
                ) = 0

                THEN NULL::numeric

                ELSE ROUND(

                    s.known_orders * 100.0

                    / s.eligible_orders,

                    2

                )

            END AS completeness_percent

        FROM categories c

        LEFT JOIN expense_summary s

            ON s.category = c.category

    ),


    -- ======================================
    -- EXPENSE TOTALS
    -- ======================================

    expense_totals AS (

        SELECT

            COALESCE(
                SUM(known_amount_cents), 0
            ) AS known_expenses_cents,

            COALESCE(
                SUM(missing_orders), 0
            ) AS missing_expense_fields,

            CASE

                WHEN SUM(missing_orders) > 0

                THEN NULL::numeric

                ELSE COALESCE(
                    SUM(total_amount_cents), 0
                )

            END AS total_expenses_cents

        FROM category_results

    ),


    -- ======================================
    -- EXPENSE SHARE PERCENTAGES
    -- ======================================

    final_categories AS (

        SELECT

            c.*,

            CASE

                WHEN t.missing_expense_fields > 0

                  OR t.total_expenses_cents = 0

                THEN NULL::numeric

                ELSE ROUND(

                    c.total_amount_cents * 100.0

                    / NULLIF(
                        t.total_expenses_cents, 0
                    ),

                    2

                )

            END AS expense_share_percent,

            CASE

                WHEN t.known_expenses_cents = 0

                THEN NULL::numeric

                ELSE ROUND(

                    c.known_amount_cents * 100.0

                    / NULLIF(
                        t.known_expenses_cents, 0
                    ),

                    2

                )

            END AS known_expense_share_percent

        FROM category_results c

        CROSS JOIN expense_totals t

    )


    -- ======================================
    -- FINAL EXPENSE REPORT
    -- ======================================

    SELECT jsonb_build_object(

        'environment', 'LIVE',

        'currency', 'USD',

        'days', p_days,

        'timezone', v_profit->>'timezone',

        'start_date', v_profit->>'start_date',

        'end_date', v_profit->>'end_date',

        'start_at', v_start_at,

        'end_at', v_end_at,

        'expense_basis', 'paid_and_delivered',

        'date_basis', 'paid_at',


        -- Expense categories

        'categories',

        (

            SELECT jsonb_agg(

                to_jsonb(c)

                ORDER BY c.display_order

            )

            FROM final_categories c

        ),


        -- Expense totals

        'totals',

        (

            SELECT jsonb_build_object(

                'eligible_orders',

                (
                    v_profit #>>
                    '{totals,eligible_orders}'
                )::bigint,

                'complete_orders',

                (
                    v_profit #>>
                    '{totals,complete_orders}'
                )::bigint,

                'incomplete_orders',

                (
                    v_profit #>>
                    '{totals,incomplete_orders}'
                )::bigint,

                'eligible_revenue_cents',

                (
                    v_profit #>>
                    '{totals,eligible_revenue_cents}'
                )::numeric,

                'known_expenses_cents',

                known_expenses_cents,

                'total_expenses_cents',

                total_expenses_cents,

                'missing_expense_fields',

                missing_expense_fields,

                'order_profit_cents',

                (
                    v_profit #>>
                    '{totals,order_profit_cents}'
                )::numeric,

                'profit_margin_percent',

                (
                    v_profit #>>
                    '{totals,profit_margin_percent}'
                )::numeric,

                'expense_status',

                v_profit #>>
                    '{totals,profit_status}',

                'expense_to_revenue_percent',

                CASE

                    WHEN total_expenses_cents
                         IS NULL

                      OR (
                          v_profit #>>
                          '{totals,eligible_revenue_cents}'
                      )::numeric <= 0

                    THEN NULL::numeric

                    ELSE ROUND(

                        total_expenses_cents
                        * 100.0

                        / NULLIF(

                            (
                                v_profit #>>
                                '{totals,eligible_revenue_cents}'
                            )::numeric,

                            0

                        ),

                        2

                    )

                END

            )

            FROM expense_totals

        ),


        -- Largest expense category
        -- Only available with complete costs

        'largest_expense_category',

        (

            SELECT jsonb_build_object(

                'category', c.category,

                'category_name',
                c.category_name,

                'amount_cents',
                c.total_amount_cents,

                'expense_share_percent',
                c.expense_share_percent

            )

            FROM final_categories c

            CROSS JOIN expense_totals t

            WHERE t.missing_expense_fields = 0

              AND c.total_amount_cents > 0

            ORDER BY

                c.total_amount_cents DESC,

                c.display_order ASC

            LIMIT 1

        )

    )

    INTO v_result;


    RETURN v_result;

END;

$function$;
CREATE OR REPLACE FUNCTION public.get_profit_performance(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

    v_period jsonb;

    v_start_at timestamptz;

    v_end_at timestamptz;

    v_timezone text;

    v_start_date date;

    v_result jsonb;

BEGIN

    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Reuse existing sales calendar

    v_period :=
        public.get_sales_performance(p_days);

    v_start_at :=
        (v_period->>'start_at')::timestamptz;

    v_end_at :=
        (v_period->>'end_at')::timestamptz;

    v_start_date :=
        (v_period->>'start_date')::date;

    v_timezone :=
        v_period->>'timezone';


    -- ======================================
    -- PROFIT ELIGIBLE ORDERS
    -- ======================================

    WITH eligible_orders AS (

        SELECT *

        FROM public.analytics_order_financials

        WHERE payment_status = 'paid'

          AND status = 'delivered'

          AND paid_at >= v_start_at

          AND paid_at < v_end_at

    ),

    summary AS (

        SELECT

            COUNT(*) AS eligible_orders,

            COUNT(*) FILTER (
                WHERE costs_complete
            ) AS complete_orders,

            COUNT(*) FILTER (
                WHERE NOT costs_complete
            ) AS incomplete_orders,

            COALESCE(
                SUM(net_sales_cents), 0
            ) AS eligible_revenue_cents,

            COALESCE(

                SUM(net_sales_cents)
                FILTER (WHERE costs_complete),

                0

            ) AS complete_revenue_cents,

            COALESCE(

                SUM(net_sales_cents)
                FILTER (WHERE NOT costs_complete),

                0

            ) AS incomplete_revenue_cents,

            COALESCE(
                SUM(product_cost_cents), 0
            ) AS known_product_cost_cents,

            COALESCE(
                SUM(actual_shipping_cost_cents), 0
            ) AS known_shipping_cost_cents,

            COALESCE(
                SUM(payment_fee_cents), 0
            ) AS known_payment_fee_cents,

            COALESCE(
                SUM(other_expenses_cents), 0
            ) AS known_other_expenses_cents,

            COALESCE(
                SUM(order_profit_cents), 0
            ) AS complete_order_profit_cents,

            COUNT(*) FILTER (
                WHERE order_profit_cents > 0
            ) AS profitable_orders,

            COUNT(*) FILTER (
                WHERE order_profit_cents < 0
            ) AS loss_orders,

            COUNT(*) FILTER (
                WHERE order_profit_cents = 0
            ) AS break_even_orders

        FROM eligible_orders

    ),


    -- ======================================
    -- DAILY PROFIT CALENDAR
    -- ======================================

    calendar AS (

        SELECT

            v_start_date + g.day_number
                AS profit_date

        FROM generate_series(

            0,
            p_days - 1

        ) AS g(day_number)

    ),

    daily_profit AS (

        SELECT

            (paid_at AT TIME ZONE
                v_timezone)::date AS profit_date,

            COUNT(*) AS eligible_orders,

            COUNT(*) FILTER (
                WHERE costs_complete
            ) AS complete_orders,

            COUNT(*) FILTER (
                WHERE NOT costs_complete
            ) AS incomplete_orders,

            SUM(net_sales_cents)
                AS net_sales_cents,

            CASE

                WHEN COUNT(*) FILTER (
                    WHERE NOT costs_complete
                ) > 0

                THEN NULL::numeric

                ELSE SUM(total_cost_cents)

            END AS total_expenses_cents,

            CASE

                WHEN COUNT(*) FILTER (
                    WHERE NOT costs_complete
                ) > 0

                THEN NULL::numeric

                ELSE SUM(order_profit_cents)

            END AS order_profit_cents,

            CASE

                WHEN COUNT(*) FILTER (
                    WHERE NOT costs_complete
                ) > 0

                OR SUM(net_sales_cents) <= 0

                THEN NULL::numeric

                ELSE ROUND(

                    SUM(order_profit_cents)
                    * 100.0

                    / NULLIF(
                        SUM(net_sales_cents), 0
                    ),

                    2

                )

            END AS profit_margin_percent

        FROM eligible_orders

        GROUP BY 1

    ),

    daily_results AS (

        SELECT

            c.profit_date,

            COALESCE(d.eligible_orders, 0)
                AS eligible_orders,

            COALESCE(d.complete_orders, 0)
                AS complete_orders,

            COALESCE(d.incomplete_orders, 0)
                AS incomplete_orders,

            COALESCE(d.net_sales_cents, 0)
                AS net_sales_cents,

            CASE

                WHEN d.profit_date IS NULL
                THEN 0::numeric

                ELSE d.total_expenses_cents

            END AS total_expenses_cents,

            CASE

                WHEN d.profit_date IS NULL
                THEN 0::numeric

                ELSE d.order_profit_cents

            END AS order_profit_cents,

            d.profit_margin_percent

        FROM calendar c

        LEFT JOIN daily_profit d

            ON d.profit_date = c.profit_date

    )


    -- ======================================
    -- FINAL PROFIT REPORT
    -- ======================================

    SELECT jsonb_build_object(

        'environment', 'LIVE',

        'currency', 'USD',

        'days', p_days,

        'timezone', v_timezone,

        'start_date', v_period->>'start_date',

        'end_date', v_period->>'end_date',

        'start_at', v_start_at,

        'end_at', v_end_at,

        'profit_basis', 'paid_and_delivered',

        'date_basis', 'paid_at',


        -- Financial summary

        'totals',

        (

            SELECT

                to_jsonb(s)

                || jsonb_build_object(

                    'profit_status',

                    CASE

                        WHEN eligible_orders = 0
                        THEN 'no_eligible_orders'

                        WHEN incomplete_orders > 0
                        THEN 'missing_costs'

                        ELSE 'complete'

                    END,


                    'known_expenses_cents',

                    known_product_cost_cents

                    + known_shipping_cost_cents

                    + known_payment_fee_cents

                    + known_other_expenses_cents,


                    'total_expenses_cents',

                    CASE

                        WHEN incomplete_orders > 0
                        THEN NULL::numeric

                        ELSE

                            known_product_cost_cents

                            + known_shipping_cost_cents

                            + known_payment_fee_cents

                            + known_other_expenses_cents

                    END,


                    'order_profit_cents',

                    CASE

                        WHEN incomplete_orders > 0
                        THEN NULL::numeric

                        ELSE complete_order_profit_cents

                    END,


                    'profit_margin_percent',

                    CASE

                        WHEN incomplete_orders > 0

                          OR eligible_revenue_cents <= 0

                        THEN NULL::numeric

                        ELSE ROUND(

                            complete_order_profit_cents
                            * 100.0

                            / NULLIF(
                                eligible_revenue_cents,
                                0
                            ),

                            2

                        )

                    END,


                    'cost_completeness_percent',

                    CASE

                        WHEN eligible_orders = 0
                        THEN NULL::numeric

                        ELSE ROUND(

                            complete_orders
                            * 100.0

                            / eligible_orders,

                            2

                        )

                    END

                )

            FROM summary s

        ),


        -- Daily profit chart

        'daily',

        (

            SELECT COALESCE(

                jsonb_agg(

                    to_jsonb(d)

                    ORDER BY d.profit_date

                ),

                '[]'::jsonb

            )

            FROM daily_results d

        )

    )

    INTO v_result;


    RETURN v_result;

END;

$function$;
CREATE OR REPLACE FUNCTION public.get_sales_channels_performance(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

    v_period jsonb;

    v_start_at timestamptz;

    v_end_at timestamptz;

    v_result jsonb;

BEGIN

    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Reuse existing sales period engine

    v_period :=
        public.get_sales_performance(p_days);

    v_start_at :=
        (v_period->>'start_at')::timestamptz;

    v_end_at :=
        (v_period->>'end_at')::timestamptz;


    -- ======================================
    -- SALES CHANNELS
    -- ======================================

    WITH channels AS (

        SELECT *

        FROM (

            VALUES

                ('ios', 'iOS App', 1),

                ('android', 'Android App', 2),

                ('instagram', 'Instagram', 3),

                ('whatsapp', 'WhatsApp', 4),

                ('website', 'Website', 5),

                ('manual', 'Manual Orders', 6),

                ('other', 'Other', 7)

        ) AS c(
            source,
            channel_name,
            display_order
        )

    ),

    financials AS (

        SELECT

            a.*,

            CASE

                WHEN a.source IN (
                    'ios',
                    'android',
                    'instagram',
                    'whatsapp',
                    'website',
                    'manual'
                )

                THEN a.source

                ELSE 'other'

            END AS channel_source

        FROM public.analytics_sales_channels a

    ),

    created_orders AS (

        SELECT

            channel_source,

            COUNT(*) AS total_orders,

            COUNT(*) FILTER (
                WHERE status = 'cancelled'
            ) AS cancelled_orders,

            COUNT(*) FILTER (
                WHERE status = 'delivered'
            ) AS delivered_orders,

            COUNT(*) FILTER (
                WHERE payment_status = 'unpaid'
                  AND status <> 'cancelled'
            ) AS pending_payments

        FROM financials

        WHERE created_at >= v_start_at
          AND created_at < v_end_at

        GROUP BY channel_source

    ),

    paid_orders AS (

        SELECT

            channel_source,

            COUNT(*) AS paid_orders,

            SUM(subtotal_cents)
                AS gross_sales_cents,

            SUM(shipping_cents)
                AS shipping_revenue_cents,

            SUM(discount_cents)
                AS discounts_cents,

            SUM(tax_cents)
                AS taxes_cents,

            SUM(net_paid_sales_cents)
                AS net_paid_sales_cents,

            SUM(total_cents)
                AS recorded_paid_cents,

            COALESCE(

                SUM(total_cents) FILTER (
                    WHERE status = 'cancelled'
                ),

                0

            ) AS cancelled_paid_cents,

            ROUND(AVG(total_cents))
                AS average_paid_order_cents

        FROM financials

        WHERE payment_status = 'paid'
          AND paid_at >= v_start_at
          AND paid_at < v_end_at

        GROUP BY channel_source

    ),

    refunded_orders AS (

        SELECT

            channel_source,

            COUNT(*) AS refunded_orders,

            SUM(refunded_cents)
                AS refunded_cents

        FROM financials

        WHERE payment_status = 'refunded'
          AND refunded_at >= v_start_at
          AND refunded_at < v_end_at

        GROUP BY channel_source

    ),

    channel_results AS (

        SELECT

            c.source,

            c.channel_name,

            c.display_order,

            COALESCE(o.total_orders, 0)
                AS total_orders,

            COALESCE(o.cancelled_orders, 0)
                AS cancelled_orders,

            COALESCE(o.delivered_orders, 0)
                AS delivered_orders,

            COALESCE(o.pending_payments, 0)
                AS pending_payments,

            COALESCE(p.paid_orders, 0)
                AS paid_orders,

            COALESCE(p.gross_sales_cents, 0)
                AS gross_sales_cents,

            COALESCE(p.shipping_revenue_cents, 0)
                AS shipping_revenue_cents,

            COALESCE(p.discounts_cents, 0)
                AS discounts_cents,

            COALESCE(p.taxes_cents, 0)
                AS taxes_cents,

            COALESCE(p.net_paid_sales_cents, 0)
                AS net_paid_sales_cents,

            COALESCE(p.recorded_paid_cents, 0)
                AS recorded_paid_cents,

            COALESCE(p.cancelled_paid_cents, 0)
                AS cancelled_paid_cents,

            COALESCE(p.average_paid_order_cents, 0)
                AS average_paid_order_cents,

            COALESCE(r.refunded_orders, 0)
                AS refunded_orders,

            COALESCE(r.refunded_cents, 0)
                AS refunded_cents

        FROM channels c

        LEFT JOIN created_orders o
            ON o.channel_source = c.source

        LEFT JOIN paid_orders p
            ON p.channel_source = c.source

        LEFT JOIN refunded_orders r
            ON r.channel_source = c.source

    ),

    channel_totals AS (

        SELECT

            COALESCE(
                SUM(net_paid_sales_cents),
                0
            ) AS total_net_sales,

            COALESCE(
                SUM(recorded_paid_cents),
                0
            ) AS total_recorded_paid,

            COALESCE(
                SUM(total_orders),
                0
            ) AS total_orders,

            COALESCE(
                SUM(paid_orders),
                0
            ) AS total_paid_orders,

            COALESCE(
                SUM(refunded_cents),
                0
            ) AS total_refunded

        FROM channel_results

    ),

    final_channels AS (

        SELECT

            c.*,

            COALESCE(

                ROUND(

                    c.net_paid_sales_cents
                        ::numeric * 100

                    / NULLIF(
                        t.total_net_sales,
                        0
                    ),

                    2

                ),

                0

            ) AS sales_share_percent

        FROM channel_results c

        CROSS JOIN channel_totals t

    )

    SELECT jsonb_build_object(

        'environment', 'LIVE',

        'currency', 'USD',

        'days', p_days,

        'timezone', v_period->>'timezone',

        'start_date', v_period->>'start_date',

        'end_date', v_period->>'end_date',

        'start_at', v_start_at,

        'end_at', v_end_at,


        -- All channel statistics

        'channels',

        (

            SELECT jsonb_agg(

                to_jsonb(c)

                ORDER BY c.display_order

            )

            FROM final_channels c

        ),


        -- Overall sales totals

        'totals',

        (

            SELECT jsonb_build_object(

                'total_orders',
                total_orders,

                'paid_orders',
                total_paid_orders,

                'net_paid_sales_cents',
                total_net_sales,

                'recorded_paid_cents',
                total_recorded_paid,

                'refunded_cents',
                total_refunded,

                'average_paid_order_cents',

                COALESCE(

                    ROUND(

                        total_recorded_paid::numeric

                        / NULLIF(
                            total_paid_orders,
                            0
                        )

                    ),

                    0

                )

            )

            FROM channel_totals

        ),


        -- Best performing channel
        -- NULL when no positive sales exist

        'top_channel',

        (

            SELECT jsonb_build_object(

                'source', source,

                'channel_name', channel_name,

                'net_paid_sales_cents',
                net_paid_sales_cents,

                'paid_orders',
                paid_orders,

                'sales_share_percent',
                sales_share_percent

            )

            FROM final_channels

            WHERE net_paid_sales_cents > 0

            ORDER BY

                net_paid_sales_cents DESC,

                paid_orders DESC,

                display_order ASC

            LIMIT 1

        )

    )

    INTO v_result;


    RETURN v_result;

END;

$function$;
CREATE OR REPLACE FUNCTION public.get_sales_performance(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

    v_timezone text;

    v_today date;

    v_start_date date;

    v_start_at timestamptz;

    v_end_at timestamptz;

    v_result jsonb;

BEGIN

    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',false) or public.has_admin_access('dashboard',false))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Validate requested period

    IF p_days IS NULL
       OR p_days < 1
       OR p_days > 366
    THEN

        RAISE EXCEPTION
            'Sales period must be between 1 and 366 days';

    END IF;


    -- Read store timezone

    SELECT timezone

    INTO v_timezone

    FROM public.store_settings

    WHERE id = 1;


    IF v_timezone IS NULL THEN

        RAISE EXCEPTION
            'Store timezone not configured';

    END IF;


    -- Calculate local calendar dates

    v_today :=
        (now() AT TIME ZONE v_timezone)::date;

    v_start_date :=
        v_today - (p_days - 1);

    v_start_at :=
        v_start_date::timestamp
        AT TIME ZONE v_timezone;

    v_end_at :=
        (v_today + 1)::timestamp
        AT TIME ZONE v_timezone;


    -- ======================================
    -- DAILY SALES CALCULATIONS
    -- ======================================

    WITH calendar AS (

        SELECT
            v_start_date + g.day_number
                AS sales_date

        FROM generate_series(
            0,
            p_days - 1
        ) AS g(day_number)

    ),

    created_daily AS (

        SELECT

            (created_at AT TIME ZONE
                v_timezone)::date AS sales_date,

            COUNT(*) AS total_orders,

            COUNT(*) FILTER (
                WHERE status = 'cancelled'
            ) AS cancelled_orders

        FROM public.analytics_sales_channels

        WHERE created_at >= v_start_at
          AND created_at < v_end_at

        GROUP BY 1

    ),

    paid_daily AS (

        SELECT

            (paid_at AT TIME ZONE
                v_timezone)::date AS sales_date,

            COUNT(*) AS paid_orders,

            SUM(subtotal_cents)
                AS gross_sales_cents,

            SUM(shipping_cents)
                AS shipping_revenue_cents,

            SUM(discount_cents)
                AS discounts_cents,

            SUM(tax_cents)
                AS taxes_cents,

            SUM(net_paid_sales_cents)
                AS net_paid_sales_cents,

            SUM(total_cents)
                AS recorded_paid_cents,

            COALESCE(

                SUM(total_cents) FILTER (
                    WHERE status = 'cancelled'
                ),

                0

            ) AS cancelled_paid_cents

        FROM public.analytics_sales_channels

        WHERE payment_status = 'paid'
          AND paid_at >= v_start_at
          AND paid_at < v_end_at

        GROUP BY 1

    ),

    refunded_daily AS (

        SELECT

            (refunded_at AT TIME ZONE
                v_timezone)::date AS sales_date,

            COUNT(*) AS refunded_orders,

            SUM(refunded_cents)
                AS refunded_cents

        FROM public.analytics_sales_channels

        WHERE payment_status = 'refunded'
          AND refunded_at >= v_start_at
          AND refunded_at < v_end_at

        GROUP BY 1

    ),

    daily_results AS (

        SELECT

            c.sales_date,

            COALESCE(o.total_orders, 0)
                AS total_orders,

            COALESCE(o.cancelled_orders, 0)
                AS cancelled_orders,

            COALESCE(p.paid_orders, 0)
                AS paid_orders,

            COALESCE(p.gross_sales_cents, 0)
                AS gross_sales_cents,

            COALESCE(p.shipping_revenue_cents, 0)
                AS shipping_revenue_cents,

            COALESCE(p.discounts_cents, 0)
                AS discounts_cents,

            COALESCE(p.taxes_cents, 0)
                AS taxes_cents,

            COALESCE(p.net_paid_sales_cents, 0)
                AS net_paid_sales_cents,

            COALESCE(p.recorded_paid_cents, 0)
                AS recorded_paid_cents,

            COALESCE(p.cancelled_paid_cents, 0)
                AS cancelled_paid_cents,

            COALESCE(r.refunded_orders, 0)
                AS refunded_orders,

            COALESCE(r.refunded_cents, 0)
                AS refunded_cents

        FROM calendar c

        LEFT JOIN created_daily o
            ON o.sales_date = c.sales_date

        LEFT JOIN paid_daily p
            ON p.sales_date = c.sales_date

        LEFT JOIN refunded_daily r
            ON r.sales_date = c.sales_date

    )

    SELECT jsonb_build_object(

        'environment', 'LIVE',

        'currency', 'USD',

        'timezone', v_timezone,

        'days', p_days,

        'start_date', v_start_date,

        'end_date', v_today,

        'start_at', v_start_at,

        'end_at', v_end_at,

        'daily',

        COALESCE(

            jsonb_agg(
                to_jsonb(d)
                ORDER BY d.sales_date
            ),

            '[]'::jsonb

        ),

        'totals',

        jsonb_build_object(

            'total_orders',
            COALESCE(SUM(d.total_orders), 0),

            'cancelled_orders',
            COALESCE(SUM(d.cancelled_orders), 0),

            'paid_orders',
            COALESCE(SUM(d.paid_orders), 0),

            'gross_sales_cents',
            COALESCE(SUM(d.gross_sales_cents), 0),

            'shipping_revenue_cents',
            COALESCE(SUM(d.shipping_revenue_cents), 0),

            'discounts_cents',
            COALESCE(SUM(d.discounts_cents), 0),

            'taxes_cents',
            COALESCE(SUM(d.taxes_cents), 0),

            'net_paid_sales_cents',
            COALESCE(SUM(d.net_paid_sales_cents), 0),

            'recorded_paid_cents',
            COALESCE(SUM(d.recorded_paid_cents), 0),

            'cancelled_paid_cents',
            COALESCE(SUM(d.cancelled_paid_cents), 0),

            'refunded_orders',
            COALESCE(SUM(d.refunded_orders), 0),

            'refunded_cents',
            COALESCE(SUM(d.refunded_cents), 0),

            'average_paid_order_cents',

            COALESCE(

                ROUND(

                    SUM(d.recorded_paid_cents)::numeric

                    / NULLIF(
                        SUM(d.paid_orders),
                        0
                    )

                ),

                0

            )

        )

    )

    INTO v_result

    FROM daily_results d;


    RETURN v_result;

END;

$function$;
CREATE OR REPLACE FUNCTION public.link_order_customer(p_order_id uuid, p_customer_profile_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order public.orders%ROWTYPE;
    v_customer public.customer_profiles%ROWTYPE;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true) or public.has_admin_access('customers',true))) THEN
        RAISE EXCEPTION 'Access denied';
    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    SELECT *
    INTO v_customer
    FROM public.customer_profiles
    WHERE id = p_customer_profile_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found';
    END IF;

    IF NOT v_customer.active THEN
        RAISE EXCEPTION 'Customer is inactive';
    END IF;

    IF v_order.customer_id IS NOT NULL
       AND v_customer.auth_user_id
           IS DISTINCT FROM v_order.customer_id
    THEN
        RAISE EXCEPTION 'Customer account mismatch';
    END IF;

    UPDATE public.orders
    SET
        customer_profile_id = p_customer_profile_id,
        updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    RETURN to_jsonb(v_order);

END;
$function$;
CREATE OR REPLACE FUNCTION public.protect_order_classification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

BEGIN

    -- Allow updates without classification changes

    IF OLD.is_test IS NOT DISTINCT FROM NEW.is_test
    THEN
        RETURN NEW;
    END IF;


    -- Administrator verification

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',true))) THEN

        RAISE EXCEPTION
            'Administrator access required'
            USING ERRCODE = '42501';

    END IF;


    -- Protect operational status

    IF OLD.status <> 'pending'
       OR NEW.status <> 'pending'
    THEN

        RAISE EXCEPTION
            'Classification locked: Order is not pending';

    END IF;


    -- Protect payment status

    IF OLD.payment_status <> 'unpaid'
       OR NEW.payment_status <> 'unpaid'
    THEN

        RAISE EXCEPTION
            'Classification locked: Payment already registered';

    END IF;


    -- Protect financial history

    IF OLD.paid_at IS NOT NULL
       OR OLD.refunded_at IS NOT NULL
       OR NEW.paid_at IS NOT NULL
       OR NEW.refunded_at IS NOT NULL
       OR EXISTS (

            SELECT 1
            FROM public.payment_transactions
            WHERE order_id = OLD.id

       )
    THEN

        RAISE EXCEPTION
            'Classification locked: Payment history exists';

    END IF;


    -- Protect inventory reservations

    IF EXISTS (

        SELECT 1
        FROM public.order_items
        WHERE order_id = OLD.id
          AND reserved_stock > 0

    ) THEN

        RAISE EXCEPTION
            'Classification locked: Stock already reserved';

    END IF;


    -- Protect inventory movement history

    IF EXISTS (

        SELECT 1
        FROM public.inventory_movements
        WHERE order_id = OLD.id

    ) THEN

        RAISE EXCEPTION
            'Classification locked: Inventory history exists';

    END IF;


    -- Protect coupon history

    IF OLD.coupon_id IS NOT NULL
       OR NEW.coupon_id IS NOT NULL
       OR EXISTS (

            SELECT 1
            FROM public.coupon_redemptions
            WHERE order_id = OLD.id

       )
    THEN

        RAISE EXCEPTION
            'Classification locked: Coupon history exists';

    END IF;


    -- Protect shipping history
    -- Initial estimated delivery updates are allowed

    IF OLD.shipped_at IS NOT NULL
       OR OLD.delivered_at IS NOT NULL
       OR NEW.shipped_at IS NOT NULL
       OR NEW.delivered_at IS NOT NULL
       OR EXISTS (

            SELECT 1
            FROM public.shipping_events
            WHERE order_id = OLD.id
              AND event_type = 'status_changed'

       )
    THEN

        RAISE EXCEPTION
            'Classification locked: Shipping history exists';

    END IF;


    -- Protect existing notification records

    IF EXISTS (

        SELECT 1
        FROM public.shipping_notifications
        WHERE order_id = OLD.id

    ) THEN

        RAISE EXCEPTION
            'Classification locked: Notification history exists';

    END IF;


    RETURN NEW;

END;

$function$;
CREATE OR REPLACE FUNCTION public.remove_order_coupon(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_order public.orders%ROWTYPE;

    v_redemption
        public.coupon_redemptions%ROWTYPE;

BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('orders',true))) THEN

        RAISE EXCEPTION
            'Admin access required'
            USING ERRCODE = '42501';

    END IF;

    SELECT *
    INTO v_order

    FROM public.orders

    WHERE id = p_order_id

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Order not found';

    END IF;

    IF v_order.status <> 'pending'

    OR v_order.payment_status <> 'unpaid'

    THEN

        RAISE EXCEPTION
            'Only pending unpaid orders can remove coupons';

    END IF;

    IF v_order.coupon_id IS NULL THEN

        RAISE EXCEPTION
            'No coupon applied';

    END IF;

    -- LOCK COUPON

    PERFORM 1

    FROM public.coupons

    WHERE id = v_order.coupon_id

    FOR UPDATE;

    -- FIND ACTIVE RESERVATION

    SELECT *
    INTO v_redemption

    FROM public.coupon_redemptions

    WHERE order_id = p_order_id

    AND status = 'reserved'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Coupon reservation not found';

    END IF;

    IF v_redemption.coupon_id
        IS DISTINCT FROM v_order.coupon_id

    OR v_redemption.discount_cents
        IS DISTINCT FROM
            v_order.coupon_discount_cents

    THEN

        RAISE EXCEPTION
            'Coupon redemption mismatch';

    END IF;

    -- RELEASE USAGE

    UPDATE public.coupon_redemptions

    SET

        status = 'released',

        released_at = now(),

        release_reason = 'Removed by admin',

        updated_at = now()

    WHERE id = v_redemption.id;

    -- RESTORE ORDER TOTAL

    UPDATE public.orders

    SET

        discount_cents =
            discount_cents
            - coupon_discount_cents,

        coupon_discount_cents = 0,

        coupon_id = NULL,

        coupon_code = NULL,

        updated_at = now()

    WHERE id = p_order_id

    RETURNING *
    INTO v_order;

    RETURN to_jsonb(v_order);

END;
$function$;
CREATE OR REPLACE FUNCTION public.set_order_test_status(p_order_id uuid, p_is_test boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE

    v_order public.orders%ROWTYPE;

BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('analytics',true))) THEN

        RAISE EXCEPTION
            'Admin access required'
            USING ERRCODE = '42501';

    END IF;


    IF p_is_test IS NULL THEN

        RAISE EXCEPTION
            'Test status is required';

    END IF;


    -- Lock order against simultaneous operations

    SELECT *
    INTO v_order

    FROM public.orders

    WHERE id = p_order_id

    FOR UPDATE;


    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Order not found';

    END IF;


    -- Only update when classification changes

    IF v_order.is_test IS DISTINCT FROM p_is_test
    THEN

        UPDATE public.orders

        SET
            is_test = p_is_test,
            updated_at = now()

        WHERE id = p_order_id

        RETURNING *
        INTO v_order;

    END IF;


    RETURN jsonb_build_object(

        'order_id', v_order.id,

        'order_number', v_order.order_number,

        'is_test', v_order.is_test,

        'updated_at', v_order.updated_at

    );

END;

$function$;
CREATE OR REPLACE FUNCTION public.set_variant_stock(p_variant_id uuid, p_expected_stock integer, p_new_stock integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_variant public.product_variants%ROWTYPE;
    v_change integer;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or ((public.has_admin_access('inventory',true) or public.has_admin_access('products',true)) and exists(select 1 from public.product_variants v join public.products p on p.id=v.product_id where v.id=p_variant_id and p.private_offer_request_id is null))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_expected_stock IS NULL
       OR p_expected_stock < 0
       OR p_new_stock IS NULL
       OR p_new_stock < 0 THEN
        RAISE EXCEPTION 'Invalid stock quantity';
    END IF;

    SELECT *
    INTO v_variant
    FROM public.product_variants
    WHERE id = p_variant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant not found';
    END IF;

    IF v_variant.stock IS DISTINCT FROM
       p_expected_stock THEN
        RAISE EXCEPTION
            'Stock changed. Refresh and try again.';
    END IF;

    IF v_variant.stock = p_new_stock THEN
        RETURN to_jsonb(v_variant);
    END IF;

    v_change := p_new_stock - v_variant.stock;

    RETURN public.adjust_inventory(
        p_variant_id,
        v_change
    );

END;
$function$;
CREATE OR REPLACE FUNCTION public.update_order_payment(p_order_id uuid, p_payment_status text, p_payment_method text DEFAULT NULL::text, p_payment_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order record;
    v_method text;
    v_result jsonb;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('payments',true))) THEN
        RAISE EXCEPTION 'Access denied';
    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF p_payment_status IS NULL OR
       p_payment_status NOT IN (
        'unpaid',
        'paid',
        'refunded'
    ) THEN
        RAISE EXCEPTION 'Invalid payment status';
    END IF;

    IF NOT (
        v_order.payment_status = p_payment_status
        OR (
            v_order.payment_status = 'unpaid'
            AND p_payment_status = 'paid'
        )
        OR (
            v_order.payment_status = 'paid'
            AND p_payment_status = 'refunded'
        )
    ) THEN
        RAISE EXCEPTION
            'Invalid payment status transition';
    END IF;

    IF v_order.status = 'cancelled'
       AND p_payment_status = 'paid'
       AND v_order.payment_status <> 'paid'
    THEN
        RAISE EXCEPTION
            'Cannot pay a cancelled order';
    END IF;

    v_method := COALESCE(
        NULLIF(trim(p_payment_method), ''),
        v_order.payment_method
    );

    IF p_payment_status = 'paid'
       AND NULLIF(trim(v_method), '') IS NULL
    THEN
        RAISE EXCEPTION
            'Payment method is required';
    END IF;

    UPDATE public.orders
    SET
        payment_status = p_payment_status,

        payment_method = v_method,

        payment_reference = COALESCE(
            NULLIF(trim(p_payment_reference), ''),
            payment_reference
        ),

        paid_at = CASE
            WHEN p_payment_status = 'paid'
            THEN COALESCE(paid_at, now())
            ELSE paid_at
        END,

        refunded_at = CASE
            WHEN p_payment_status = 'refunded'
            THEN COALESCE(refunded_at, now())
            ELSE refunded_at
        END,

        updated_at = now()

    WHERE id = p_order_id;

    SELECT to_jsonb(o)
    INTO v_result
    FROM public.orders o
    WHERE id = p_order_id;

    RETURN v_result;

END;
$function$;
CREATE OR REPLACE FUNCTION public.update_order_status(p_order_id uuid, p_status text, p_tracking_number text DEFAULT NULL::text, p_shipping_carrier text DEFAULT NULL::text, p_estimated_delivery_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order record;
    v_result jsonb;
    v_tracking text;
    v_carrier text;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('shipping',true) or public.has_admin_access('orders',true))) THEN
        RAISE EXCEPTION 'Access denied';
    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF p_status IS NULL OR p_status NOT IN (
        'processing',
        'shipped',
        'out_for_delivery',
        'delivered'
    ) THEN
        RAISE EXCEPTION 'Invalid order status';
    END IF;

    IF NOT (
        (v_order.status = 'confirmed'
            AND p_status = 'processing')
        OR
        (v_order.status = 'processing'
            AND p_status = 'shipped')
        OR
        (v_order.status = 'shipped'
            AND p_status IN (
                'out_for_delivery',
                'delivered'
            ))
        OR
        (v_order.status = 'out_for_delivery'
            AND p_status = 'delivered')
        OR
        (v_order.status = p_status)
    ) THEN
        RAISE EXCEPTION
            'Invalid order status transition';
    END IF;

    v_tracking := COALESCE(
        NULLIF(trim(p_tracking_number), ''),
        v_order.tracking_number
    );

    v_carrier := COALESCE(
        NULLIF(trim(p_shipping_carrier), ''),
        v_order.shipping_carrier
    );

    IF p_status IN (
        'shipped',
        'out_for_delivery',
        'delivered'
    ) THEN

        IF NULLIF(trim(v_tracking), '') IS NULL THEN
            RAISE EXCEPTION
                'Tracking number is required';
        END IF;

        IF NULLIF(trim(v_carrier), '') IS NULL THEN
            RAISE EXCEPTION
                'Shipping carrier is required';
        END IF;

    END IF;

    UPDATE public.orders
    SET
        status = p_status,
        tracking_number = v_tracking,
        shipping_carrier = v_carrier,

        estimated_delivery_at = COALESCE(
            p_estimated_delivery_at,
            estimated_delivery_at
        ),

        shipped_at = CASE
            WHEN p_status = 'shipped'
            THEN COALESCE(shipped_at, now())
            ELSE shipped_at
        END,

        delivered_at = CASE
            WHEN p_status = 'delivered'
            THEN COALESCE(delivered_at, now())
            ELSE delivered_at
        END,

        updated_at = now()

    WHERE id = p_order_id;

    SELECT to_jsonb(o)
    INTO v_result
    FROM public.orders o
    WHERE id = p_order_id;

    RETURN v_result;

END;
$function$;
CREATE OR REPLACE FUNCTION public.update_variant_safe(p_variant_id uuid, p_product_id uuid, p_expected_stock integer, p_new_stock integer, p_gender text, p_size_label text, p_color text, p_allow_preorder boolean, p_preorder_delivery_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_variant public.product_variants%ROWTYPE;
BEGIN

    IF NOT (exists(select 1 from public.admins where user_id=auth.uid()) or (public.has_admin_access('products',true) and exists(select 1 from public.products p where p.id=p_product_id and p.private_offer_request_id is null))) THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_gender IS NULL
       OR p_gender NOT IN (
           'men', 'women', 'unisex'
       )
       OR NULLIF(trim(p_size_label), '') IS NULL
       OR NULLIF(trim(p_color), '') IS NULL
       OR p_allow_preorder IS NULL
       OR p_preorder_delivery_days IS NULL
       OR p_preorder_delivery_days < 1
       OR p_expected_stock IS NULL
       OR p_expected_stock < 0
       OR p_new_stock IS NULL
       OR p_new_stock < 0 THEN

        RAISE EXCEPTION 'Invalid variant data';

    END IF;

    SELECT *
    INTO v_variant
    FROM public.product_variants
    WHERE id = p_variant_id
      AND product_id = p_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant not found';
    END IF;

    IF v_variant.stock IS DISTINCT FROM
       p_expected_stock THEN
        RAISE EXCEPTION
            'Stock changed. Refresh and try again.';
    END IF;

    IF (
        v_variant.gender IS DISTINCT FROM p_gender
        OR v_variant.size_label IS DISTINCT FROM
            trim(p_size_label)
        OR v_variant.color IS DISTINCT FROM
            trim(p_color)
    ) AND EXISTS (
        SELECT 1
        FROM public.order_items i
        JOIN public.orders o
            ON o.id = i.order_id
        WHERE i.variant_id = p_variant_id
          AND o.status IN (
              'pending',
              'confirmed',
              'processing'
          )
    ) THEN
        RAISE EXCEPTION
            'Cannot change size, color or gender of a variant linked to an open order';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.product_variants
        WHERE product_id = p_product_id
          AND id <> p_variant_id
          AND gender = p_gender
          AND size_label = trim(p_size_label)
          AND lower(trim(color)) =
              lower(trim(p_color))
    ) THEN
        RAISE EXCEPTION
            'This size and color already exist';
    END IF;

    PERFORM public.set_variant_stock(
        p_variant_id,
        p_expected_stock,
        p_new_stock
    );

    UPDATE public.product_variants
    SET
        gender = p_gender,
        size_label = trim(p_size_label),
        color = trim(p_color),
        allow_preorder = p_allow_preorder,
        preorder_delivery_days =
            p_preorder_delivery_days
    WHERE id = p_variant_id
    RETURNING * INTO v_variant;

    RETURN to_jsonb(v_variant);

END;
$function$;
CREATE OR REPLACE FUNCTION public.create_private_special_offer(p_request_id uuid, p_expected_quote_version uuid, p_details jsonb, p_images text[], p_videos text[])
 RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare req public.special_requests%rowtype; product uuid; price integer; days integer; v_stock integer; v_name text; v_brand text; v_model text; v_color text; v_size text; v_type text; v_gender text; v_note text; v_description text; img text; vid text;
begin
 if (select auth.uid()) is null or not public.has_admin_access('special_requests',true) then raise exception 'Administrator access required' using errcode='42501'; end if;
 select * into req from public.special_requests where id=p_request_id for update;
 if not found or req.quote_version<>p_expected_quote_version or exists(select 1 from public.special_request_acceptances a where a.request_id=req.id) then raise exception 'Request changed or was already accepted. Refresh before sending an offer.'; end if;
 if p_details is null or jsonb_typeof(p_details)<>'object' or pg_column_size(p_details)>10000 then raise exception 'Invalid product details';end if;
 v_name:=btrim(coalesce(p_details->>'name',''));v_brand:=btrim(coalesce(p_details->>'brand',''));v_model:=btrim(coalesce(p_details->>'model',''));v_color:=btrim(coalesce(p_details->>'color',''));v_size:=btrim(coalesce(p_details->>'size_label',''));v_type:=coalesce(p_details->>'product_type','footwear');v_gender:=coalesce(p_details->>'gender','unisex');v_description:=btrim(coalesce(p_details->>'description',''));v_note:=btrim(coalesce(p_details->>'note',''));
 if char_length(v_name) not between 1 and 150 or char_length(v_brand) not between 1 and 100 or char_length(v_model) not between 1 and 150 or char_length(v_color) not between 1 and 100 or char_length(v_size) not between 1 and 40 or char_length(v_description)>2000 or char_length(v_note)>2000 or v_type not in ('footwear','clothing','other') or v_gender not in ('men','women','unisex') then raise exception 'Enter the product name, brand, model, color and size'; end if;
 price:=(p_details->>'price_cents')::integer; days:=(p_details->>'delivery_days')::integer; v_stock:=case when p_details->>'fulfillment'='stock' then 1 else 0 end;
 if price is null or price not between 1 and 10000000 or days is null or days not between 1 and 365 or coalesce(p_details->>'fulfillment','') not in ('stock','preorder') then raise exception 'Invalid price, delivery days or availability';end if;
 p_images:=coalesce(p_images,'{}');p_videos:=coalesce(p_videos,'{}');
 if cardinality(p_images)>8 or cardinality(p_videos)>3 or cardinality(p_images)+cardinality(p_videos)<1 then raise exception 'Attach at least one photo or video (maximum 8 photos and 3 videos)';end if;
 foreach img in array p_images loop if img is null or split_part(img,'/',1)<>req.id::text or img !~* '[.](jpg|jpeg|png|webp|heic|heif)$' or not exists(select 1 from storage.objects o where o.bucket_id='special-offer-media' and o.name=img) then raise exception 'Photo upload not found';end if;end loop;
 foreach vid in array p_videos loop if vid is null or split_part(vid,'/',1)<>req.id::text or vid !~* '[.](mp4|webm|mov)$' or not exists(select 1 from storage.objects o where o.bucket_id='special-offer-media' and o.name=vid) then raise exception 'Video upload not found';end if;end loop;
 insert into public.products(name,brand,model,description,price_cents,shipping_included,shipping_cost_cents,active,product_type,private_offer_request_id,private_offer_image_paths,private_offer_video_paths) values(v_name,v_brand,v_model,v_description,price,true,0,false,v_type,req.id,p_images,p_videos) returning id into product;
 insert into public.product_variants(product_id,size_label,color,gender,stock,allow_preorder,preorder_delivery_days) values(product,v_size,v_color,v_gender,v_stock,v_stock=0,days);
 update public.special_requests set status='available',product_id=product,quote_price_cents=price,delivery_days=days,admin_note=v_note where id=req.id;
 return product;
end $function$;
revoke all on function public.create_private_special_offer(uuid,uuid,jsonb,text[],text[]) from public,anon;
grant execute on function public.create_private_special_offer(uuid,uuid,jsonb,text[],text[]) to authenticated;
CREATE OR REPLACE FUNCTION public.support_notify_customer_reply()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.sender_id <> new.customer_id and (exists (select 1 from public.admins a where a.user_id=new.sender_id) or (new.sender_id=auth.uid() and public.has_admin_access('messages',true))) then
   insert into public.customer_message_notifications(customer_id,message_id)
   values(new.customer_id,new.id)
   on conflict(message_id) do nothing;
 end if;
 return new;
end; $function$;
