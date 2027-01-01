-- Request an unlisted color for an existing catalog product.
-- The customer's image remains in the existing private request bucket.
ALTER TABLE public.special_requests ADD COLUMN source_product_id uuid;
ALTER TABLE public.special_requests ADD COLUMN requested_gender text CHECK(requested_gender IN ('men','women','unisex'));
ALTER TABLE public.support_messages ADD COLUMN is_color_request boolean NOT NULL DEFAULT false;
ALTER TABLE public.support_messages ADD CONSTRAINT support_color_request_shape CHECK(NOT is_color_request OR (special_request_id IS NOT NULL AND product_ref_id IS NOT NULL AND attachment_path IS NOT NULL AND attachment_type='image' AND sender_id=customer_id));
CREATE UNIQUE INDEX support_one_color_request_receipt ON public.support_messages(special_request_id) WHERE is_color_request;
CREATE INDEX support_color_request_media_idx ON public.support_messages(attachment_path) WHERE is_color_request;

CREATE FUNCTION store_internal.guard_color_request_media() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.is_color_request AND NOT EXISTS(
   SELECT 1 FROM public.special_requests r WHERE r.id=NEW.special_request_id AND r.customer_id=NEW.customer_id
   AND r.source_product_id=NEW.product_ref_id AND r.photo_path=NEW.attachment_path
 ) THEN RAISE EXCEPTION 'Invalid color request attachment' USING ERRCODE='42501';END IF;
 RETURN NEW;
END;$$;
REVOKE ALL ON FUNCTION store_internal.guard_color_request_media() FROM public,anon,authenticated;
CREATE TRIGGER support_color_request_media_guard BEFORE INSERT OR UPDATE OF is_color_request,special_request_id,product_ref_id,attachment_path,customer_id ON public.support_messages FOR EACH ROW EXECUTE FUNCTION store_internal.guard_color_request_media();

-- Message-reading staff can view only the private request photo explicitly
-- attached to a color-request message in an authorized conversation.
CREATE POLICY special_color_photo_chat_staff_read ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='special-requests-private' AND (SELECT public.has_admin_access('messages',false)) AND EXISTS(
 SELECT 1 FROM public.support_messages m WHERE m.is_color_request AND m.attachment_path=objects.name
));

