CREATE OR REPLACE FUNCTION public.get_public_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb)
 from (
  select p.id,p.name,p.brand,p.model,p.active,p.price_cents,p.image_urls,
   p.shipping_included,p.shipping_cost_cents,p.product_type,p.category,p.video_urls,p.photo_color_map,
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
$function$
;
