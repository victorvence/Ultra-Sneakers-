import {sizeGroupValid} from './shoe-size-group.mjs';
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
export function photoCartKey(variantId,kind,uri='',sizeGroup=''){
 return variantId+':'+kind+(safePhotoUrl(uri)?':photo:'+encodeURIComponent(uri):'')+(sizeGroupValid(sizeGroup)?':size-group:'+sizeGroup:'');
}
export function skuUnits(lines,variantId,kind,exceptId){
 return lines.reduce((n,l)=>n+(l.variantId===variantId&&l.kind===kind&&l.id!==exceptId?Number(l.quantity)||0:0),0);
}
export function photoCheckoutItems(rows){
 return rows.map(l=>({variant_id:l.variantId,quantity:l.quantity,fulfillment_type:l.kind,...(safePhotoUrl(l.selectedPhotoUrl)?{selected_photo_url:l.selectedPhotoUrl,...(l.photoReferenceConfirmed===true?{photo_reference_confirmed:true}:{})}:{}),...(sizeGroupValid(l.requestedSizeGroup)?{requested_size_group:l.requestedSizeGroup}:{})}))
  .sort((a,b)=>(a.variant_id+':'+a.fulfillment_type+':'+(a.selected_photo_url||'')+':'+(a.requested_size_group||'')).localeCompare(b.variant_id+':'+b.fulfillment_type+':'+(b.selected_photo_url||'')+':'+(b.requested_size_group||'')));
}

// Reconcile a visible gallery image with the actual inventory. A new image
// never inherits a different color or a previously confirmed reference.
export function gallerySelection(product,variants,uri,previous={},photoChanged=false){
 const match=uri?photoMatch(product,variants,uri):null;
 const eligible=photoEligibleVariants(variants,match);
 const genders=[...new Set(eligible.map(v=>v.gender).filter(Boolean))];
 const gender=genders.includes(previous.gender)?previous.gender:genders.includes('unisex')?'unisex':genders[0]||'';
 const byGender=eligible.filter(v=>!gender||v.gender===gender);
 const colors=[...new Set(byGender.map(color).filter(Boolean))];
 let selectedColor='';
 if(match?.kind==='linked'){
  selectedColor=colors.length===1?colors[0]:colors.includes(previous.color)&&!photoChanged?previous.color:'';
 }else if(match?.kind==='reference'){
  selectedColor=!photoChanged&&colors.includes(previous.color)?previous.color:'';
 }else if(!match){
  selectedColor=colors.includes(previous.color)?previous.color:colors[0]||'';
 }
 const variant=byGender.find(v=>v.id===previous.variantId&&(!colors.length||v.color===selectedColor));
 return {match,gender,color:selectedColor,variantId:variant?.id||'',referenceConfirmed:match?.kind==='reference'&&!photoChanged&&selectedColor===previous.color&&previous.referenceConfirmed===true};
}
// Stay on the current image when it already represents the chosen color;
// otherwise choose the first verified photo for that color.
export function photoForColor(product,variants,requestedColor,currentUri,gender){
 const available=variants.filter(v=>v.color===requestedColor&&(!gender||v.gender===gender));
 if(!available.length)return '';
 const images=catalogPhotos(product,variants);
 const valid=uri=>images.includes(uri)&&photoMatch(product,variants,uri).kind==='linked'&&photoMatch(product,variants,uri).colors.includes(requestedColor);
 return valid(currentUri)?currentUri:images.find(valid)||'';
}
