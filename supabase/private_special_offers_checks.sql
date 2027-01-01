-- Run inside the migration transaction. All fixture rows roll back; no order is paid.
do $test$
#variable_conflict use_variable
declare c uuid:=gen_random_uuid(); other_c uuid:=gen_random_uuid(); admin_id uuid; public_variant uuid; public_product uuid; public_price integer; public_kind text; rid uuid; version_before uuid; version_after uuid; product_id uuid; variant_id uuid; path text; n integer; rejected boolean; quote jsonb; items jsonb; order_id uuid; checkout_open boolean; pay_method text;
 addr jsonb:=jsonb_build_object('line1','123 Isolated Test Street','line2',null,'city','Cedar Rapids','state','IA','postal_code','52405','country','United States','address','123 Isolated Test Street, Cedar Rapids, IA, 52405, United States');
begin
 select user_id into admin_id from public.admins limit 1;
 select v.id,p.id,p.price_cents,case when v.stock>0 then 'stock' else 'preorder' end into public_variant,public_product,public_price,public_kind from public.products p join public.product_variants v on v.product_id=p.id where p.active and (v.stock>0 or v.allow_preorder) limit 1;
 select live_enabled into checkout_open from ultra_checkout.control where id=1;
 select code into pay_method from public.payment_methods where enabled and integration_type='manual' and code='card' limit 1;
 if admin_id is null or public_variant is null then raise exception 'Missing test prerequisites';end if;
 begin
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(c,'isolated-offer-'||c||'@example.invalid','authenticated','authenticated',now()),(other_c,'isolated-offer-'||other_c||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',c::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);execute 'set local role authenticated';
  insert into public.special_requests(model,description) values('Isolated request','Test fixture') returning id,quote_version into rid,version_before;
  insert into public.support_threads(customer_id) values(c);
  insert into public.support_messages(customer_id,body,special_request_id) values(c,'Test request context',rid);
  select count(*) into n from public.support_messages where special_request_id=rid and customer_id=c;
  if n<>1 then raise exception 'Request context did not persist';end if;
  quote:=public.preview_customer_checkout(jsonb_build_array(jsonb_build_object('variant_id',public_variant,'quantity',1,'fulfillment_type',public_kind)),null);
  if (quote->>'subtotal_cents')::integer<>public_price then raise exception 'Public checkout regression';end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  path:=rid::text||'/'||gen_random_uuid()||'.jpg';insert into storage.objects(bucket_id,name) values('special-offer-media',path);
  product_id:=public.create_private_special_offer(rid,version_before,jsonb_build_object('name','Isolated private offer','brand','Fixture','model','Special','color','Blue','size_label','9','gender','unisex','product_type','footwear','price_cents',12345,'delivery_days',15,'fulfillment','preorder','note','Test'),array[path],array[]::text[]);
  select v.id into variant_id from public.product_variants v where v.product_id=product_id;
  select quote_version into version_after from public.special_requests where id=rid;
  if version_after=version_before or variant_id is null or not exists(select 1 from public.products p where p.id=product_id and not p.active) then raise exception 'Private offer creation failed';end if;
  insert into public.support_messages(customer_id,body,product_ref_id) values(c,'Test public product link',public_product);
  perform set_config('request.jwt.claim.sub',other_c::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',other_c,'role','authenticated')::text,true);
  if exists(select 1 from public.products p where p.id=product_id) or exists(select 1 from public.product_variants v where v.id=variant_id) or exists(select 1 from storage.objects o where o.bucket_id='special-offer-media' and o.name=path) then raise exception 'Private offer leaked to another customer';end if;
  insert into public.support_threads(customer_id) values(other_c);
  rejected:=false;begin insert into public.support_messages(customer_id,body,special_request_id) values(other_c,'Wrong request',rid);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Wrong request context accepted';end if;
  items:=jsonb_build_array(jsonb_build_object('variant_id',variant_id,'quantity',1,'fulfillment_type','preorder'));
  rejected:=false;begin perform public.preview_customer_checkout(items,null);exception when others then if sqlerrm like '%unavailable%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Other customer could quote private product';end if;
  perform set_config('request.jwt.claim.sub',c::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
  if not exists(select 1 from public.products p where p.id=product_id) or not exists(select 1 from storage.objects o where o.bucket_id='special-offer-media' and o.name=path) then raise exception 'Owner could not review private offer';end if;
  rejected:=false;begin perform public.preview_customer_checkout(items,null);exception when others then if sqlerrm like '%unavailable%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Unaccepted offer could be purchased';end if;
  insert into public.special_request_acceptances(request_id,quote_version) values(rid,version_after);
  quote:=public.preview_customer_checkout_with_tax(items,null,addr);
  if (quote->>'subtotal_cents')::integer<>12345 then raise exception 'Private quote wrong price';end if;
  if checkout_open and pay_method is not null then
   perform public.submit_customer_checkout(items,'Isolated Test','5550100123',addr,pay_method,'website',gen_random_uuid(),quote->>'quote_key',null);
   select o.id into order_id from public.orders o join public.order_items i on o.id=i.order_id where o.customer_id=c and i.product_id=product_id and i.unit_price_cents=12345 and o.payment_status='unpaid' limit 1;
   if order_id is null then raise exception 'Private checkout did not create matching unpaid order';end if;
  end if;
  execute 'reset role';
  raise sqlstate 'PZ025' using message='rollback fixture only';
 exception when sqlstate 'PZ025' then null;
 end;
end $test$;
