-- Store-managed Sales Tax. No Stripe Tax settings are changed.
-- This feature is deliberately disabled until the existing storefront supports address-based quotes.
create table public.sales_tax_settings (
 id integer primary key check(id=1),
 enabled boolean not null default false,
 web_checkout_verified boolean not null default false,
 check(not enabled or web_checkout_verified)
);
insert into public.sales_tax_settings(id) values(1);
create table public.sales_tax_rules (
 id uuid primary key default gen_random_uuid(),
 country text not null check(country in ('US','CA')),
 region text not null check(length(region) between 1 and 120 and region=upper(btrim(region))),
 city text not null check(length(city) between 1 and 120 and city=upper(btrim(city))),
 postal_code text not null check(length(postal_code) between 1 and 12 and postal_code=upper(replace(btrim(postal_code),' ',''))),
 tax_category text not null check(tax_category in ('footwear','clothing','other','shipping')),
 rate_percent numeric(7,4) not null check(rate_percent between 0 and 100),
 source_url text not null check(source_url ~ '^https://[^[:space:]]+$' and length(source_url)<=1000),
 verified_until date not null,
 active boolean not null default true,
 unique(country,region,city,postal_code,tax_category)
);
alter table public.sales_tax_rules enable row level security;
alter table public.sales_tax_settings enable row level security;
revoke all on public.sales_tax_rules,public.sales_tax_settings from public,anon,authenticated;
grant select,insert,update on public.sales_tax_rules to authenticated;
grant select on public.sales_tax_settings to authenticated;
grant update(enabled) on public.sales_tax_settings to authenticated;
grant all on public.sales_tax_rules,public.sales_tax_settings to service_role;
create policy "Admin tax rules" on public.sales_tax_rules for all to authenticated
using (exists(select 1 from public.admins a where a.user_id=(select auth.uid())))
with check (exists(select 1 from public.admins a where a.user_id=(select auth.uid())));
create policy "Admin read tax settings" on public.sales_tax_settings for select to authenticated
using (exists(select 1 from public.admins a where a.user_id=(select auth.uid())));
create policy "Admin update tax settings" on public.sales_tax_settings for update to authenticated
using (exists(select 1 from public.admins a where a.user_id=(select auth.uid())))
with check (exists(select 1 from public.admins a where a.user_id=(select auth.uid())));

alter table public.orders add column tax_calculation jsonb;

create or replace function ultra_checkout.quote_with_sales_tax(p_uid uuid, p_items jsonb, p_coupon_code text, p_address jsonb)
returns jsonb language plpgsql set search_path to '' as $fn$
declare
 q jsonb; cfg public.sales_tax_settings%rowtype; rule public.sales_tax_rules%rowtype;
 country_code text; region_name text; city_name text; postal text;
 coupon public.coupons%rowtype; rec record;
 eligible numeric; discount numeric; base numeric; tax bigint := 0; line_tax bigint;
 breakdown jsonb := '[]'::jsonb;
