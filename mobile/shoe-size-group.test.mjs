import assert from 'node:assert/strict';
import {shoeSizeGroups,sizeGroupValid,sizeGroupLabel,isShoeProduct,formatRequestedSize} from './shoe-size-group.mjs';
assert.deepEqual(shoeSizeGroups.map(x=>x[0]),['men','women','kids']);
assert.equal(formatRequestedSize('9','women'),'US 9 Women');assert.equal(formatRequestedSize('US 6.5','kids'),'US 6.5 Kids');assert.equal(formatRequestedSize('9','men'),'US 9 Men');assert.equal(formatRequestedSize('M',null),'Size M');assert.equal(sizeGroupValid('unisex'),false);
assert.equal(isShoeProduct({product_type:'footwear',category:'Boots'}),true);assert.equal(isShoeProduct({product_type:'footwear',category:'High Heels'}),true);assert.equal(isShoeProduct({product_type:'clothing'}),false);console.log('Shoe size label and category tests passed.');
