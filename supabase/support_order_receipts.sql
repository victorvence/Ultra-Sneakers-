-- System-generated support receipts and narrowly scoped customer details.
-- No payment references, addresses or card information in chat.
ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS order_ref_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS system_order_number text,
  ALTER COLUMN sender_id DROP NOT NULL;

ALTER TABLE public.support_messages ADD CONSTRAINT support_order_system_message_check CHECK (
  (sender_id IS NOT NULL AND order_ref_id IS NULL AND system_order_number IS NULL)
  OR (sender_id IS NULL AND order_ref_id IS NOT NULL AND system_order_number IS NOT NULL
    AND attachment_path IS NULL AND attachment_type IS NULL AND special_request_id IS NULL AND product_ref_id IS NULL)
);
CREATE UNIQUE INDEX support_order_receipt_once ON public.support_messages(order_ref_id) WHERE order_ref_id IS NOT NULL;

-- Ordinary authenticated clients cannot create system events, even administrators.
ALTER POLICY support_message_send ON public.support_messages
 WITH CHECK (
  order_ref_id IS NULL AND system_order_number IS NULL AND sender_id = auth.uid() AND
  (public.support_is_admin() OR (customer_id=auth.uid() AND EXISTS (
    SELECT 1 FROM public.support_threads t
    WHERE t.customer_id=support_messages.customer_id AND NOT t.blocked
  )))
 );

CREATE OR REPLACE FUNCTION store_internal.post_order_support_receipt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; summary text;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=NEW.id;
 IF NOT FOUND OR o.is_test OR o.customer_id IS NULL OR o.source NOT IN ('website','ios','android') OR o.status='cancelled' THEN RETURN NEW; END IF;

 -- Serialize with block/unblock updates without modifying existing thread flags.
 INSERT INTO public.support_threads(customer_id) VALUES(o.customer_id) ON CONFLICT(customer_id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.support_threads WHERE customer_id=o.customer_id AND NOT blocked FOR UPDATE) THEN RETURN NEW; END IF;

 SELECT string_agg(
   left(i.product_name,120) || ' × ' || i.quantity::text ||
   CASE WHEN nullif(i.size_label,'') IS NOT NULL THEN ' · Size '||left(i.size_label,32) ELSE '' END ||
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
END $$;
REVOKE ALL ON FUNCTION store_internal.post_order_support_receipt() FROM PUBLIC,anon,authenticated;

-- Run after checkout has inserted its item lines, in the same transaction.
-- A failed or rolled-back checkout leaves no chat receipt.
CREATE CONSTRAINT TRIGGER support_order_receipt_after_checkout
 AFTER INSERT ON public.orders
 DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION store_internal.post_order_support_receipt();

-- Revoking/reassigning ownership or reclassifying as test invalidates a
-- previous receipt. It must not remain visible in the previous customer's chat.
CREATE OR REPLACE FUNCTION store_internal.remove_invalid_order_receipt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM public.support_messages m
 WHERE m.order_ref_id=NEW.id AND (NEW.is_test OR m.customer_id IS DISTINCT FROM NEW.customer_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION store_internal.remove_invalid_order_receipt() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER support_order_receipt_privacy
 AFTER UPDATE OF customer_id,is_test ON public.orders
 FOR EACH ROW WHEN (OLD.customer_id IS DISTINCT FROM NEW.customer_id OR OLD.is_test IS DISTINCT FROM NEW.is_test)
 EXECUTE FUNCTION store_internal.remove_invalid_order_receipt();

-- Only staff with Special Requests read permission can look up requester contact
-- details. No customer directory, addresses, notes, metadata dumps or payment data.
CREATE OR REPLACE FUNCTION public.special_request_customer_contacts(p_request_ids uuid[])
RETURNS TABLE(request_id uuid,customer_name text,customer_email text,customer_phone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_admin_access('special_requests',false) THEN
   RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF coalesce(cardinality(p_request_ids),0)>200 THEN RAISE EXCEPTION 'Request list exceeds limit'; END IF;
 RETURN QUERY SELECT r.id,
   coalesce(nullif(trim(p.full_name),''),nullif(trim(u.raw_user_meta_data->'store_profile'->>'Full name'),''),nullif(trim(u.raw_user_meta_data->>'full_name'),''),nullif(trim(u.raw_user_meta_data->>'name'),''),
     nullif(trim(u.raw_user_meta_data->'store_profile'->>'Username'),''),'Customer '||upper(right(r.customer_id::text,6))),
   coalesce(nullif(trim(u.email),''),nullif(trim(p.email),'')),
   coalesce(nullif(trim(p.phone),''),nullif(trim(u.phone),''),nullif(trim(u.raw_user_meta_data->'store_profile'->>'Phone number'),''))
 FROM public.special_requests r JOIN auth.users u ON u.id=r.customer_id
 LEFT JOIN LATERAL (SELECT cp.full_name,cp.email,cp.phone FROM public.customer_profiles cp WHERE cp.auth_user_id=r.customer_id ORDER BY cp.updated_at DESC LIMIT 1) p ON true
 WHERE r.id=ANY(p_request_ids);
END $$;
REVOKE ALL ON FUNCTION public.special_request_customer_contacts(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.special_request_customer_contacts(uuid[]) TO authenticated;