begin
 q:=ultra_checkout.quote(p_uid,p_items,p_coupon_code);
 select * into strict cfg from public.sales_tax_settings where id=1 for share;
 if not cfg.enabled then return q; end if;
 if p_address is null or jsonb_typeof(p_address)<>'object' then raise exception 'Update checkout to calculate Sales Tax by delivery address'; end if;
 country_code:=case upper(btrim(p_address->>'country')) when 'US' then 'US' when 'USA' then 'US' when 'UNITED STATES' then 'US' when 'UNITED STATES OF AMERICA' then 'US' when 'CA' then 'CA' when 'CANADA' then 'CA' else null end;
 region_name:=upper(btrim(p_address->>'state')); city_name:=upper(btrim(p_address->>'city')); postal:=upper(replace(btrim(p_address->>'postal_code'),' ',''));
 if country_code is null or coalesce(region_name,'')='' or coalesce(city_name,'')='' or coalesce(postal,'')='' or coalesce(btrim(p_address->>'line1'),'')='' then raise exception 'A complete US or Canadian shipping address is required for Sales Tax'; end if;
 if q->>'coupon_id' is not null then select * into strict coupon from public.coupons where id=(q->>'coupon_id')::uuid; end if;
 discount:=case when coupon.discount_type='free_shipping' then 0 else (q->>'discount_cents')::numeric end;
 select coalesce(sum((i->>'unit_price_cents')::numeric*(i->>'quantity')::numeric),0) into eligible
 from jsonb_array_elements(q->'items') i
 where coupon.id is null or not coupon.product_restricted or exists(select 1 from public.coupon_products cp where cp.coupon_id=coupon.id and cp.product_id=(i->>'product_id')::uuid);
 for rec in
  select p.product_type as category,
   sum((i->>'unit_price_cents')::numeric*(i->>'quantity')::numeric) as amount,
   sum(case when coupon.id is null or not coupon.product_restricted or exists(select 1 from public.coupon_products cp where cp.coupon_id=coupon.id and cp.product_id=p.id) then (i->>'unit_price_cents')::numeric*(i->>'quantity')::numeric else 0 end) as eligible_amount
  from jsonb_array_elements(q->'items') i join public.products p on p.id=(i->>'product_id')::uuid group by p.product_type
  union all select 'shipping',(q->>'shipping_cents')::numeric-case when coupon.discount_type='free_shipping' then (q->>'discount_cents')::numeric else 0 end,0::numeric
  order by category
 loop
  base:=greatest(0,rec.amount-case when rec.category='shipping' or eligible<=0 then 0 else discount*rec.eligible_amount/eligible end);
  if base=0 then continue; end if;
  -- An absent or expired rule is not a tax exemption. Never guess a rate.
  select * into rule from public.sales_tax_rules r where r.country=country_code and r.region=region_name and r.city=city_name and r.postal_code=postal and r.tax_category=rec.category and r.active and r.verified_until>=current_date for share;
  if not found then raise exception 'Sales Tax has not been verified for this delivery address and product category. Contact the store.'; end if;
  line_tax:=round(base*rule.rate_percent/100)::bigint;
  tax:=tax+line_tax;
  breakdown:=breakdown||jsonb_build_array(jsonb_build_object('category',rec.category,'rate_percent',rule.rate_percent,'taxable_base_cents',round(base,2),'tax_cents',line_tax,'source_url',rule.source_url,'verified_until',rule.verified_until));
 end loop;
 if tax+(q->>'total_cents')::bigint>2147483647 then raise exception 'Order amount exceeds allowed limit'; end if;
 q:=q||jsonb_build_object('tax_cents',tax,'total_cents',(q->>'total_cents')::bigint+tax,'tax_calculation',jsonb_build_object('country',country_code,'region',region_name,'city',city_name,'postal_code',postal,'lines',breakdown));
 return q||jsonb_build_object('quote_key',md5((q-'quote_key'-'estimated_delivery_at')::text));
end;
$fn$;
revoke all on function ultra_checkout.quote_with_sales_tax(uuid,jsonb,text,jsonb) from public,anon,authenticated;

