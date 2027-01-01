-- Fully rolled-back fixtures. No real email, payment, notification or provider
-- request is sent: pg_net queues are written transactionally, and service RPCs
-- are exercised directly without invoking the external Edge worker.
do $test$
declare owner_id uuid; owner_addr text; c uuid:=gen_random_uuid(); message_id uuid:=gen_random_uuid();
 qid uuid; paid_id uuid:=gen_random_uuid(); unpaid_id uuid:=gen_random_uuid(); test_id uuid:=gen_random_uuid(); pay_method text; stamp text; sig text; secret text; claimed jsonb; j jsonb; denied boolean; prefs jsonb;
begin
 select a.user_id,u.email into owner_id,owner_addr from public.admins a
 join public.admin_profiles p using(user_id) join auth.users u on u.id=a.user_id
 where p.role_key='owner' and u.email_confirmed_at is not null limit 1;
 if owner_id is null then raise exception 'Missing verified owner prerequisite';end if;
 if store_internal.admin_email_provider_ready() then raise exception 'Fixture must run before configuring real provider';end if;
 begin
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(c,'email-alert-check-'||c||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);execute 'set local role authenticated';
  prefs:=public.admin_email_alert_status();
  if prefs->>'provider_configured'<>'false' or prefs->>'verified_email' is distinct from owner_addr then raise exception 'Incorrect inactive status';end if;
  denied:=false;begin perform public.set_admin_email_alert_preferences(true,true);exception when sqlstate '55000' then denied:=true;end;
  if not denied then raise exception 'Unconfigured channel could enable';end if;
  perform set_config('request.jwt.claim.sub',c::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
  denied:=false;begin perform public.admin_email_alert_status();exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Customer could inspect email preferences';end if;
  denied:=false;begin perform public.set_admin_email_alert_preferences(true,true);exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Customer could enable email alerts';end if;
  execute 'reset role';
  -- Only fictitious credentials in the rollback subtransaction.
  perform vault.create_secret('fixture-not-a-real-provider-key','ultra_admin_resend_api_key');
  perform vault.create_secret('Fixture <fixture@example.invalid>','ultra_admin_email_from');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);execute 'set local role authenticated';
  prefs:=public.set_admin_email_alert_preferences(true,true);
  if prefs->>'orders_enabled'<>'true' or prefs->>'messages_enabled'<>'true' then raise exception 'Owner could not opt in';end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub','',true);perform set_config('request.jwt.claims','{}',true);
  insert into public.support_threads(customer_id) values(c);
  insert into public.support_messages(id,customer_id,sender_id,body) values(message_id,c,c,'Isolated email alert fixture');
  select q.id into qid from store_internal.admin_email_queue q join public.store_notifications n on n.id=q.notification_id
  where n.event_key='message:'||message_id and q.recipient_id=owner_id and q.target_id=c;
  if qid is null then raise exception 'Customer message did not queue for verified opted-in owner';end if;
  if (select count(*) from store_internal.admin_email_queue q where q.target_id=c)<>1 then raise exception 'Unexpected recipients or duplicate jobs';end if;
  select code into pay_method from public.payment_methods where enabled limit 1;
  if pay_method is null then raise exception 'No enabled payment method for isolated fixture';end if;
  insert into public.orders(id,order_number,customer_id,shipping_address,subtotal_cents,source,is_test,payment_status,payment_method)
  values(paid_id,'EMAIL-FIXTURE-'||paid_id,c,'{}',1000,'website',false,'paid',pay_method),
        (unpaid_id,'EMAIL-FIXTURE-'||unpaid_id,c,'{}',1000,'website',false,'unpaid',pay_method),
        (test_id,'EMAIL-FIXTURE-'||test_id,c,'{}',1000,'website',true,'paid',pay_method);
  if (select count(*) from store_internal.admin_email_queue where target_id=paid_id and kind='paid' and recipient_id=owner_id)<>1 then raise exception 'Paid order did not queue';end if;
  if exists(select 1 from store_internal.admin_email_queue where target_id in(unpaid_id,test_id)) then raise exception 'Unpaid or test order queued';end if;
  -- HMAC stays entirely in the database; invalid signatures cannot claim jobs.
  denied:=false;begin perform public.admin_email_worker_claim('invalid');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Unauthenticated worker could claim';end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='ultra_admin_email_worker_token';
  stamp:=floor(extract(epoch from clock_timestamp()))::bigint::text;
  sig:=stamp||'.'||encode(extensions.hmac(stamp,secret,'sha256'),'hex');
  claimed:=public.admin_email_worker_claim(sig);
  select x into j from jsonb_array_elements(claimed->'jobs') x where x->>'id'=qid::text;
  if j is null or j->>'recipient' is distinct from owner_addr or j->>'kind'<>'message' then raise exception 'Incorrect worker job';end if;
  if exists(select 1 from net.http_request_queue where url like '%/functions/v1/admin-email' and
   (headers ? 'Authorization' or headers::text like '%fixture-not-a-real-provider-key%')) then raise exception 'Secret exposed through pg_net';end if;
  perform public.admin_email_worker_finish(sig,qid,(j->>'lease')::uuid,'accepted');
  if not exists(select 1 from store_internal.admin_email_queue where id=qid and accepted_at is not null) then raise exception 'Acceptance not recorded';end if;
  raise sqlstate 'PZ025' using message='rollback fixtures only';
 exception when sqlstate 'PZ025' then null;
 end;
end $test$;
