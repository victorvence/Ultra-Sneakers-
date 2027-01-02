import assert from 'node:assert/strict';
import {customerTiers,customerTier} from './customer-tier.mjs';
assert.deepEqual(Object.keys(customerTiers),['standard','bronze','silver','gold','premium','vip']);
for(const x of Object.keys(customerTiers)){assert.ok(customerTier(x).color);assert.ok(customerTier(x).icon);assert.ok(customerTier(x).label);}
for(const x of [null,undefined,'','__proto__','constructor','platinum',{}])assert.equal(customerTier(x),null);
assert.equal(customerTier('vip').label,'VIP');
console.log('Customer tier badge tests passed');