create or replace function public.preview_customer_checkout_with_tax(p_items jsonb,p_coupon_code text,p_shipping_address jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $fn$
declare v_uid uuid := ultra_checkout.require_customer(); q jsonb;
begin
 q:=ultra_checkout.quote_with_sales_tax(v_uid,p_items,p_coupon_code,p_shipping_address);
 return q-'coupon_id';
end;
$fn$;
revoke all on function public.preview_customer_checkout_with_tax(jsonb,text,jsonb) from public,anon;
grant execute on function public.preview_customer_checkout_with_tax(jsonb,text,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.preview_customer_checkout(p_items jsonb, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_uid uuid := ultra_checkout.require_customer();
    v_quote jsonb;
BEGIN
    v_quote := ultra_checkout.quote_with_sales_tax(v_uid, p_items, p_coupon_code, NULL);
    RETURN v_quote - 'coupon_id';
END;
$function$
;
CREATE OR REPLACE FUNCTION public.submit_customer_checkout(p_items jsonb, p_customer_name text, p_customer_phone text, p_shipping_address jsonb, p_payment_method text, p_source text, p_request_id uuid, p_expected_quote_key text, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_uid uuid := ultra_checkout.require_customer();
    v_payload jsonb;
    v_fingerprint text;
    v_previous ultra_checkout.requests%ROWTYPE;
    v_quote jsonb;
    v_item jsonb;
    v_order_id uuid;
    v_profile_id uuid;
    v_email text;
    v_name text := NULLIF(btrim(p_customer_name), '');
    v_phone text := NULLIF(btrim(p_customer_phone), '');
    v_address jsonb;
    v_line1 text;
    v_line2 text;
    v_city text;
    v_state text;
    v_postal text;
    v_country text;
    v_method text;
    v_coupon_id uuid;
    v_discount integer;
    v_enabled boolean;
BEGIN
    IF p_request_id IS NULL OR p_expected_quote_key IS NULL
       OR p_expected_quote_key !~ '^[0-9a-f]{32}$' THEN
        RAISE EXCEPTION 'A valid checkout review and request ID are required';
    END IF;
    -- Keep a bounded canonical payload for idempotent retries.
    IF p_items IS NULL OR pg_column_size(p_items) > 65536
       OR p_shipping_address IS NULL OR pg_column_size(p_shipping_address) > 8192
       OR length(COALESCE(p_customer_name, '')) > 200
       OR length(COALESCE(p_customer_phone, '')) > 80
       OR length(COALESCE(p_payment_method, '')) > 200
       OR length(COALESCE(p_source, '')) > 30
       OR length(COALESCE(p_coupon_code, '')) > 100 THEN
        RAISE EXCEPTION 'Invalid checkout information';
    END IF;
    v_payload := jsonb_build_object(
        'items', p_items, 'name', v_name, 'phone', v_phone,
        'address', p_shipping_address, 'payment', p_payment_method,
        'source', p_source, 'quote_key', p_expected_quote_key,
        'coupon', NULLIF(upper(btrim(p_coupon_code)), '')
    );

    v_fingerprint := encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex');

    -- Same customer cannot submit concurrently; retry is safe if network fails.
    PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 2822));
    SELECT * INTO v_previous FROM ultra_checkout.requests
    WHERE customer_id = v_uid AND request_id = p_request_id;
    IF FOUND THEN
        IF v_previous.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
            RAISE EXCEPTION 'Request ID already used for different checkout information';
        END IF;
        IF v_previous.order_id IS NULL THEN
            RAISE EXCEPTION 'The previous order is no longer available';
        END IF;
        RETURN ultra_checkout.order_response(v_previous.order_id, v_uid);
    END IF;

    SELECT live_enabled INTO STRICT v_enabled
    FROM ultra_checkout.control WHERE id = 1 FOR SHARE;
    IF NOT v_enabled THEN
        RAISE EXCEPTION 'Customer checkout is not open yet';
    END IF;

    IF v_name IS NULL OR char_length(v_name) > 120
       OR v_phone IS NULL OR char_length(v_phone) NOT BETWEEN 5 AND 40 THEN
        RAISE EXCEPTION 'Full name and phone number are required';
    END IF;
    IF p_source IS NULL OR p_source NOT IN ('website','ios','android') THEN
        RAISE EXCEPTION 'Invalid customer checkout source';
    END IF;

    IF jsonb_typeof(p_shipping_address) <> 'object' THEN
        RAISE EXCEPTION 'A shipping address is required';
    END IF;
    v_line1 := NULLIF(btrim(p_shipping_address->>'line1'), '');
    v_line2 := NULLIF(btrim(p_shipping_address->>'line2'), '');
    v_city := NULLIF(btrim(p_shipping_address->>'city'), '');
    v_state := NULLIF(btrim(p_shipping_address->>'state'), '');
    v_postal := NULLIF(btrim(p_shipping_address->>'postal_code'), '');
    v_country := NULLIF(btrim(p_shipping_address->>'country'), '');
    IF v_line1 IS NULL OR v_city IS NULL OR v_country IS NULL
       OR length(v_line1) > 200 OR length(v_line2) > 200
       OR length(v_city) > 120 OR length(v_state) > 120
       OR length(v_postal) > 30 OR length(v_country) > 100 THEN
        RAISE EXCEPTION 'Complete the shipping address';
    END IF;
    IF upper(v_country) IN ('US','USA','UNITED STATES','UNITED STATES OF AMERICA')
       AND (v_state IS NULL OR v_postal IS NULL) THEN
        RAISE EXCEPTION 'State and ZIP code are required for US delivery';
    END IF;
    v_address := jsonb_build_object(
        'line1', v_line1, 'line2', v_line2,
        'city', v_city, 'state', v_state, 'postal_code', v_postal,
        'country', v_country,
        'address', concat_ws(', ', v_line1, v_line2, v_city, v_state, v_postal, v_country)
    );

    -- Only an enabled manual payment method may be selected.
    SELECT pm.name INTO v_method FROM public.payment_methods pm
    WHERE pm.code = btrim(p_payment_method)
      AND pm.enabled = true AND pm.integration_type = 'manual'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment method is unavailable';
    END IF;

    -- Recalculate EVERYTHING. Never trust the price displayed by the app.
    v_quote := ultra_checkout.quote_with_sales_tax(v_uid, p_items, p_coupon_code, v_address);
    IF (v_quote->>'quote_key') IS DISTINCT FROM p_expected_quote_key THEN
        RAISE EXCEPTION 'Checkout changed. Review the updated total before placing the order';
    END IF;

    -- Verified account identity; no matching or linking profiles by email alone.
    SELECT u.email INTO STRICT v_email FROM auth.users u WHERE u.id = v_uid;
    INSERT INTO public.customers (id, full_name, phone)
    VALUES (v_uid, v_name, v_phone)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.customer_profiles (
        auth_user_id, full_name, email, phone, shipping_address, source
    ) VALUES (
        v_uid, v_name, v_email, v_phone, v_address, p_source
    ) ON CONFLICT (auth_user_id) DO NOTHING;

    SELECT cp.id INTO v_profile_id FROM public.customer_profiles cp
    WHERE cp.auth_user_id = v_uid AND cp.active = true
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer account is inactive' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.orders (
        customer_id, customer_profile_id, customer_name, customer_email, customer_phone,
        shipping_address, source, subtotal_cents, shipping_cents, discount_cents, tax_cents,
        payment_method, payment_status, status, is_test, estimated_delivery_at
    ) VALUES (
        v_uid, v_profile_id, v_name, v_email, v_phone,
        v_address, p_source,
        (v_quote->>'subtotal_cents')::integer,
        (v_quote->>'shipping_cents')::integer, 0, (v_quote->>'tax_cents')::integer,
        v_method, 'unpaid', 'pending', false,
        (v_quote->>'estimated_delivery_at')::timestamptz
    ) RETURNING id INTO v_order_id;

    INSERT INTO public.order_items (
        order_id, product_id, variant_id, product_name, size_label, color, gender,
        quantity, unit_price_cents, fulfillment_type, preorder_delivery_days, reserved_stock
    )
    SELECT v_order_id, (x.value->>'product_id')::uuid, (x.value->>'variant_id')::uuid,
           x.value->>'product_name', x.value->>'size_label', x.value->>'color',
           x.value->>'gender', (x.value->>'quantity')::integer,
           (x.value->>'unit_price_cents')::integer, x.value->>'fulfillment_type',
           (x.value->>'preorder_delivery_days')::integer, 0
    FROM jsonb_array_elements(v_quote->'items') AS x(value);

    -- Keep existing administrative stock lifecycle: the PENDING order
    -- has not reserved physical stock; admin confirmation validates/reserves it.
    -- Use existing order-level coupon validators and ledger to prevent drift.
    v_coupon_id := (v_quote->>'coupon_id')::uuid;
    IF v_coupon_id IS NOT NULL THEN
        PERFORM public.validate_coupon_for_order(v_coupon_id, v_order_id);
        v_discount := public.calculate_coupon_discount(v_coupon_id, v_order_id);

        IF v_discount IS DISTINCT FROM (v_quote->>'discount_cents')::integer THEN
            RAISE EXCEPTION 'Coupon changed. Review checkout again';
        END IF;
        INSERT INTO public.coupon_redemptions (
            coupon_id, order_id, customer_id, customer_profile_id,
            coupon_code, discount_type, discount_cents, status, is_test
        ) VALUES (
            v_coupon_id, v_order_id, v_uid, v_profile_id,
            v_quote->>'coupon_code', v_quote->>'coupon_discount_type',
            v_discount, 'reserved', false
        );
        UPDATE public.orders SET
            coupon_id = v_coupon_id,
            coupon_code = v_quote->>'coupon_code',
            coupon_discount_cents = v_discount,
            discount_cents = v_discount,
            updated_at = now()
        WHERE id = v_order_id;
    END IF;

    IF v_quote ? 'tax_calculation' THEN
        UPDATE public.orders SET tax_calculation=v_quote->'tax_calculation' WHERE id=v_order_id;
    END IF;

    -- Verify final generated total matches the reviewed amount.
    IF NOT EXISTS (
        SELECT 1 FROM public.orders o
        WHERE o.id = v_order_id
          AND o.total_cents = (v_quote->>'total_cents')::integer
          AND o.customer_id = v_uid AND o.is_test = false
          AND o.status = 'pending' AND o.payment_status = 'unpaid'
    ) THEN
        RAISE EXCEPTION 'Checkout could not be verified';
    END IF;

    INSERT INTO ultra_checkout.requests (customer_id, request_id, request_fingerprint, order_id)
    VALUES (v_uid, p_request_id, v_fingerprint, v_order_id);

    RETURN ultra_checkout.order_response(v_order_id, v_uid);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_customer_checkout_config()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    s public.store_settings%ROWTYPE;
    v_enabled boolean;
    v_methods jsonb;
BEGIN
    SELECT * INTO STRICT s FROM public.store_settings WHERE id = 1;
    SELECT live_enabled INTO STRICT v_enabled
    FROM ultra_checkout.control WHERE id = 1;

    SELECT COALESCE(
        jsonb_agg(jsonb_build_object('code', pm.code, 'name', pm.name)
                  ORDER BY pm.display_order, pm.name), '[]'::jsonb)
    INTO v_methods
    FROM public.payment_methods pm
    WHERE pm.enabled = true AND pm.integration_type = 'manual';

    RETURN jsonb_build_object(
        'store_name', s.store_name,
        'currency', s.currency,
        'free_shipping', s.free_shipping,
        'default_delivery_days', s.default_delivery_days,
        'maintenance_mode', s.maintenance_mode,
        'maintenance_message', s.maintenance_message,
        'customer_registration_enabled', s.customer_registration_enabled,
        'checkout_enabled', v_enabled AND NOT s.maintenance_mode,
        'payment_methods', v_methods,
        'payment_integration', 'manual',
        'sales_tax_enabled', (SELECT enabled FROM public.sales_tax_settings WHERE id=1)
    );
END;
$function$
;

-- Once an online order has its verified Sales Tax snapshot, its monetary components
-- cannot be changed without a new reviewed order. Payment status and shipping lifecycle are unaffected.
create or replace function ultra_checkout.protect_tax_snapshot() returns trigger language plpgsql set search_path to '' as $fn$
begin
 if old.tax_calculation is not null and (new.tax_calculation is distinct from old.tax_calculation or new.subtotal_cents is distinct from old.subtotal_cents or new.shipping_cents is distinct from old.shipping_cents or new.discount_cents is distinct from old.discount_cents or new.tax_cents is distinct from old.tax_cents) then
   raise exception 'Sales Tax was reviewed for this order. Create a new checkout quote instead of changing the total.';
 end if;
 return new;
end;
$fn$;
create trigger protect_sales_tax_snapshot before update on public.orders for each row execute function ultra_checkout.protect_tax_snapshot();