CREATE FUNCTION public.submit_product_color_request(p_request_id uuid,p_product_id uuid,p_gender text,p_size_label text,p_photo_path text,p_color text DEFAULT '',p_note text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();p public.products%rowtype;existing public.special_requests%rowtype;is_blocked boolean;size_value text:=btrim(coalesce(p_size_label,''));color_value text:=btrim(coalesce(p_color,''));note_value text:=btrim(coalesce(p_note,''));
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to request a color' USING ERRCODE='42501';END IF;
 IF p_request_id IS NULL OR p_product_id IS NULL OR p_gender NOT IN ('men','women','unisex') OR p_gender IS NULL OR length(size_value) NOT BETWEEN 1 AND 40 OR length(color_value)>100 OR length(note_value)>2000 THEN RAISE EXCEPTION 'Choose a valid size and enter your color details';END IF;
 IF p_photo_path IS NULL OR NOT p_photo_path ~ ('^'||uid::text||'/'||p_request_id::text||'\.(jpg|png|webp|heic|heif)$') THEN RAISE EXCEPTION 'Upload a valid private reference photo' USING ERRCODE='42501';END IF;
 -- Serialize retries and reject a changed payload with the same request id.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 SELECT * INTO existing FROM public.special_requests r WHERE r.id=p_request_id;
 IF FOUND THEN
   IF existing.customer_id=uid AND existing.source_product_id=p_product_id AND existing.requested_gender=p_gender AND existing.size_label=size_value AND existing.photo_path=p_photo_path AND existing.color=color_value AND existing.description=note_value THEN RETURN existing.id; END IF;
   RAISE EXCEPTION 'Request identity has already been used' USING ERRCODE='42501';
 END IF;
 SELECT * INTO p FROM public.products WHERE id=p_product_id AND active AND private_offer_request_id IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'This catalog product is not available';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=p_product_id AND v.gender=p_gender AND v.size_label=size_value) THEN RAISE EXCEPTION 'Select a size from this product';END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='special-requests-private' AND o.name=p_photo_path) THEN RAISE EXCEPTION 'Upload the reference photo first';END IF;
 INSERT INTO public.support_threads(customer_id) VALUES(uid) ON CONFLICT(customer_id) DO NOTHING;
 SELECT blocked INTO is_blocked FROM public.support_threads WHERE customer_id=uid FOR UPDATE;
 IF is_blocked THEN RAISE EXCEPTION 'This conversation cannot receive messages' USING ERRCODE='42501';END IF;
 INSERT INTO public.special_requests(id,customer_id,source_product_id,requested_gender,brand,model,color,size_label,description,photo_path)
 VALUES(p_request_id,uid,p_product_id,p_gender,left(coalesce(p.brand,''),100),left(coalesce(p.name,'Product'),150),color_value,size_value,note_value,p_photo_path);
 INSERT INTO public.support_messages(customer_id,sender_id,body,attachment_path,attachment_type,special_request_id,product_ref_id,is_color_request)
 VALUES(uid,uid,'COLOR REQUEST · '||concat_ws(' ',p.brand,p.name)||E'\nSize: '||size_value||' ('||p_gender||')'||case when color_value<>'' then E'\nRequested color: '||color_value else '' end||case when note_value<>'' then E'\n'||note_value else '' end||E'\nAwaiting availability and price. No payment has been made.',p_photo_path,'image',p_request_id,p_product_id,true);
 RETURN p_request_id;
END;$$;
REVOKE ALL ON FUNCTION public.submit_product_color_request(uuid,uuid,text,text,text,text,text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_product_color_request(uuid,uuid,text,text,text,text,text) TO authenticated;

-- Responding to this request in the existing admin workflow also posts a
-- real status/quote update in its customer's conversation.
CREATE FUNCTION store_internal.notify_product_color_request_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();body_text text;
BEGIN
 IF NEW.source_product_id IS NULL OR uid IS NULL OR NOT public.has_admin_access('special_requests',true) OR NOT EXISTS(SELECT 1 FROM public.support_threads WHERE customer_id=NEW.customer_id AND NOT blocked) THEN RETURN NEW;END IF;
 IF ROW(NEW.status,NEW.admin_note,NEW.quote_price_cents,NEW.delivery_days,NEW.product_id) IS NOT DISTINCT FROM ROW(OLD.status,OLD.admin_note,OLD.quote_price_cents,OLD.delivery_days,OLD.product_id) THEN RETURN NEW;END IF;
 body_text:='COLOR REQUEST UPDATE · '||NEW.brand||' '||NEW.model||E'\n'||CASE NEW.status WHEN 'available' THEN 'Available · $'||to_char(NEW.quote_price_cents/100.0,'FM9999999990.00')||' · Estimated delivery: '||NEW.delivery_days||' days. Open the request to review and accept the offer.' WHEN 'unavailable' THEN 'This requested color is unavailable.' WHEN 'searching' THEN 'We are checking the requested color.' ELSE 'Request received.' END||CASE WHEN btrim(coalesce(NEW.admin_note,''))<>'' THEN E'\n'||NEW.admin_note ELSE '' END;
 INSERT INTO public.support_messages(customer_id,sender_id,body,special_request_id) VALUES(NEW.customer_id,uid,body_text,NEW.id);
 RETURN NEW;
END;$$;
REVOKE ALL ON FUNCTION store_internal.notify_product_color_request_update() FROM public,anon,authenticated;
CREATE TRIGGER product_color_request_update_message AFTER UPDATE ON public.special_requests FOR EACH ROW EXECUTE FUNCTION store_internal.notify_product_color_request_update();
