-- Avoid recursion through storage.objects SELECT policies. The delivered-item prefix enforces ownership, even if an upload is missing.
alter policy "Buyer submits review after delivery" on public.product_reviews
with check (
 status='pending' and admin_reply is null and moderation_reason is null
 and exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id
 where i.id=product_reviews.order_item_id and i.product_id=product_reviews.product_id
 and o.customer_id=(select auth.uid()) and o.status='delivered' and o.delivered_at is not null
 and o.payment_status='paid' and not o.is_test)
 and not exists(select 1 from unnest(media_paths) as m(path)
 where m.path is null or split_part(m.path,'/',1)<>order_item_id::text
 or m.path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp|mp4|webm)$')
);
