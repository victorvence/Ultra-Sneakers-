import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {customerTiers,customerTier} from './customer-tier.mjs';
assert.deepEqual(Object.keys(customerTiers),['standard','bronze','silver','gold','premium','vip']);
for(const x of Object.keys(customerTiers)){assert.ok(customerTier(x).color);assert.ok(customerTier(x).icon);assert.ok(customerTier(x).label);}
for(const x of [null,undefined,'','__proto__','constructor','platinum',{}])assert.equal(customerTier(x),null);
assert.equal(customerTier('vip').label,'VIP');
assert.deepEqual(Object.values(customerTiers).map(x=>x.icon),['person-outline','medal-outline','ribbon-outline','gold-medal-outline','diamond-outline','crown-outline']);
const app=readFileSync(new URL('./App.js',import.meta.url),'utf8');
const iconMap=app.slice(app.indexOf('const WEB_ICONS={'),app.indexOf('function Icon('));
for(const name of [...Object.values(customerTiers).map(x=>x.icon),'bag-outline']){const base=name.replace(/-outline$/,'');assert.ok(iconMap.includes(base+":'")||iconMap.includes("'"+base+"':'"),'Missing web icon '+name);}
assert.ok(app.includes('style={s.bagShopLink}><Icon name="bag-outline"'));
console.log('Customer tier and cart Shop icon tests passed');
