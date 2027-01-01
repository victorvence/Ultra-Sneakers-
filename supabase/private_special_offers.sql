-- Private custom offers: no public catalog listing and no changes to Stripe.
begin;
-- Fail closed if the live checkout source changed since review.
do $$ begin if (select md5(pg_get_functiondef(oid)) from pg_proc where pronamespace='ultra_checkout'::regnamespace and proname='quote') is distinct from '6fb07e0e65680abb66195db6ae3501b0' then raise exception 'Checkout baseline changed. Review before applying.';end if;end $$;
alter table public.products add column private_offer_request_id uuid, add column private_offer_image_paths text[] not null default '{}', add column private_offer_video_paths text[] not null default '{}';
alter table public.products add constraint private_offer_never_public check (private_offer_request_id is null or active=false);
create index private_offer_request_idx on public.products(private_offer_request_id) where private_offer_request_id is not null;
create policy special_offer_owner_read on public.products for select to authenticated using (private_offer_request_id is not null and exists(select 1 from public.special_requests r where r.id=private_offer_request_id and r.product_id=products.id and r.customer_id=(select auth.uid()) and r.status='available'));
create policy special_offer_variant_owner_read on public.product_variants for select to authenticated using (exists(select 1 from public.products p where p.id=product_variants.product_id and p.private_offer_request_id is not null and exists(select 1 from public.special_requests r where r.id=p.private_offer_request_id and r.product_id=p.id and r.customer_id=(select auth.uid()) and r.status='available')));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('special-offer-media','special-offer-media',false,52428800,array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/webm','video/quicktime']) on conflict(id) do nothing;
create policy special_offer_admin_media_upload on storage.objects for insert to authenticated with check(bucket_id='special-offer-media' and (select public.support_is_admin()) and exists(select 1 from public.special_requests r where r.id::text=split_part(name,'/',1)));
create policy special_offer_admin_media_read on storage.objects for select to authenticated using(bucket_id='special-offer-media' and (select public.support_is_admin()));
create policy special_offer_customer_media_read on storage.objects for select to authenticated using(bucket_id='special-offer-media' and exists(select 1 from public.products p join public.special_requests r on r.id=p.private_offer_request_id and r.product_id=p.id where r.customer_id=(select auth.uid()) and r.status='available' and (objects.name=any(p.private_offer_image_paths) or objects.name=any(p.private_offer_video_paths))));
create policy special_offer_admin_orphan_media_delete on storage.objects for delete to authenticated using(bucket_id='special-offer-media' and (select public.support_is_admin()) and not exists(select 1 from public.products p where objects.name=any(p.private_offer_image_paths) or objects.name=any(p.private_offer_video_paths)));
create or replace function store_internal.special_request_quote_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.special_request_acceptances a where a.request_id=old.id) then raise exception 'This offer was accepted and cannot be edited'; end if;
 if new.product_id is not null and not exists(select 1 from public.products p where p.id=new.product_id and p.price_cents=new.quote_price_cents and (p.active or (p.private_offer_request_id=new.id and not p.active))) then raise exception 'Choose an available catalog product or a private offer for this request matching the quoted price'; end if;
 new.quote_version:=gen_random_uuid(); return new;
end $$;
-- Create product + variant + quote atomically as an authenticated administrator. Revisions create a new private product.
create or replace function public.create_private_special_offer(p_request_id uuid,p_expected_quote_version uuid,p_details jsonb,p_images text[],p_videos text[]) returns uuid language plpgsql security invoker set search_path='' as $$
declare req public.special_requests%rowtype; product uuid; price integer; days integer; v_stock integer; v_name text; v_brand text; v_model text; v_color text; v_size text; v_type text; v_gender text; v_note text; v_description text; img text; vid text;
begin
 if (select auth.uid()) is null or not public.support_is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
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
end $$;
revoke all on function public.create_private_special_offer(uuid,uuid,jsonb,text[],text[]) from public,anon;
grant execute on function public.create_private_special_offer(uuid,uuid,jsonb,text[],text[]) to authenticated;
-- Prevent any other order path from selling a private offer to the wrong customer.
create or replace function store_internal.private_offer_order_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.products%rowtype; v_product_id uuid; owner_id uuid;
begin
 if new.variant_id is not null then select product_id into v_product_id from public.product_variants where id=new.variant_id;end if;
 select * into p from public.products where id=coalesce(v_product_id,new.product_id) and private_offer_request_id is not null;
 if not found and new.product_id is not null then select * into p from public.products where id=new.product_id and private_offer_request_id is not null;end if;
 if p.id is null then return new;end if;
 select customer_id into owner_id from public.orders where id=new.order_id;
 if owner_id is null or new.product_id is distinct from p.id or v_product_id is distinct from p.id or new.quantity<>1 or new.unit_price_cents<>p.price_cents or not exists(select 1 from public.special_requests r join public.special_request_acceptances a on a.request_id=r.id and a.quote_version=r.quote_version where r.id=p.private_offer_request_id and r.product_id=p.id and r.customer_id=owner_id and a.customer_id=owner_id and r.quote_price_cents=p.price_cents and r.status='available') then raise exception 'Private offer is not available to this customer' using errcode='42501';end if;
 return new;
