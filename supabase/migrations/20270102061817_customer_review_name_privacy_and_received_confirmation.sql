alter table public.product_reviews
  add column if not exists name_visibility text not null default 'anonymous' check (name_visibility in ('anonymous','masked','public')),
  add column if not exists display_name text not null default 'Anonymous customer' check (char_length(display_name) between 1 and 120);
grant insert (name_visibility) on public.product_reviews to authenticated;
grant select (display_name) on public.product_reviews to anon,authenticated;
create or replace function store_internal.set_review_display_name()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_name text; v_part text; v_masked text;
begin
 new.display_name:='Anonymous customer';
 if new.name_visibility='anonymous' then return new; end if;
 if v_uid is null or not exists (
   select 1 from public.order_items i join public.orders o on o.id=i.order_id
   where i.id=new.order_item_id and i.product_id=new.product_id and o.customer_id=v_uid
     and not o.is_test and o.status='delivered' and o.delivered_at is not null and o.payment_status='paid'
 ) then raise exception 'Review is not available for this purchase' using errcode='42501'; end if;
 select nullif(btrim(c.full_name),'') into v_name from public.customers c where c.id=v_uid;
 if v_name is null then
   select nullif(btrim(p.full_name),'') into v_name from public.customer_profiles p
     where p.auth_user_id=v_uid and p.active order by p.updated_at desc limit 1;
 end if;
 if v_name is null then return new; end if;
 v_name:=left(regexp_replace(btrim(v_name),'[[:space:]]+',' ','g'),120);
 if v_name ~ '[[:cntrl:]@]' then return new; end if;
 if new.name_visibility='public' then new.display_name:=v_name;
 else
   select string_agg(repeat('*',least(3,char_length(part)))||substring(part from 4),' ' order by ord)
     into v_masked from unnest(string_to_array(v_name,' ')) with ordinality as t(part,ord);
   new.display_name:=coalesce(nullif(v_masked,''),'Anonymous customer');
 end if;
 return new;
end $$;
revoke all on function store_internal.set_review_display_name() from public,anon,authenticated;
create trigger review_display_name_before_insert before insert on public.product_reviews
for each row execute function store_internal.set_review_display_name();

alter table public.orders add column if not exists customer_received_at timestamptz;
create or replace function public.confirm_my_order_received(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_status text; v_delivered timestamptz; v_received timestamptz;
begin
 if v_uid is null then raise exception 'Sign in to confirm receipt' using errcode='42501'; end if;
 update public.orders o set status='delivered',delivered_at=coalesce(o.delivered_at,now()),
  customer_received_at=coalesce(o.customer_received_at,now()),updated_at=now()
 where o.id=p_order_id and o.customer_id=v_uid and not o.is_test
  and o.payment_status='paid' and o.status in ('shipped','out_for_delivery','delivered')
  and o.customer_received_at is null
 returning o.status,o.delivered_at,o.customer_received_at into v_status,v_delivered,v_received;
 if not found then
  select o.status,o.delivered_at,o.customer_received_at into v_status,v_delivered,v_received
  from public.orders o where o.id=p_order_id and o.customer_id=v_uid and not o.is_test
   and o.status='delivered' and o.payment_status='paid' and o.customer_received_at is not null;
  if not found then raise exception 'This order is not available for receipt confirmation' using errcode='42501'; end if;
 end if;
 return jsonb_build_object('status',v_status,'delivered_at',v_delivered,'customer_received_at',v_received);
end $$;
revoke all on function public.confirm_my_order_received(uuid) from public,anon,authenticated;
grant execute on function public.confirm_my_order_received(uuid) to authenticated;
