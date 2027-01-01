-- All fixture rows are rolled back. No payment or outbound notification.
DO $test$
#variable_conflict use_variable
DECLARE
 c uuid:=gen_random_uuid(); other_c uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid();
 owner_id uuid; role_id text; rid uuid; oid uuid:=gen_random_uuid(); test_id uuid:=gen_random_uuid(); blocked_id uuid:=gen_random_uuid();
 denied boolean; doc jsonb; fixture_email text; n int;
BEGIN
 SELECT user_id INTO owner_id FROM public.admins LIMIT 1;
 IF owner_id IS NULL THEN RAISE EXCEPTION 'Missing owner fixture prerequisite'; END IF;
 BEGIN
  fixture_email:='isolated-receipt-'||c||'@example.invalid';
  INSERT INTO auth.users(id,email,role,aud,email_confirmed_at,raw_user_meta_data) VALUES
   (c,fixture_email,'authenticated','authenticated',now(),'{"store_profile":{"Full name":"Receipt fixture","Phone number":"5550100123"}}'),
   (other_c,'isolated-receipt-'||other_c||'@example.invalid','authenticated','authenticated',now(),'{}'),
   (staff_id,'isolated-receipt-'||staff_id||'@example.invalid','authenticated','authenticated',now(),'{}');
  INSERT INTO public.support_threads(customer_id,blocked) VALUES(other_c,true);
  INSERT INTO public.orders(id,order_number,customer_id,shipping_address,subtotal_cents,source,is_test) VALUES
   (oid,'RECEIPT-FIXTURE-'||oid,c,'{}',1000,'website',false),
   (test_id,'RECEIPT-FIXTURE-'||test_id,c,'{}',1000,'website',true),
   (blocked_id,'RECEIPT-FIXTURE-'||blocked_id,other_c,'{}',1000,'website',false);
  INSERT INTO public.order_items(order_id,product_name,size_label,color,quantity,unit_price_cents) VALUES
   (oid,'Fixture sneaker','9','Blue',2,500),(test_id,'Fixture test','9','Blue',1,1000),(blocked_id,'Fixture blocked','9','Blue',1,1000);
  SET CONSTRAINTS support_order_receipt_after_checkout IMMEDIATE;
  SELECT count(*) INTO n FROM public.support_messages m WHERE m.order_ref_id=oid AND m.customer_id=c AND m.sender_id IS NULL AND m.body LIKE '%Fixture sneaker × 2%';
  IF n<>1 THEN RAISE EXCEPTION 'Missing or incomplete system receipt'; END IF;
  IF EXISTS(SELECT 1 FROM public.support_messages m WHERE m.order_ref_id IN(test_id,blocked_id)) THEN RAISE EXCEPTION 'Unexpected test/blocked receipt'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.support_threads WHERE customer_id=other_c AND blocked) THEN RAISE EXCEPTION 'Blocked thread changed'; END IF;

  PERFORM set_config('request.jwt.claim.sub',c::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true); EXECUTE 'set local role authenticated';
  INSERT INTO public.special_requests(model,description) VALUES('Receipt fixture','Test') RETURNING id INTO rid;
  IF NOT EXISTS(SELECT 1 FROM public.support_messages m WHERE m.order_ref_id=oid) THEN RAISE EXCEPTION 'Customer cannot read own receipt'; END IF;
  denied:=false;BEGIN INSERT INTO public.support_messages(customer_id,sender_id,body,order_ref_id,system_order_number) VALUES(c,NULL,'Forged',oid,'Fake'); EXCEPTION WHEN insufficient_privilege OR check_violation THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Customer can forge system receipts'; END IF;
  denied:=false;BEGIN PERFORM public.special_request_customer_contacts(ARRAY[rid]);EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Customer gained contact RPC permission';END IF;

  PERFORM set_config('request.jwt.claim.sub',other_c::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_c,'role','authenticated')::text,true);
  IF EXISTS(SELECT 1 FROM public.support_messages m WHERE m.order_ref_id=oid) THEN RAISE EXCEPTION 'Receipt leaked to another customer'; END IF;

  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  IF NOT EXISTS(SELECT 1 FROM public.support_messages m WHERE m.order_ref_id=oid) THEN RAISE EXCEPTION 'Owner cannot read receipt';END IF;
  SELECT to_jsonb(r) INTO doc FROM public.special_request_customer_contacts(ARRAY[rid]) r;
  IF doc->>'customer_email' IS DISTINCT FROM fixture_email OR doc->>'customer_name' IS NULL OR doc->>'customer_phone' IS NULL OR doc ? 'shipping_address' THEN RAISE EXCEPTION 'Missing or excessive customer details'; END IF;
  denied:=false;BEGIN INSERT INTO public.support_messages(customer_id,sender_id,body,order_ref_id,system_order_number) VALUES(c,NULL,'Forged',oid,'Fake'); EXCEPTION WHEN insufficient_privilege OR check_violation THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Owner can impersonate system'; END IF;
  role_id:=(public.staff_team_write('create_role',jsonb_build_object('name','Isolated receipt role '||staff_id,'permissions',jsonb_build_object('special_requests','read'))))->>'role_key';
  EXECUTE 'reset role';
  INSERT INTO public.staff_members(user_id,email,display_name,role_key) VALUES(staff_id,'isolated-receipt-'||staff_id||'@example.invalid','Isolated receipt staff',role_id);
  PERFORM set_config('request.jwt.claim.sub',staff_id::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true); EXECUTE 'set local role authenticated';
  IF NOT EXISTS(SELECT 1 FROM public.special_request_customer_contacts(ARRAY[rid])) THEN RAISE EXCEPTION 'Special Requests staff cannot read contacts'; END IF;
  IF EXISTS(SELECT 1 FROM public.support_messages m WHERE m.order_ref_id=oid) THEN RAISE EXCEPTION 'Special Requests staff gained Messages access'; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  PERFORM public.staff_team_write('edit_member',jsonb_build_object('user_id',staff_id,'display_name','Receipt staff','role_key',role_id,'overrides',jsonb_build_object('special_requests','off','messages','read')));
  PERFORM set_config('request.jwt.claim.sub',staff_id::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true);
  denied:=false;BEGIN PERFORM public.special_request_customer_contacts(ARRAY[rid]);EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Messages-only staff gained contact permission'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.support_messages m WHERE m.order_ref_id=oid) THEN RAISE EXCEPTION 'Messages staff cannot read receipt'; END IF;
  EXECUTE 'reset role';
  RAISE SQLSTATE 'PZ025' USING MESSAGE='rollback fixture only';
 EXCEPTION WHEN SQLSTATE 'PZ025' THEN NULL;
 END;
END $test$;
