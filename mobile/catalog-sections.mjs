export const clothingSizes=['XXS','XS','S','M','L','XL','2XL','3XL','4XL','5XL','6XL','7XL'];
export const shoeSizes=Array.from({length:29},(_,i)=>String(2+i*.5));
export const pantsCategories=['Pants','Jeans','Leggings','Joggers','Cargo Pants','Trousers','Sweatpants','Chinos','Shorts'];
export const bagCategories=['Bags','Handbags','Shoulder Bags','Crossbody Bags','Tote Bags','Backpacks','Clutches','Travel Bags','Duffel Bags','Belt Bags','Wallets'];
export const capCategories=['Caps','Baseball Caps','Snapbacks','Fitted Caps','Trucker Caps','Dad Hats','Bucket Hats','Beanies','Visors'];
export const sockCategories=['Socks','Ankle Socks','Crew Socks','No-show Socks','Knee-high Socks','Compression Socks','Sport Socks'];
export const slideCategories=['Slides','Slippers','Sandals','Flip-flops'];
export const heelCategories=['Heels','High Heels','Pumps','Stilettos','Wedges','Platform Heels'];
export const beltCategories=['Belts','Leather Belts','Designer Belts','Dress Belts','Casual Belts'];
export const bootCategories=['Boots','Ankle Boots','Chelsea Boots','Combat Boots','Hiking Boots','Knee-high Boots','Work Boots','Cowboy Boots'];
export const clothingCategories=['Tops','T-shirts','Shirts','Hoodies','Sweatshirts','Jackets','Coats',...pantsCategories,...capCategories,...sockCategories,'Dresses','Skirts','Activewear','Tracksuits','Other'];
export const bagSizes=['One Size','Mini','Small','Medium','Large','XL'];
export const capSizes=['One Size','Adjustable','S','M','L','XL','6 3/4','6 7/8','7','7 1/8','7 1/4','7 3/8','7 1/2','7 5/8','7 3/4','7 7/8','8'];
export const sockSizes=['One Size','XS','S','M','L','XL','2XL','US 4-6','US 6-8','US 8-10','US 10-12','US 12-14'];
export const beltSizes=['XS','S','M','L','XL',...Array.from({length:13},(_,i)=>(26+i*2)+' in'),...Array.from({length:14},(_,i)=>(65+i*5)+' cm')];
export const waistSizes=Array.from({length:23},(_,i)=>'W'+(24+i));
export const sectionNames={all:'Products',sneakers:'Sneakers',clothing:'Clothing',pants:'Pants',bags:'Bags',caps:'Caps',slides:'Slides & Slippers',heels:'Heels',boots:'Boots',socks:'Socks',belts:'Belts',other:'Accessories'};
export const catalogSections=Object.keys(sectionNames).filter(k=>!['all','other'].includes(k));
const key=value=>String(value||'').trim().toLowerCase();
const includes=(values,value)=>values.some(entry=>key(entry)===key(value));
const types={pants:'clothing',caps:'clothing',socks:'clothing',bags:'other',slides:'footwear',heels:'footwear',boots:'footwear',belts:'other'};
const categories={pants:pantsCategories,caps:capCategories,socks:sockCategories,bags:bagCategories,slides:slideCategories,heels:heelCategories,boots:bootCategories,belts:beltCategories};
export function editorKind(p,section='all'){
 for(const [kind,type] of Object.entries(types))if(type===p?.product_type&&includes(categories[kind],p.category))return kind;
 if(p?.product_type==='footwear')return 'sneakers';
 if(p?.product_type==='clothing')return 'clothing';
 if(p?.product_type==='other')return 'other';
 return section==='all'?'sneakers':section;
}
export function inCatalogSection(p,section){
 if(section==='all')return true;
 if(section==='clothing')return p.product_type==='clothing';
 return editorKind(p)===section;
}
export function defaultsForSection(section){
 if(types[section])return {product_type:types[section],category:categories[section][0]};
 if(section==='clothing')return {product_type:'clothing',category:''};
 return {product_type:'footwear',category:''};
}
export function categoriesForKind(kind){
 return categories[kind]||(kind==='clothing'?clothingCategories:[]);
}
export function sizesForKind(kind){
 if(kind==='pants')return [...clothingSizes,...waistSizes];
 if(kind==='clothing')return clothingSizes;
 if(kind==='bags'||kind==='other')return bagSizes;
 if(kind==='caps')return capSizes;
 if(kind==='socks')return sockSizes;
 if(kind==='belts')return beltSizes;
 return shoeSizes;
}
export function validateSize(kind,value){
 if(kind==='clothing')return /^[A-Z]+$|^[2-9]XL$/.test(value);
 if(kind==='pants')return /^[A-Z]+$|^[2-9]XL$|^W[0-9]{2}(?:\/L[0-9]{2})?$/.test(value);
 if(kind==='belts')return /^(?:[A-Z]{1,4}|[0-9]{2,3} (?:in|cm))$/i.test(value);
 if(['bags','other','caps','socks'].includes(kind))return /^[A-Za-z0-9][A-Za-z0-9 .xX\/-]{0,31}$/.test(value);
 return shoeSizes.includes(value);
}
export function sizeError(kind){
 if(kind==='pants')return 'Choose a clothing letter size or waist size, e.g. M, W32 or W32/L30.';
 if(kind==='bags'||kind==='other')return 'Choose a bag size such as One Size, Mini, Small or Large.';
 if(kind==='caps')return 'Choose a cap size, e.g. Adjustable, One Size or 7 1/4.';
 if(kind==='belts')return 'Choose a belt size such as M, 34 in or 85 cm.';
 if(kind==='socks')return 'Choose a sock size, e.g. M, One Size or US 8-10.';
 if(kind==='clothing')return 'Choose a clothing letter size, such as XS, S, M, L, XL or 2XL.';
 return 'Choose a US shoe size.';
}

/** Buyer-facing groups; admin editor categories and size rules remain unchanged. */
export const storefrontSections=['sneakers','clothing','accessories','bags','slides','heels','boots'];
export const storefrontSectionNames={...sectionNames,accessories:'Accessories'};
const walletCategories=['Wallets','Wallet','Card Holders','Card Holder','Cardholders','Cardholder','Coin Purses','Coin Purse','Money Clips','Money Clip'];
export function storefrontSection(p){
 const kind=editorKind(p);
 if(['caps','socks','belts','other'].includes(kind)||includes(walletCategories,p?.category))return 'accessories';
 if(kind==='pants'||kind==='clothing')return 'clothing';
 return kind;
}
export function inStorefrontSection(p,section){
 return section==='all'||storefrontSection(p)===section;
}
