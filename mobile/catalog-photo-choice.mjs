// A gallery photo and the fulfillment SKU are independent. Only an explicit
// owner mapping or existing variant images may infer a color.
export const safePhotoUrl=value=>typeof value==='string'&&value.length<=2048&&value.startsWith('https://');
const urls=row=>Array.isArray(row?.image_urls)?row.image_urls.filter(safePhotoUrl):[];
const color=row=>row?.color??'';
export function catalogPhotos(product,variants=[]){
 return [...new Set([...urls(product),...variants.flatMap(urls)])];
}
export function photoMatch(product,variants,uri){
 if(!safePhotoUrl(uri)||!product)return {kind:'invalid',colors:[]};
 const own=urls(product).includes(uri);
 const map=product.photo_color_map;
 if(own&&map&&Object.prototype.hasOwnProperty.call(map,uri)){
  const mapped=map[uri];
  return typeof mapped==='string'&&mapped!==''&&variants.some(v=>color(v)===mapped)?{kind:'linked',colors:[mapped]}:{kind:'invalid',colors:[]};
 }
 const colors=[...new Set(variants.filter(v=>urls(v).includes(uri)).map(color))];
 if(colors.length)return {kind:'linked',colors};
 return own?{kind:'reference',colors:[]}:{kind:'invalid',colors:[]};
}
export function photoEligibleVariants(variants,match){
 return match?.kind==='linked'?variants.filter(v=>match.colors.includes(color(v))):match?.kind==='invalid'?[]:variants;
}
export function canBuyPhoto(match,variant,confirmed){
 if(!match)return true;
 if(!variant||match.kind==='invalid')return false;
 return match.kind==='linked'?match.colors.includes(color(variant)):confirmed===true;
}
export function photoCartKey(variantId,kind,uri=''){
 return variantId+':'+kind+(safePhotoUrl(uri)?':photo:'+encodeURIComponent(uri):'');
}
export function skuUnits(lines,variantId,kind,exceptId){
 return lines.reduce((n,l)=>n+(l.variantId===variantId&&l.kind===kind&&l.id!==exceptId?Number(l.quantity)||0:0),0);
}
export function photoCheckoutItems(rows){
 return rows.map(l=>({variant_id:l.variantId,quantity:l.quantity,fulfillment_type:l.kind,...(safePhotoUrl(l.selectedPhotoUrl)?{selected_photo_url:l.selectedPhotoUrl,...(l.photoReferenceConfirmed===true?{photo_reference_confirmed:true}:{})}:{})}))
  .sort((a,b)=>(a.variant_id+':'+a.fulfillment_type+':'+(a.selected_photo_url||'')).localeCompare(b.variant_id+':'+b.fulfillment_type+':'+(b.selected_photo_url||'')));
}
