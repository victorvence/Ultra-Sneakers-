DO $test$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
 m1 uuid:=gen_random_uuid(); m2 uuid:=gen_random_uuid(); m3 uuid:=gen_random_uuid();
 n1 uuid:=gen_random_uuid(); n2 uuid:=gen_random_uuid(); n3 uuid:=gen_random_uuid(); n4 uuid:=gen_random_uuid(); n5 uuid:=gen_random_uuid();
 result uuid[]; denied boolean; owner_id uuid; role_id text;
BEGIN
 BEGIN
  INSERT INTO auth.users(id,email,role,aud,email_confirmed_at)
  SELECT id,'notification-auto-read-'||id||'@example.invalid','authenticated','authenticated',now()
  FROM unnest(ARRAY[a,b,c,d]) AS fixture(id);
  SELECT user_id INTO owner_id FROM public.admins LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);EXECUTE 'set local role authenticated';
  role_id:=(public.staff_team_write('create_role',jsonb_build_object('name','Fixture notification role '||a,'permissions',jsonb_build_object('messages','read'))))->>'role_key';
  EXECUTE 'reset role';
  INSERT INTO public.staff_members(user_id,email,display_name,role_key) VALUES
  (a,'notification-auto-read-'||a||'@example.invalid','Fixture A',role_id),
  (b,'notification-auto-read-'||b||'@example.invalid','Fixture B',role_id);
  INSERT INTO public.support_threads(customer_id) VALUES(c),(d);
  INSERT INTO public.support_messages(id,customer_id,sender_id,body,created_at)
  VALUES(m1,c,a,'Fixture conversation one',now()-interval '1 hour'),(m2,c,a,'Fixture later message',now()-interval '1 minute'),(m3,d,a,'Fixture unrelated',now()-interval '1 hour');
  INSERT INTO public.store_notifications(id,recipient_id,event_key,title,body)
  VALUES(n1,a,'message:'||m1,'Fixture','Fixture'),(n2,a,'message:'||m2,'Fixture','Fixture'),
   (n3,a,'message:'||m3,'Fixture','Fixture'),(n4,a,'paid:'||gen_random_uuid(),'Fixture','Fixture'),(n5,b,'message:'||m1,'Fixture','Fixture');
  PERFORM set_config('request.jwt.claim.sub',a::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);EXECUTE 'set local role authenticated';
  result:=public.mark_support_conversation_read(c,now()-interval '30 minutes');
  IF cardinality(result)<>1 OR NOT n1=ANY(result) THEN RAISE EXCEPTION 'Wrong notifications marked: %',result; END IF;
  IF (SELECT count(*) FROM public.store_notifications WHERE id IN(n2,n3,n4) AND read_at IS NULL)<>3 THEN RAISE EXCEPTION 'Unrelated or later alerts lost'; END IF;
  IF cardinality(public.mark_support_conversation_read(c,now()-interval '30 minutes'))<>0 THEN RAISE EXCEPTION 'Repeated mark not idempotent'; END IF;
  -- Notification clicked directly: the existing narrow RLS permits only a's
  -- read_at update and cannot touch another recipient's alert.
  UPDATE public.store_notifications SET read_at=now() WHERE id=n2 AND recipient_id=a AND read_at IS NULL;
  IF EXISTS(SELECT 1 FROM public.store_notifications WHERE id=n2 AND read_at IS NULL) OR (SELECT count(*) FROM public.store_notifications WHERE id IN(n3,n4) AND read_at IS NULL)<>2 THEN RAISE EXCEPTION 'Direct read was not isolated'; END IF;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
  IF NOT EXISTS(SELECT 1 FROM public.store_notifications WHERE id=n5 AND read_at IS NULL) THEN RAISE EXCEPTION 'Another admin alert was changed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',c::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
  denied:=false;BEGIN PERFORM public.mark_support_conversation_read(c,now());EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Customer can mark admin conversation alerts';END IF;
  EXECUTE 'reset role';
  RAISE SQLSTATE 'PZ025' USING MESSAGE='rollback fixture only';
 EXCEPTION WHEN SQLSTATE 'PZ025' THEN NULL;
 END;
END $test$;
