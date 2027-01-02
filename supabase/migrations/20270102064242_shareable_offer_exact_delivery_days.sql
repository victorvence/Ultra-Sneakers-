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
    v_days := 0;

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
        IF v_product.shareable_offer_id IS NULL THEN v_days:=greatest(v_days,s.default_delivery_days); END IF;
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