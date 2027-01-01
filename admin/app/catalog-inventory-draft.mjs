import {validateSize,sizeError} from './catalog-sections.mjs';
import {normalizeColor} from './photo-color-suggestions.mjs';
// Build exactly the combinations the operator selected. New products never
// receive invented stock: quantity, size, color, category, and mode are validated.
export function inventoryRows(productId,kind,variant,sizes,colors,variants=[]){
 if(!['men','women','unisex'].includes(variant.gender))throw Error('Select Men, Women or Unisex.');
 if(!['stock','preorder','both'].includes(variant.mode))throw Error('Choose product availability.');
 const sizeList=[...new Set(sizes.map(s=>String(s).trim()).filter(Boolean))];
 const colorList=[...new Map(colors.map(normalizeColor).filter(Boolean).map(c=>[c.toLowerCase(),c])).values()];
 if(!sizeList.length||!colorList.length)throw Error('Select sizes and colors.');
 if(sizeList.some(s=>!validateSize(kind,s)&&!(variant.id&&variants.find(v=>v.id===variant.id)?.size_label===s)))throw Error(sizeError(kind));
 const stock=variant.mode==='preorder'?0:Number(variant.stock),days=Number(variant.preorder_delivery_days);
 if(!Number.isInteger(stock)||stock<0||!Number.isInteger(days)||days<1||(variant.mode!=='preorder'&&String(variant.stock).trim()===''))throw Error('Invalid stock or delivery days.');
 if(!variant.id&&variant.mode!=='preorder'&&stock===0)throw Error('Enter actual stock quantity or choose Pre-order.');
 return colorList.flatMap(color=>sizeList.map(size_label=>({product_id:productId,gender:variant.gender,color,size_label,stock,allow_preorder:variant.mode!=='stock',preorder_delivery_days:days})));
}
export function missingInventoryRows(rows,variants,excludeId=null){
 return rows.filter(p=>!variants.some(v=>(!excludeId||v.id!==excludeId)&&v.gender===p.gender&&v.size_label===p.size_label&&String(v.color).trim().toLowerCase()===p.color.trim().toLowerCase()));
}
