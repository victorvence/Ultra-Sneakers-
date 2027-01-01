-- Mark only the authenticated administrator's notifications for messages in
-- the specific conversation, through the last message actually loaded.
CREATE OR REPLACE FUNCTION public.mark_support_conversation_read(p_customer_id uuid,p_through timestamptz)
RETURNS uuid[]
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE affected uuid[];
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_admin_access('messages',false) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF p_customer_id IS NULL OR p_through IS NULL THEN RETURN ARRAY[]::uuid[]; END IF;
 WITH updated AS (
  UPDATE public.store_notifications n
  SET read_at=now()
  FROM public.support_messages m
  WHERE n.recipient_id=auth.uid() AND n.read_at IS NULL
   AND n.event_key='message:'||m.id::text
   AND m.customer_id=p_customer_id
   AND m.created_at<=least(p_through,now())
  RETURNING n.id
 )
 SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO affected FROM updated;
 RETURN affected;
END $$;
REVOKE ALL ON FUNCTION public.mark_support_conversation_read(uuid,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_support_conversation_read(uuid,timestamptz) TO authenticated;
