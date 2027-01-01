import assert from 'node:assert/strict';
import {catalogSections,defaultsForSection,editorKind,inCatalogSection,sizesForKind,validateSize} from './catalog-sections.mjs';
for(const section of catalogSections){
 const p=defaultsForSection(section);
 assert.equal(editorKind(p),section,'new '+section+' saved classification');
 assert.equal(inCatalogSection(p,'all'),true);
 assert.equal(inCatalogSection(p,section),true);
 assert.ok(sizesForKind(section).every(s=>validateSize(section,s)),section+' size presets');
}
const fixtures=[{product_type:'footwear',category:null},{product_type:'clothing',category:'Jeans'},{product_type:'other',category:'Tote Bags'},{product_type:'clothing',category:'Crew Socks'},{product_type:'footwear',category:'High Heels'},{product_type:'footwear',category:'Ankle Boots'},{product_type:'footwear',category:'Slippers'},{product_type:'clothing',category:'Fitted Caps'},{product_type:'other',category:'Leather Belts'}];
assert.deepEqual(fixtures.map(p=>editorKind(p)),['sneakers','pants','bags','socks','heels','boots','slides','caps','belts']);
for(const section of ['pants','bags','caps','slides','heels','boots','socks','belts'])assert.equal(fixtures.filter(p=>inCatalogSection(p,section)).length,1);
assert.equal(fixtures.filter(p=>inCatalogSection(p,'sneakers')).length,1);
assert.equal(fixtures.filter(p=>inCatalogSection(p,'clothing')).length,3);
assert.equal(validateSize('pants','W32/L30'),true);
assert.equal(validateSize('pants','7.5'),false);
assert.equal(validateSize('clothing','9'),false);
assert.equal(validateSize('belts','85 cm'),true);
assert.equal(validateSize('belts','85'),false);
assert.equal(validateSize('bags','25 x 18 cm'),true);
assert.equal(validateSize('caps','7 1/4'),true);
assert.equal(validateSize('socks','US 8-10'),true);
console.log('Catalog categories and variant size checks passed');
