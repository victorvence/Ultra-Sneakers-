create table public.shareable_offers(
 id uuid primary key default gen_random_uuid(),
 created_by uuid references auth.users(id) on delete set null,
 product_id uuid unique references public.products(id) on delete restrict,
 name text not null default '',
 price_cents integer not null default 0,
 delivery_days integer not null default 15,
 status text not null default 'draft' check(status in ('draft','active','disabled')),
 images text[] not null default '{}',
 videos text[] not null default '{}',
 created_at timestamptz not null default now(),
 published_at timestamptz,
 check((status='draft' and product_id is null) or (status in ('active','disabled') and product_id is not null))
);
create table public.shareable_offer_claims(
 offer_id uuid not null references public.shareable_offers(id) on delete cascade,
 customer_id uuid not null references auth.users(id) on delete cascade,
 claimed_at timestamptz not null default now(),primary key(offer_id,customer_id)
);
alter table public.shareable_offers enable row level security;
alter table public.shareable_offer_claims enable row level security;
revoke all on public.shareable_offers,public.shareable_offer_claims from public,anon,authenticated;
grant select(id,product_id,name,price_cents,delivery_days,status,images,videos,created_at,published_at) on public.shareable_offers to authenticated;
grant select on public.shareable_offer_claims to authenticated;
create policy shared_offer_read on public.shareable_offers for select to authenticated using(public.has_admin_access('special_requests',false) or (status='active' and exists(select 1 from public.shareable_offer_claims c where c.offer_id=id and c.customer_id=(select auth.uid()))));
create policy shared_claim_read on public.shareable_offer_claims for select to authenticated using(customer_id=(select auth.uid()) or public.has_admin_access('special_requests',false));
alter table public.products add column shareable_offer_id uuid unique references public.shareable_offers(id) on delete restrict,
 add constraint shared_product_not_public check(shareable_offer_id is null or (not active and private_offer_request_id is null));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('shareable-offer-media','shareable-offer-media',false,52428800,array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/webm','video/quicktime']) on conflict(id) do nothing;
create policy shareable_media_admin_upload on storage.objects for insert to authenticated with check(bucket_id='shareable-offer-media' and public.has_admin_access('special_requests',true) and exists(select 1 from public.shareable_offers r where r.id::text=split_part(objects.name,'/',1) and r.status='draft'));
create policy shareable_media_read on storage.objects for select to authenticated using(bucket_id='shareable-offer-media' and (public.has_admin_access('special_requests',false) or exists(select 1 from public.shareable_offers r join public.shareable_offer_claims c on c.offer_id=r.id where r.status='active' and c.customer_id=(select auth.uid()) and (objects.name=any(r.images) or objects.name=any(r.videos)))));
create policy shareable_media_draft_delete on storage.objects for delete to authenticated using(bucket_id='shareable-offer-media' and public.has_admin_access('special_requests',true) and exists(select 1 from public.shareable_offers r where r.id::text=split_part(objects.name,'/',1) and r.status='draft'));
create function public.create_shareable_offer_draft() returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if auth.uid() is null or not public.has_admin_access('special_requests',true) then raise exception 'Administrator access required' using errcode='42501';end if;
 insert into public.shareable_offers(created_by) values(auth.uid()) returning id into v_id;
 return v_id;
end $$;
create function public.publish_shareable_offer(p_offer_id uuid,p_details jsonb,p_images text[],p_videos text[]) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.shareable_offers%rowtype; v_product uuid; v_name text; v_brand text; v_model text; v_color text; v_size text; v_gender text; v_type text; v_description text; v_price integer; v_days integer; v_stock integer; v_preorder boolean; f text;
begin
 if auth.uid() is null or not public.has_admin_access('special_requests',true) then raise exception 'Administrator access required' using errcode='42501'; end if;
 select * into r from public.shareable_offers where id=p_offer_id for update;
 if not found then raise exception 'Offer not found'; end if;
 if r.status='active' then return r.id;end if;
 if r.status<>'draft' then raise exception 'Offer cannot be changed';end if;
 if p_details is null or jsonb_typeof(p_details)<>'object' or pg_column_size(p_details)>10000 then raise exception 'Invalid product details';end if;
 v_name:=btrim(coalesce(p_details->>'name',''));v_brand:=btrim(coalesce(p_details->>'brand',''));v_model:=btrim(coalesce(p_details->>'model',''));v_color:=btrim(coalesce(p_details->>'color',''));v_size:=btrim(coalesce(p_details->>'size_label',''));v_type:=coalesce(p_details->>'product_type','footwear');v_gender:=coalesce(p_details->>'gender','unisex');v_description:=btrim(coalesce(p_details->>'description',''));
 if char_length(v_name) not between 1 and 150 or char_length(v_brand) not between 1 and 100 or char_length(v_model) not between 1 and 150 or char_length(v_color) not between 1 and 100 or char_length(v_size) not between 1 and 40 or char_length(v_description)>2000 or v_type not in ('footwear','clothing','other') or v_gender not in ('men','women','unisex') then raise exception 'Complete product details';end if;
 v_price:=(p_details->>'price_cents')::integer;v_days:=(p_details->>'delivery_days')::integer;v_stock:=(p_details->>'stock')::integer;v_preorder:=coalesce(p_details->>'fulfillment','')='preorder';
 if v_price is null or v_price not between 50 and 10000000 or v_days is null or v_days not between 1 and 365 or v_stock is null or v_stock not between 0 and 10000 or coalesce(p_details->>'fulfillment','') not in ('stock','preorder') or (not v_preorder and v_stock<1) then raise exception 'Invalid price, availability or delivery';end if;
 p_images:=coalesce(p_images,'{}');p_videos:=coalesce(p_videos,'{}');
 if cardinality(p_images)>8 or cardinality(p_videos)>3 or cardinality(p_images)+cardinality(p_videos)<1 then raise exception 'Attach at least one photo or video';end if;
 foreach f in array p_images loop if f is null or split_part(f,'/',1)<>r.id::text or f !~* '[.](jpg|jpeg|png|webp|heic|heif)$' or not exists(select 1 from storage.objects o where o.bucket_id='shareable-offer-media' and o.name=f) then raise exception 'Photo upload not found';end if;end loop;
 foreach f in array p_videos loop if f is null or split_part(f,'/',1)<>r.id::text or f !~* '[.](mp4|webm|mov)$' or not exists(select 1 from storage.objects o where o.bucket_id='shareable-offer-media' and o.name=f) then raise exception 'Video upload not found';end if;end loop;
 insert into public.products(name,brand,model,description,price_cents,shipping_included,shipping_cost_cents,active,product_type,shareable_offer_id) values(v_name,v_brand,v_model,v_description,v_price,true,0,false,v_type,r.id) returning id into v_product;
 insert into public.product_variants(product_id,size_label,color,gender,stock,allow_preorder,preorder_delivery_days) values(v_product,v_size,v_color,v_gender,case when v_preorder then 0 else v_stock end,v_preorder,v_days);
 update public.shareable_offers set product_id=v_product,name=v_name,price_cents=v_price,delivery_days=v_days,images=p_images,videos=p_videos,status='active',published_at=now() where id=r.id;
 return r.id;
end $$;
create function public.set_shareable_offer_enabled(p_offer_id uuid,p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_admin_access('special_requests',true) then raise exception 'Administrator access required' using errcode='42501';end if;
 update public.shareable_offers set status=case when p_enabled then 'active' else 'disabled' end where id=p_offer_id and status in ('active','disabled');
 if not found then raise exception 'Offer not found';end if;
 return p_enabled;
end $$;
create function public.claim_shareable_offer(p_offer_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=ultra_checkout.require_customer(); r public.shareable_offers%rowtype; p public.products%rowtype; v public.product_variants%rowtype;
begin
 select * into r from public.shareable_offers where id=p_offer_id and status='active' for share;
 if not found then raise exception 'This offer is no longer available';end if;
 select * into p from public.products where id=r.product_id and shareable_offer_id=r.id and not active;
 if not found then raise exception 'This offer is no longer available';end if;
 select * into v from public.product_variants where product_id=p.id limit 1;
 if not found then raise exception 'This offer is no longer available';end if;
 insert into public.shareable_offer_claims(offer_id,customer_id) values(r.id,uid) on conflict do nothing;
 return jsonb_build_object('offer_id',r.id,'id',p.id,'name',p.name,'brand',p.brand,'model',p.model,'description',p.description,'product_type',p.product_type,'price_cents',p.price_cents,'delivery_days',r.delivery_days,'images',r.images,'videos',r.videos,'variant',jsonb_build_object('id',v.id,'product_id',v.product_id,'size_label',v.size_label,'color',v.color,'gender',v.gender,'stock',v.stock,'allow_preorder',v.allow_preorder));
end $$;
revoke all on function public.create_shareable_offer_draft(),public.publish_shareable_offer(uuid,jsonb,text[],text[]),public.set_shareable_offer_enabled(uuid,boolean),public.claim_shareable_offer(uuid) from public,anon,authenticated;
grant execute on function public.create_shareable_offer_draft(),public.publish_shareable_offer(uuid,jsonb,text[],text[]),public.set_shareable_offer_enabled(uuid,boolean),public.claim_shareable_offer(uuid) to authenticated;
create function ultra_checkout.shareable_offer_allowed(p_offer_id uuid,p_product_id uuid,p_uid uuid) returns boolean language plpgsql set search_path='' as $$
begin
 if p_uid is null then return false;end if;
 perform 1 from public.shareable_offers r where r.id=p_offer_id and r.product_id=p_product_id and r.status='active' and exists(select 1 from public.shareable_offer_claims c where c.offer_id=r.id and c.customer_id=p_uid) for share;
 return found;
end $$;
revoke all on function ultra_checkout.shareable_offer_allowed(uuid,uuid,uuid) from public,anon,authenticated;
create function store_internal.guard_shareable_product() returns trigger language plpgsql set search_path='' as $$
begin
 if new.shareable_offer_id is distinct from old.shareable_offer_id or (old.shareable_offer_id is not null and (new.active or new.price_cents is distinct from old.price_cents or new.name is distinct from old.name or new.brand is distinct from old.brand or new.model is distinct from old.model or new.description is distinct from old.description or new.product_type is distinct from old.product_type or new.shipping_included is distinct from old.shipping_included or new.shipping_cost_cents is distinct from old.shipping_cost_cents)) then raise exception 'Manage linked products through Shareable Offers';end if;
 return new;
end $$;
revoke all on function store_internal.guard_shareable_product() from public,anon,authenticated;
create trigger guard_shareable_product before update on public.products for each row execute function store_internal.guard_shareable_product();
create function store_internal.guard_shareable_order_item() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.products%rowtype; v_pid uuid; uid uuid;
begin
 if TG_OP='UPDATE' and row(new.order_id,new.product_id,new.variant_id,new.unit_price_cents,new.quantity) is not distinct from row(old.order_id,old.product_id,old.variant_id,old.unit_price_cents,old.quantity) then return new;end if;
 if new.variant_id is not null then select product_id into v_pid from public.product_variants where id=new.variant_id;end if;
 select * into p from public.products where id=coalesce(v_pid,new.product_id) and shareable_offer_id is not null;
 if not found and new.product_id is not null then select * into p from public.products where id=new.product_id and shareable_offer_id is not null;end if;
 if p.id is null then return new;end if;
 select customer_id into uid from public.orders where id=new.order_id;
 if new.product_id is distinct from p.id or v_pid is distinct from p.id or new.unit_price_cents<>p.price_cents or not ultra_checkout.shareable_offer_allowed(p.shareable_offer_id,p.id,uid) then raise exception 'This shared offer is not available to this buyer' using errcode='42501';end if;
 return new;
end $$;
revoke all on function store_internal.guard_shareable_order_item() from public,anon,authenticated;
create trigger guard_shareable_order_item before insert or update of order_id,product_id,variant_id,unit_price_cents,quantity on public.order_items for each row execute function store_internal.guard_shareable_order_item();
CREATE OR REPLACE FUNCTION ultra_checkout.quote(p_uid uuid, p_items jsonb, p_coupon_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    s public.store_settings%ROWTYPE;
    c public.coupons%ROWTYPE;
    v_profile_id uuid;
    v_raw jsonb;
    v_line record;
    v_photo_line record;
    v_product record;
    v_qty bigint;
    v_count bigint := 0;
    v_subtotal bigint := 0;
    v_shipping bigint := 0;
    v_eligible bigint := 0;
    v_all_eligible boolean := true;
    v_discount bigint := 0;
    v_shipping_unit integer;
    v_days integer;
    v_items jsonb := '[]'::jsonb;
    v_code text := NULLIF(upper(btrim(p_coupon_code)), '');
    v_quote jsonb;
    v_membership jsonb;
    v_requested_size_group text;
    v_private_size_group text;
BEGIN
    IF p_uid IS NULL OR p_uid IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Customer authentication required'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO STRICT s FROM public.store_settings WHERE id = 1 FOR SHARE;
    IF s.maintenance_mode THEN
        RAISE EXCEPTION 'Store is temporarily under maintenance';
    END IF;
    IF s.default_delivery_days < 0 OR s.default_shipping_cents < 0 THEN
        RAISE EXCEPTION 'Invalid store delivery configuration';
    END IF;
    v_days := s.default_delivery_days;

    IF p_items IS NULL OR pg_column_size(p_items) > 65536
       OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Invalid shopping bag';
    END IF;
    IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN
        RAISE EXCEPTION 'Shopping bag must contain 1 to 50 lines';
    END IF;

    -- Validate fields before casting and grouping.
    FOR v_raw IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        IF jsonb_typeof(v_raw) <> 'object'
           OR COALESCE(v_raw->>'variant_id', '') !~*
                 '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           OR COALESCE(jsonb_typeof(v_raw->'quantity'), '') <> 'number'
           OR COALESCE(v_raw->>'quantity', '') !~ '^[1-9][0-9]?$'
           OR COALESCE(v_raw->>'fulfillment_type', '') NOT IN ('stock','preorder')
           OR (v_raw->>'requested_size_group' IS NOT NULL AND (jsonb_typeof(v_raw->'requested_size_group')<>'string' OR v_raw->>'requested_size_group' NOT IN ('men','women','kids')))
           OR (v_raw->>'selected_photo_url' IS NOT NULL AND (
                jsonb_typeof(v_raw->'selected_photo_url') <> 'string'
                OR char_length(v_raw->>'selected_photo_url') NOT BETWEEN 1 AND 2048
           ))
        THEN
            RAISE EXCEPTION 'Invalid shopping bag item';
        END IF;
        v_count := v_count + (v_raw->>'quantity')::integer;
    END LOOP;
    IF v_count > 100 THEN
        RAISE EXCEPTION 'Maximum 100 units per order';
    END IF;

    -- Coupon lock serializes reservations and protects usage limits.
    -- Existing coupon validation stays authoritative for LIVE eligibility.
    IF v_code IS NOT NULL THEN
        IF length(v_code) > 40 OR v_code !~ '^[A-Z0-9_-]{3,40}$' THEN
            RAISE EXCEPTION 'Invalid coupon code';
        END IF;
        SELECT * INTO c FROM public.coupons
        WHERE code = v_code FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Invalid coupon code';
        END IF;
    END IF;

    SELECT cp.id INTO v_profile_id FROM public.customer_profiles cp
    WHERE cp.auth_user_id = p_uid;

    FOR v_line IN
        SELECT (e.value->>'variant_id')::uuid AS variant_id,
               e.value->>'fulfillment_type' AS fulfillment_type,
               sum((e.value->>'quantity')::integer)::bigint AS quantity
        FROM jsonb_array_elements(p_items) AS e(value)
        GROUP BY 1, 2
        ORDER BY 1, 2
    LOOP
        v_qty := v_line.quantity;
        SELECT v.id AS variant_id, v.product_id, v.size_label, v.color,
               v.gender, v.stock, v.allow_preorder, v.preorder_delivery_days,
               p.name AS product_name, p.price_cents, p.shipping_included,
               p.shipping_cost_cents, p.private_offer_request_id, p.product_type, p.shareable_offer_id
        INTO v_product
        FROM public.product_variants v
        JOIN public.products p ON p.id = v.product_id
        WHERE v.id = v_line.variant_id AND (p.active = true OR (
          p.shareable_offer_id IS NOT NULL AND ultra_checkout.shareable_offer_allowed(p.shareable_offer_id,p.id,p_uid)
        ) OR (
          p.private_offer_request_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.special_requests sr
            JOIN public.special_request_acceptances sa ON sa.request_id=sr.id AND sa.quote_version=sr.quote_version
            WHERE sr.id=p.private_offer_request_id AND sr.product_id=p.id AND sr.customer_id=p_uid
              AND sa.customer_id=p_uid AND sr.status='available' AND sr.quote_price_cents=p.price_cents
          )
        ))
        FOR SHARE OF v, p;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product or variant is unavailable';
        END IF;
        IF v_product.private_offer_request_id IS NOT NULL AND v_qty <> 1 THEN
            RAISE EXCEPTION 'This personalized offer is for one item';
        END IF;
        IF v_product.price_cents IS NULL OR v_product.price_cents < 0 THEN
            RAISE EXCEPTION 'Invalid product price';
        END IF;
        IF v_line.fulfillment_type = 'stock' THEN
            IF COALESCE(v_product.stock, 0) < v_qty THEN
                RAISE EXCEPTION 'Insufficient stock for %', v_product.product_name;
            END IF;
        ELSE
            IF v_product.allow_preorder IS DISTINCT FROM true
               OR COALESCE(v_product.preorder_delivery_days, 0) <= 0 THEN
                RAISE EXCEPTION 'Pre-order unavailable for %', v_product.product_name;
            END IF;
            v_days := GREATEST(v_days, v_product.preorder_delivery_days);
        END IF;

        IF v_product.shareable_offer_id IS NOT NULL THEN v_days:=greatest(v_days,v_product.preorder_delivery_days); END IF;

        -- Same shipping rules as administrative checkout.
        IF s.free_shipping OR v_product.shipping_included THEN
            v_shipping_unit := 0;
        ELSIF v_product.shipping_cost_cents > 0 THEN
            v_shipping_unit := v_product.shipping_cost_cents;
        ELSE
            v_shipping_unit := s.default_shipping_cents;
        END IF;

        v_subtotal := v_subtotal + v_product.price_cents::bigint * v_qty;
        v_shipping := v_shipping + v_shipping_unit::bigint * v_qty;
        IF v_subtotal + v_shipping > 2147483647 THEN
            RAISE EXCEPTION 'Order amount exceeds allowed limit';
        END IF;

        IF c.id IS NOT NULL THEN
            IF NOT c.product_restricted OR EXISTS (
                SELECT 1 FROM public.coupon_products cp
                WHERE cp.coupon_id = c.id AND cp.product_id = v_product.product_id
            ) THEN
                v_eligible := v_eligible + v_product.price_cents::bigint * v_qty;
            ELSE
                v_all_eligible := false;
            END IF;
        END IF;

        -- Stock and money above are checked in aggregate across every photo of this SKU.
        -- Split the display/snapshot rows only after validating the total quantity.
        v_private_size_group:=NULL;
        IF v_product.private_offer_request_id IS NOT NULL THEN
           SELECT requested_size_group INTO v_private_size_group FROM public.special_requests WHERE id=v_product.private_offer_request_id;
        END IF;
        FOR v_photo_line IN
            SELECT e.value->>'selected_photo_url' AS selected_photo_url,
                   e.value->>'requested_size_group' AS requested_size_group,
                   sum((e.value->>'quantity')::integer)::bigint AS quantity,
                   bool_and(coalesce(e.value->'photo_reference_confirmed' = 'true'::jsonb,false)) AS reference_confirmed
            FROM jsonb_array_elements(p_items) e(value)
            WHERE (e.value->>'variant_id')::uuid = v_line.variant_id
              AND e.value->>'fulfillment_type' = v_line.fulfillment_type
            GROUP BY 1,2 ORDER BY 1 NULLS FIRST,2 NULLS FIRST
        LOOP
            IF v_private_size_group IS NOT NULL AND v_photo_line.requested_size_group IS NOT NULL AND v_photo_line.requested_size_group<>v_private_size_group THEN
               RAISE EXCEPTION 'Size type must match the accepted private offer';
            END IF;
            v_requested_size_group:=coalesce(v_photo_line.requested_size_group,v_private_size_group);
            IF v_requested_size_group IS NOT NULL AND v_product.product_type IS DISTINCT FROM 'footwear' THEN
               RAISE EXCEPTION 'Size type applies only to footwear';
            END IF;
            IF v_photo_line.selected_photo_url IS NOT NULL THEN
                PERFORM ultra_checkout.validate_catalog_photo(v_product.product_id, v_product.variant_id,
                    v_photo_line.selected_photo_url, v_photo_line.reference_confirmed);
            END IF;
            v_items := v_items || jsonb_build_array(jsonb_build_object(
            'variant_id', v_product.variant_id,
            'product_id', v_product.product_id,
            'product_name', v_product.product_name,
            'gender', v_product.gender,
            'size_label', v_product.size_label,
            'color', v_product.color,
            'quantity', v_photo_line.quantity,
            'unit_price_cents', v_product.price_cents,
            'fulfillment_type', v_line.fulfillment_type,
            'preorder_delivery_days', CASE WHEN v_line.fulfillment_type = 'preorder'
                THEN v_product.preorder_delivery_days ELSE NULL END
            ) || CASE WHEN v_photo_line.selected_photo_url IS NULL THEN '{}'::jsonb
                       ELSE jsonb_build_object('selected_photo_url',v_photo_line.selected_photo_url) END
               || CASE WHEN v_requested_size_group IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('requested_size_group',v_requested_size_group) END);
        END LOOP;
    END LOOP;

    IF c.id IS NOT NULL THEN
        PERFORM public.validate_coupon_rules(c.id, p_uid, v_profile_id, v_subtotal::integer);

        IF v_eligible <= 0 THEN
            RAISE EXCEPTION 'No eligible products in this order';
        END IF;
        CASE c.discount_type
            WHEN 'fixed' THEN
                v_discount := LEAST(c.discount_cents::bigint, v_eligible);
            WHEN 'percentage' THEN
                v_discount := round(v_eligible::numeric * c.discount_percent / 100)::bigint;
            WHEN 'free_shipping' THEN
                IF c.product_restricted AND NOT v_all_eligible THEN
                    RAISE EXCEPTION 'All products must qualify for free shipping';
                END IF;
                v_discount := v_shipping;
            ELSE
                RAISE EXCEPTION 'Unsupported coupon discount type';
        END CASE;

        IF c.maximum_discount_cents IS NOT NULL THEN
            v_discount := LEAST(v_discount, c.maximum_discount_cents);
        END IF;
        v_discount := LEAST(v_discount, v_subtotal + v_shipping);
        IF v_discount <= 0 THEN
            RAISE EXCEPTION 'Coupon provides no applicable discount';
        END IF;
    END IF;

    -- Apply the better of the automatic membership benefit and a valid coupon.
    v_membership := ultra_checkout.membership_quote(p_uid,v_subtotal::integer);
    IF v_membership IS NOT NULL AND (v_membership->>'discount_cents')::bigint >= v_discount THEN
        v_discount := (v_membership->>'discount_cents')::bigint;
        c := NULL;
    ELSE
        v_membership := NULL;
    END IF;

    -- No separate tax charge is configured here. This is not a tax exemption.
    v_quote := jsonb_build_object(
        'items', v_items,
        'currency', s.currency,
        'subtotal_cents', v_subtotal,
        'shipping_cents', v_shipping,
        'discount_cents', v_discount,
        'tax_cents', 0,
        'total_cents', v_subtotal + v_shipping - v_discount,
        'delivery_days', v_days,
        'timezone', s.timezone,
        'coupon_id', c.id,
        'coupon_code', c.code,
        'coupon_discount_type', c.discount_type,
        'membership_benefit', v_membership
    );

    -- The key detects changes between review and submission; it is not an auth token.
    RETURN v_quote || jsonb_build_object(
        'quote_key', md5(v_quote::text),
        'estimated_delivery_at',
           ((now() AT TIME ZONE s.timezone) + make_interval(days => v_days))
               AT TIME ZONE s.timezone
    );
END;
$function$
;
