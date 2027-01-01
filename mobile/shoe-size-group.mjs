// Requested US size scale label; does not change the inventory SKU or convert a number.
export const shoeSizeGroups=[['men','Men'],['women','Women'],['kids','Kids']];
export const sizeGroupValid=group=>shoeSizeGroups.some(([key])=>key===group);
export const sizeGroupLabel=group=>shoeSizeGroups.find(([key])=>key===group)?.[1]||'';
export const isShoeProduct=product=>product?.product_type==='footwear';
export function formatRequestedSize(value,group){
 if(value===undefined||value===null||value==='')return '';
 return sizeGroupValid(group)?'US '+String(value).replace(/^US\s+/i,'')+' '+sizeGroupLabel(group):'Size '+value;
}