end $$;
revoke all on function store_internal.private_offer_order_guard() from public,anon,authenticated;
create trigger private_offer_order_guard before insert or update of product_id,variant_id,order_id,unit_price_cents,quantity on public.order_items for each row execute function store_internal.private_offer_order_guard();
-- Private offers cannot be edited into public products or change quoted terms.
create or replace function store_internal.private_offer_product_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.private_offer_request_id is not null and (new.private_offer_request_id is distinct from old.private_offer_request_id or new.name is distinct from old.name or new.price_cents is distinct from old.price_cents or new.brand is distinct from old.brand or new.model is distinct from old.model or new.description is distinct from old.description or new.shipping_included is distinct from old.shipping_included or new.shipping_cost_cents is distinct from old.shipping_cost_cents or new.private_offer_image_paths is distinct from old.private_offer_image_paths or new.private_offer_video_paths is distinct from old.private_offer_video_paths) then raise exception 'Revise private offers from Special Requests, not the catalog';end if;
 if old.private_offer_request_id is null and new.private_offer_request_id is not null then raise exception 'Create a new private offer instead of converting a catalog product';end if;
 return new;
end $$;
create trigger private_offer_product_guard before update on public.products for each row execute function store_internal.private_offer_product_guard();
-- Protect private offer identity and order ownership from alternate administrative paths.
create or replace function store_internal.private_offer_variant_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.products p where p.id=old.product_id and p.private_offer_request_id is not null) and (new.product_id is distinct from old.product_id or new.size_label is distinct from old.size_label or new.color is distinct from old.color or new.gender is distinct from old.gender or new.allow_preorder is distinct from old.allow_preorder or new.preorder_delivery_days is distinct from old.preorder_delivery_days) then raise exception 'Revise the private offer instead of editing its variant';end if;
 return new;
end $$;
create trigger private_offer_variant_guard before update on public.product_variants for each row execute function store_internal.private_offer_variant_guard();
create or replace function store_internal.private_offer_order_owner_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.customer_id is distinct from old.customer_id and exists(select 1 from public.order_items i join public.products p on p.id=i.product_id join public.special_requests r on r.id=p.private_offer_request_id where i.order_id=old.id and r.customer_id is distinct from new.customer_id) then raise exception 'Private offer order cannot be transferred to another customer';end if;
 return new;
end $$;
revoke all on function store_internal.private_offer_order_owner_guard() from public,anon,authenticated;
create trigger private_offer_order_owner_guard before update of customer_id on public.orders for each row execute function store_internal.private_offer_order_owner_guard();
-- Context links attach only to the customer's own support thread.
alter table public.support_messages add column special_request_id uuid, add column product_ref_id uuid;
create or replace function store_internal.support_reference_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.special_request_id is not null and not exists(select 1 from public.special_requests r where r.id=new.special_request_id and r.customer_id=new.customer_id) then raise exception 'Request does not belong to this conversation' using errcode='42501';end if;
 if new.product_ref_id is not null and not exists(select 1 from public.products p where p.id=new.product_ref_id and (p.active or exists(select 1 from public.special_requests r where r.id=p.private_offer_request_id and r.product_id=p.id and r.customer_id=new.customer_id and r.status='available'))) then raise exception 'Product is not available for this conversation' using errcode='42501';end if;
 return new;
end $$;
revoke all on function store_internal.support_reference_guard() from public,anon,authenticated;
create trigger support_reference_guard before insert or update of special_request_id,product_ref_id,customer_id on public.support_messages for each row execute function store_internal.support_reference_guard();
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
               p.shipping_cost_cents, p.private_offer_request_id
        INTO v_product
        FROM public.product_variants v
        JOIN public.products p ON p.id = v.product_id
        WHERE v.id = v_line.variant_id AND (p.active = true OR (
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

        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'variant_id', v_product.variant_id,
            'product_id', v_product.product_id,
            'product_name', v_product.product_name,
            'gender', v_product.gender,
            'size_label', v_product.size_label,
            'color', v_product.color,
            'quantity', v_qty,
            'unit_price_cents', v_product.price_cents,
            'fulfillment_type', v_line.fulfillment_type,
            'preorder_delivery_days', CASE WHEN v_line.fulfillment_type = 'preorder'
                THEN v_product.preorder_delivery_days ELSE NULL END
        ));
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
        'coupon_discount_type', c.discount_type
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
commit;
