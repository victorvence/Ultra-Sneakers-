-- Ultra Special Request: apply only after review. Independent from existing checkout.
begin;
create table public.special_requests (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 brand text not null default '' check (char_length(brand)<=100),
 model text not null default '' check (char_length(model)<=150),
 color text not null default '' check (char_length(color)<=100),
 size_label text not null default '' check (char_length(size_label)<=40),
 description text not null default '' check (char_length(description)<=2000),
 photo_path text check (photo_path is null or split_part(photo_path,'/',1)=customer_id::text),
 status text not null default 'received' check(status in ('received','searching','available','unavailable')),
 quote_price_cents integer check(quote_price_cents>0),
 delivery_days integer check(delivery_days between 1 and 365),
 admin_note text not null default '' check(char_length(admin_note)<=2000),
 product_id uuid, -- validate offer linkage without blocking existing product deletion workflow
 created_at timestamptz not null default now(),
 quote_version uuid not null default gen_random_uuid(),
 check (photo_path is not null or char_length(btrim(description))>0 or char_length(btrim(model))>0),
 check (status<>'available' or (quote_price_cents is not null and delivery_days is not null and product_id is not null))
);
create index special_requests_customer_time on public.special_requests(customer_id,created_at desc);
create table public.special_request_acceptances (
 request_id uuid primary key references public.special_requests(id) on delete cascade,
 customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 quote_version uuid not null,
 accepted_at timestamptz not null default now()
);
alter table public.special_requests enable row level security;
alter table public.special_request_acceptances enable row level security;
revoke all on public.special_requests,public.special_request_acceptances from anon,authenticated;
grant select on public.special_requests,public.special_request_acceptances to authenticated;
grant insert(brand,model,color,size_label,description,photo_path) on public.special_requests to authenticated;
grant update(status,quote_price_cents,delivery_days,admin_note,product_id,quote_version) on public.special_requests to authenticated;
grant insert(request_id,quote_version) on public.special_request_acceptances to authenticated;
create policy special_requests_read on public.special_requests for select to authenticated using(customer_id=(select auth.uid()) or (select public.support_is_admin()));
create policy special_requests_create on public.special_requests for insert to authenticated with check(customer_id=(select auth.uid()) and status='received' and quote_price_cents is null and delivery_days is null and product_id is null and admin_note='');
create policy special_requests_admin_update on public.special_requests for update to authenticated using((select public.support_is_admin()) and not exists(select 1 from public.special_request_acceptances a where a.request_id=special_requests.id)) with check((select public.support_is_admin()));
create policy special_acceptances_read on public.special_request_acceptances for select to authenticated using(customer_id=(select auth.uid()) or (select public.support_is_admin()));
create policy special_acceptances_create on public.special_request_acceptances for insert to authenticated with check(customer_id=(select auth.uid()) and exists(select 1 from public.special_requests r where r.id=request_id and r.customer_id=(select auth.uid()) and r.status='available' and r.quote_version=special_request_acceptances.quote_version));
-- Serialize quote acceptance and price revisions; prevents accepting a stale offer.
create schema if not exists store_internal;
create or replace function store_internal.special_request_acceptance_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare target public.special_requests%rowtype;
begin
 if (select auth.uid()) is distinct from new.customer_id then raise exception 'Not your request'; end if;
 select * into target from public.special_requests where id=new.request_id for update;
 if not found or target.customer_id<>new.customer_id or target.status<>'available' or target.quote_version<>new.quote_version then raise exception 'The offer has changed. Refresh and review it before accepting.'; end if;
 return new;
end $$;
revoke all on function store_internal.special_request_acceptance_guard() from public,anon,authenticated;
create trigger special_request_acceptance_guard before insert on public.special_request_acceptances for each row execute function store_internal.special_request_acceptance_guard();
create or replace function store_internal.special_request_quote_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.special_request_acceptances a where a.request_id=old.id) then raise exception 'This offer was accepted and cannot be edited'; end if;
 if new.product_id is not null and not exists(select 1 from public.products p where p.id=new.product_id and p.active and p.price_cents=new.quote_price_cents) then raise exception 'Choose an active product matching the quoted price'; end if;
 new.quote_version:=gen_random_uuid();
 return new;
end $$;
create trigger special_request_quote_guard before update on public.special_requests for each row execute function store_internal.special_request_quote_guard();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('special-requests-private','special-requests-private',false,10485760,array['image/jpeg','image/png','image/webp','image/heic','image/heif']) on conflict(id) do nothing;
create policy special_request_photo_read on storage.objects for select to authenticated using(bucket_id='special-requests-private' and (split_part(name,'/',1)=(select auth.uid())::text or (select public.support_is_admin())));
create policy special_request_photo_upload on storage.objects for insert to authenticated with check(bucket_id='special-requests-private' and split_part(name,'/',1)=(select auth.uid())::text);
create policy special_request_photo_cleanup on storage.objects for delete to authenticated using(bucket_id='special-requests-private' and split_part(name,'/',1)=(select auth.uid())::text and not exists(select 1 from public.special_requests r where r.photo_path=name));
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='special_requests') then
  alter publication supabase_realtime add table public.special_requests;
 end if;
end $$;
commit;
