-- Rollback only. No external requests are performed; fake Vault credentials and
-- transactional pg_net queue rows are removed by the subtransaction rollback.
do $test$
declare owner_id uuid; owner_addr text; c uuid:=gen_random_uuid(); mid uuid:=gen_random_uuid(); qid uuid;
 stamp text; sig text; secret text; claimed jsonb; j jsonb; denied boolean; prefs jsonb;
begin
 select a.user_id,u.email into owner_id,owner_addr from public.admins a join public.admin_profiles p using(user_id)
 join auth.users u on u.id=a.user_id where p.role_key='owner' and u.email_confirmed_at is not null limit 1;
 if owner_id is null or store_internal.admin_email_provider_is_ready('resend') or store_internal.admin_email_provider_is_ready('brevo') then raise exception 'Missing isolated fixture prerequisites';end if;
 begin
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(c,'email-brevo-fixture-'||c||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',c::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);execute 'set local role authenticated';
  denied:=false;begin perform public.set_admin_email_provider('brevo');exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'Customer can switch provider';end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  prefs:=public.set_admin_email_provider('brevo');
  if prefs->>'provider'<>'brevo' or prefs->>'provider_configured'<>'false' or prefs->>'messages_enabled'<>'false' then raise exception 'Brevo selection inaccurate';end if;
  denied:=false;begin perform public.set_admin_email_alert_preferences(true,true);exception when sqlstate '55000' then denied:=true;end;
  if not denied then raise exception 'Unconfigured Brevo enabled';end if;
  execute 'reset role';
  perform vault.create_secret('fixture-brevo-not-a-real-key','ultra_admin_brevo_api_key');
  perform vault.create_secret('sender@example.invalid','ultra_admin_brevo_sender_email');
  perform vault.create_secret('fixture-resend-not-a-real-key','ultra_admin_resend_api_key');
  perform vault.create_secret('Fixture <sender@example.invalid>','ultra_admin_email_from');
  execute 'set local role authenticated';
  prefs:=public.set_admin_email_alert_preferences(true,true);
  if prefs->>'provider_configured'<>'true' or prefs->>'messages_enabled'<>'true' then raise exception 'Configured selected Brevo could not opt in';end if;
  execute 'reset role';perform set_config('request.jwt.claim.sub','',true);perform set_config('request.jwt.claims','{}',true);
  insert into public.support_threads(customer_id) values(c);
  insert into public.support_messages(id,customer_id,sender_id,body) values(mid,c,c,'Isolated Brevo alert fixture');
  select q.id into qid from store_internal.admin_email_queue q join public.store_notifications n on n.id=q.notification_id
  where n.event_key='message:'||mid and q.provider='brevo' and q.recipient_id=owner_id;
  if qid is null then raise exception 'Brevo event did not queue';end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='ultra_admin_email_worker_token';
  stamp:=floor(extract(epoch from clock_timestamp()))::bigint::text;
  sig:=stamp||'.'||encode(extensions.hmac(stamp,secret,'sha256'),'hex');
  claimed:=public.admin_email_worker_claim(sig);
  select x into j from jsonb_array_elements(claimed->'jobs') x where x->>'id'=qid::text;
  if j is null or claimed->>'provider'<>'brevo' or claimed->>'api_key'<>'fixture-brevo-not-a-real-key' or j->>'recipient' is distinct from owner_addr then raise exception 'Incorrect provider routing';end if;
  perform public.admin_email_worker_finish(sig,qid,(j->>'lease')::uuid,'retry');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);execute 'set local role authenticated';
  prefs:=public.set_admin_email_provider('resend');
  if prefs->>'provider'<>'resend' or prefs->>'messages_enabled'<>'false' or prefs->>'orders_enabled'<>'false' then raise exception 'Switch failed to reset preferences';end if;
  execute 'reset role';
  if not exists(select 1 from store_internal.admin_email_queue where id=qid and failed_at is not null and provider='brevo') then raise exception 'Old job was not cancelled';end if;
  if exists(select 1 from store_internal.admin_email_queue where target_id=c and provider='resend') then raise exception 'Old job rerouted';end if;
  raise sqlstate 'PZ025' using message='rollback fixtures only';
 exception when sqlstate 'PZ025' then null;
 end;
end $test$;
