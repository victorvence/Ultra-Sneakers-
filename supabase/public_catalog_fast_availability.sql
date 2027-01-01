
-- Public storefront: aggregate availability without downloading thousands of sizes.
-- SECURITY INVOKER preserves the existing catalog/variant RLS policies.
create or replace function public.get_public_catalog()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb)
 from (
  select p.id,p.name,p.brand,p.model,p.active,p.price_cents,p.image_urls,
   p.shipping_included,p.shipping_cost_cents,p.product_type,p.category,p.video_urls,
   coalesce(a.has_stock,false) has_stock,coalesce(a.has_preorder,false) has_preorder,
   coalesce(a.has_men,false) has_men,coalesce(a.has_women,false) has_women
  from public.products p
  left join lateral (
    select bool_or(v.stock>0) has_stock,bool_or(v.allow_preorder) has_preorder,
     bool_or(lower(coalesce(v.gender,'')) in ('men','unisex')) has_men,
     bool_or(lower(coalesce(v.gender,'')) in ('women','unisex')) has_women
    from public.product_variants v where v.product_id=p.id
  ) a on true
  where p.active=true and p.private_offer_request_id is null
 ) q
$$;
create or replace function public.get_public_catalog_variants(p_product_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb)
 from (
  select v.id,v.product_id,v.gender,v.color,v.size_label,v.stock,v.allow_preorder,
   v.preorder_delivery_days,v.image_urls
  from public.product_variants v join public.products p on p.id=v.product_id
  where p.active=true and p.private_offer_request_id is null and p.id=p_product_id
 ) q
$$;
create or replace function public.get_public_cart_variants(p_variant_ids uuid[])
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb)
 from (
  select v.id,v.product_id,v.gender,v.color,v.size_label,v.stock,v.allow_preorder,
   v.preorder_delivery_days,v.image_urls
  from public.product_variants v join public.products p on p.id=v.product_id
  where p.active=true and p.private_offer_request_id is null
   and cardinality(p_variant_ids)<=100 and v.id=any(p_variant_ids)
 ) q
$$;
revoke all on function public.get_public_catalog(),public.get_public_catalog_variants(uuid),public.get_public_cart_variants(uuid[]) from public;
grant execute on function public.get_public_catalog(),public.get_public_catalog_variants(uuid),public.get_public_cart_variants(uuid[]) to anon,authenticated;
