// Keep availability on the catalog listing, and retrieve complete variants only
// for a selected product or a saved cart. Checkout still revalidates on the server.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function rows(db,name,args){
 const {data,error}=await db.rpc(name,args);
 if(error)throw error;
 if(!Array.isArray(data))throw new Error('Invalid catalog response.');
 return data;
}
export function cartVariantKey(cart){
 return [...new Set(cart.map(l=>l.variantId).filter(id=>typeof id==='string'&&UUID.test(id)))].sort().join(',');
}
export const getCatalog=db=>rows(db,'get_public_catalog');
export const getProductVariants=(db,id)=>rows(db,'get_public_catalog_variants',{p_product_id:id});
export async function getCartVariants(db,key){
 const ids=key?key.split(','):[];
 const result=[];
 for(let i=0;i<ids.length;i+=100){
  result.push(...await rows(db,'get_public_cart_variants',{p_variant_ids:ids.slice(i,i+100)}));
 }
 return result;
}
export function matchesAvailability(product,category){
 switch(category){
  case 'men':return product.has_men===true;
  case 'women':return product.has_women===true;
  case 'stock':return product.has_stock===true;
  case 'preorder':return product.has_preorder===true;
  default:return false;
 }
}
