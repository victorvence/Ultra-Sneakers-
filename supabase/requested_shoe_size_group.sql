-- Requested size type is an independent label, not a stock conversion.
ALTER TABLE public.order_items ADD COLUMN requested_size_group text CHECK(requested_size_group IN ('men','women','kids'));
ALTER TABLE public.special_requests ADD COLUMN requested_size_group text CHECK(requested_size_group IN ('men','women','kids'));
CREATE FUNCTION ultra_checkout.guard_requested_size_group() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.requested_size_group IS DISTINCT FROM OLD.requested_size_group THEN RAISE EXCEPTION 'Requested size type is an immutable order snapshot';END IF;
 IF TG_OP='INSERT' AND NEW.requested_size_group IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=NEW.product_id AND p.product_type='footwear') THEN RAISE EXCEPTION 'Size type applies only to footwear';END IF;
 RETURN NEW;
END;$$;
REVOKE ALL ON FUNCTION ultra_checkout.guard_requested_size_group() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER order_item_size_group_guard BEFORE INSERT OR UPDATE OF requested_size_group ON public.order_items FOR EACH ROW EXECUTE FUNCTION ultra_checkout.guard_requested_size_group();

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
               p.shipping_cost_cents, p.private_offer_request_id, p.product_type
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
        quantity, unit_price_cents, fulfillment_type, preorder_delivery_days, reserved_stock, selected_photo_url, requested_size_group
    )
    SELECT v_order_id, (x.value->>'product_id')::uuid, (x.value->>'variant_id')::uuid,
           x.value->>'product_name', x.value->>'size_label', x.value->>'color',
           x.value->>'gender', (x.value->>'quantity')::integer,
           (x.value->>'unit_price_cents')::integer, x.value->>'fulfillment_type',
           (x.value->>'preorder_delivery_days')::integer, 0, x.value->>'selected_photo_url', x.value->>'requested_size_group'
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
CREATE OR REPLACE FUNCTION store_internal.post_order_support_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE o public.orders%ROWTYPE; summary text;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=NEW.id;
 IF NOT FOUND OR o.is_test OR o.customer_id IS NULL OR o.source NOT IN ('website','ios','android') OR o.status='cancelled' THEN RETURN NEW; END IF;

 -- Serialize with block/unblock updates without modifying existing thread flags.
 INSERT INTO public.support_threads(customer_id) VALUES(o.customer_id) ON CONFLICT(customer_id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.support_threads WHERE customer_id=o.customer_id AND NOT blocked FOR UPDATE) THEN RETURN NEW; END IF;

 SELECT string_agg(
   left(i.product_name,120) || ' × ' || i.quantity::text ||
   CASE WHEN nullif(i.size_label,'') IS NOT NULL THEN ' · '||CASE WHEN i.requested_size_group IS NULL THEN 'Size ' ELSE 'US ' END||left(i.size_label,32)||CASE WHEN i.requested_size_group IS NULL THEN '' ELSE ' '||initcap(i.requested_size_group) END ELSE '' END ||
   CASE WHEN nullif(i.color,'') IS NOT NULL THEN ' · '||left(i.color,40) ELSE '' END,
   E'\n' ORDER BY i.id
 ) INTO summary FROM public.order_items i WHERE i.order_id=o.id;
 IF summary IS NULL THEN RETURN NEW; END IF;

 -- System-generated, never from a user or a member of staff. The existing
 -- chat notification triggers ignore a NULL sender; paid-order notifications
 -- continue unchanged and no separate email/SMS is sent.
 INSERT INTO public.support_messages(customer_id,sender_id,body,order_ref_id,system_order_number)
 VALUES(o.customer_id,NULL,'Status at checkout: '||replace(o.status,'_',' ')||E'\n'||left(summary,11000),o.id,o.order_number)
 ON CONFLICT(order_ref_id) WHERE order_ref_id IS NOT NULL DO NOTHING;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 -- Never interrupt an otherwise valid checkout if the optional chat fails.
 RAISE WARNING 'Order receipt unavailable for % (%).',NEW.id,SQLSTATE;
 RETURN NEW;
END $function$

