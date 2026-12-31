-- Additive migration. Existing products and paid order totals are never modified.
alter table public.products add column if not exists product_type text not null default 'footwear' check (product_type in ('footwear','clothing','other'));
alter table public.products add column if not exists category text;
alter table public.products add column if not exists video_urls text[] not null default '{}';
alter table public.product_variants add column if not exists image_urls text[] not null default '{}';

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-videos','product-videos',true,52428800,array['video/mp4','video/webm'])
on conflict (id) do nothing;
create policy "Catalog video admins read" on storage.objects for select to authenticated
using (bucket_id='product-videos' and exists(select 1 from public.admins a where a.user_id=(select auth.uid())));
create policy "Catalog video admins upload" on storage.objects for insert to authenticated
with check (bucket_id='product-videos' and (storage.foldername(name))[1]=(select auth.uid())::text
and exists(select 1 from public.admins a where a.user_id=(select auth.uid())));
create policy "Catalog video admins remove" on storage.objects for delete to authenticated
using (bucket_id='product-videos' and exists(select 1 from public.admins a where a.user_id=(select auth.uid())));

create table public.product_reviews (
 id uuid primary key default gen_random_uuid(),
 order_item_id uuid not null unique references public.order_items(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete cascade,
 stars smallint not null check (stars between 1 and 5),
 body text not null check (char_length(btrim(body)) between 1 and 2000),
 media_paths text[] not null default '{}' check (cardinality(media_paths)<=5),
 status text not null default 'pending' check (status in ('pending','published','hidden','removed')),
 admin_reply text check (char_length(admin_reply)<=2000),
 moderation_reason text check (char_length(moderation_reason)<=500),
 created_at timestamptz not null default now(),
 check (status not in ('hidden','removed') or char_length(btrim(coalesce(moderation_reason,'')))>0)
);
create index product_reviews_product_status_idx on public.product_reviews(product_id,status,created_at desc);
alter table public.product_reviews enable row level security;
revoke all on public.product_reviews from public,anon,authenticated;
grant select (id,product_id,stars,body,media_paths,status,admin_reply,moderation_reason,created_at) on public.product_reviews to anon,authenticated;
grant insert (order_item_id,product_id,stars,body,media_paths) on public.product_reviews to authenticated;
grant update (status,admin_reply,moderation_reason) on public.product_reviews to authenticated;
grant all on public.product_reviews to service_role;

create policy "Published reviews for active products" on public.product_reviews for select to anon,authenticated
using (status='published' and exists(select 1 from public.products p where p.id=product_reviews.product_id and p.active));
create policy "Buyer reads own reviews" on public.product_reviews for select to authenticated
using (exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id
where i.id=product_reviews.order_item_id and o.customer_id=(select auth.uid()) and not o.is_test));
create policy "Buyer submits review after delivery" on public.product_reviews for insert to authenticated
with check (
 status='pending' and admin_reply is null and moderation_reason is null
 and exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id
 where i.id=product_reviews.order_item_id and i.product_id=product_reviews.product_id
 and o.customer_id=(select auth.uid()) and o.status='delivered' and o.delivered_at is not null
 and o.payment_status='paid' and not o.is_test)
 and not exists(select 1 from unnest(media_paths) as m(path)
 where m.path is null or split_part(m.path,'/',1)<>order_item_id::text
 or m.path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp|mp4|webm)$'
 or not exists(select 1 from storage.objects so where so.bucket_id='review-media' and so.name=m.path))
);
create policy "Admin reads all reviews" on public.product_reviews for select to authenticated
using (exists(select 1 from public.admins a where a.user_id=(select auth.uid())));
create policy "Admin moderates reviews" on public.product_reviews for update to authenticated
using (exists(select 1 from public.admins a where a.user_id=(select auth.uid())))
with check (exists(select 1 from public.admins a where a.user_id=(select auth.uid())));

-- Review media is private. Publication only reveals files attached to a visible review.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('review-media','review-media',false,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
on conflict (id) do nothing;
create policy "Verified customer uploads review media" on storage.objects for insert to authenticated
with check (bucket_id='review-media' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp|mp4|webm)$'
and exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id
where i.id::text=(storage.foldername(name))[1] and o.customer_id=(select auth.uid())
and o.status='delivered' and o.delivered_at is not null and o.payment_status='paid' and not o.is_test));
create policy "Buyer reads review upload" on storage.objects for select to authenticated
using (bucket_id='review-media' and exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id
where i.id::text=(storage.foldername(name))[1] and o.customer_id=(select auth.uid()) and not o.is_test));
create policy "Admin reads review media" on storage.objects for select to authenticated
using (bucket_id='review-media' and exists(select 1 from public.admins a where a.user_id=(select auth.uid())));
create policy "Published review media" on storage.objects for select to anon,authenticated
using (bucket_id='review-media' and exists(select 1 from public.product_reviews r where r.status='published' and name=any(r.media_paths)));
-- Use short-lived signed URLs; never expose the bucket as public.
