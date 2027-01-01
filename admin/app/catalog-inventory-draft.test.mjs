import {strict as a} from 'node:assert';
import {defaultsForSection,editorKind,sizesForKind,validateSize} from './catalog-sections.mjs';
import {inventoryRows,missingInventoryRows} from './catalog-inventory-draft.mjs';
const cap=defaultsForSection('caps'),kind=editorKind(cap);
a.equal(kind,'caps');for(const s of ['Adjustable','One Size','7 1/4']){a.ok(sizesForKind(kind).includes(s));a.ok(validateSize(kind,s));}
const v={gender:'unisex',mode:'stock',stock:'5',preorder_delivery_days:'15'};
const rows=inventoryRows(null,kind,v,['Adjustable','7 1/4'],['Brown / Gold','Black']);
a.equal(rows.length,4);a.ok(rows.every(row=>row.stock===5&&row.allow_preorder===false&&row.product_id===null));
a.equal(inventoryRows('product-id',kind,{...v,mode:'preorder',stock:123},['One Size'],['Brown / Gold'])[0].stock,0);
a.throws(()=>inventoryRows(null,kind,{...v,stock:0},['One Size'],['Brown / Gold']),/actual stock/);
a.throws(()=>inventoryRows(null,kind,{...v,gender:''},['One Size'],['Brown / Gold']),/Select Men/);
a.equal(missingInventoryRows(rows,[{...rows[0],id:'old',color:'brown / gold'}]).length,3);
a.equal(missingInventoryRows([rows[0]],[{...rows[0],id:'changing'}],'changing').length,1);
console.log('Cap draft and inventory selection passed.');