;
CREATE OR REPLACE FUNCTION public.submit_product_color_request_v2(p_request_id uuid, p_product_id uuid, p_gender text, p_size_label text, p_photo_path text, p_color text, p_note text, p_size_group text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE uid uuid:=auth.uid();p public.products%rowtype;existing public.special_requests%rowtype;is_blocked boolean;size_value text:=btrim(coalesce(p_size_label,''));color_value text:=btrim(coalesce(p_color,''));note_value text:=btrim(coalesce(p_note,''));
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to request a color' USING ERRCODE='42501';END IF;
 IF p_request_id IS NULL OR p_product_id IS NULL OR p_gender NOT IN ('men','women','unisex') OR p_gender IS NULL OR length(size_value) NOT BETWEEN 1 AND 40 OR length(color_value)>100 OR length(note_value)>2000 THEN RAISE EXCEPTION 'Choose a valid size and enter your color details';END IF;
 IF p_size_group IS NOT NULL AND p_size_group NOT IN ('men','women','kids') THEN RAISE EXCEPTION 'Select Men, Women or Kids';END IF;
 IF p_photo_path IS NULL OR NOT p_photo_path ~ ('^'||uid::text||'/'||p_request_id::text||'\.(jpg|png|webp|heic|heif)$') THEN RAISE EXCEPTION 'Upload a valid private reference photo' USING ERRCODE='42501';END IF;
 -- Serialize retries and reject a changed payload with the same request id.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 SELECT * INTO existing FROM public.special_requests r WHERE r.id=p_request_id;
 IF FOUND THEN
   IF existing.customer_id=uid AND existing.source_product_id=p_product_id AND existing.requested_gender=p_gender AND existing.size_label=size_value AND existing.photo_path=p_photo_path AND existing.color=color_value AND existing.description=note_value AND existing.requested_size_group IS NOT DISTINCT FROM p_size_group THEN RETURN existing.id; END IF;
   RAISE EXCEPTION 'Request identity has already been used' USING ERRCODE='42501';
 END IF;
 SELECT * INTO p FROM public.products WHERE id=p_product_id AND active AND private_offer_request_id IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'This catalog product is not available';END IF;
 IF p.product_type='footwear' AND p_size_group IS NULL THEN RAISE EXCEPTION 'Select Men, Women or Kids';END IF;
 IF p.product_type IS DISTINCT FROM 'footwear' AND p_size_group IS NOT NULL THEN RAISE EXCEPTION 'Size type applies only to footwear';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=p_product_id AND v.gender=p_gender AND v.size_label=size_value) THEN RAISE EXCEPTION 'Select a size from this product';END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='special-requests-private' AND o.name=p_photo_path) THEN RAISE EXCEPTION 'Upload the reference photo first';END IF;
 INSERT INTO public.support_threads(customer_id) VALUES(uid) ON CONFLICT(customer_id) DO NOTHING;
 SELECT blocked INTO is_blocked FROM public.support_threads WHERE customer_id=uid FOR UPDATE;
 IF is_blocked THEN RAISE EXCEPTION 'This conversation cannot receive messages' USING ERRCODE='42501';END IF;
 INSERT INTO public.special_requests(id,customer_id,source_product_id,requested_gender,requested_size_group,brand,model,color,size_label,description,photo_path)
 VALUES(p_request_id,uid,p_product_id,p_gender,p_size_group,left(coalesce(p.brand,''),100),left(coalesce(p.name,'Product'),150),color_value,size_value,note_value,p_photo_path);
 INSERT INTO public.support_messages(customer_id,sender_id,body,attachment_path,attachment_type,special_request_id,product_ref_id,is_color_request)
 VALUES(uid,uid,'COLOR REQUEST · '||concat_ws(' ',p.brand,p.name)||E'\nSize: '||CASE WHEN p_size_group IS NOT NULL THEN 'US '||size_value||' '||initcap(p_size_group) ELSE size_value||' ('||p_gender||')' END||case when color_value<>'' then E'\nRequested color: '||color_value else '' end||case when note_value<>'' then E'\n'||note_value else '' end||E'\nAwaiting availability and price. No payment has been made.',p_photo_path,'image',p_request_id,p_product_id,true);
 RETURN p_request_id;
END;$function$

;
REVOKE ALL ON FUNCTION public.submit_product_color_request_v2(uuid,uuid,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_product_color_request_v2(uuid,uuid,text,text,text,text,text,text) TO authenticated;
