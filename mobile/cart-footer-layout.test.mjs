import assert from 'node:assert/strict';
import {cartFooterLayout} from './cart-footer-layout.mjs';
const base={tab:'bag',hasDetail:false,hydrated:true,cartLines:2,width:393,platform:'web',bottomInset:34};
const phone=cartFooterLayout(base);
assert.equal(phone.docked,true);assert.equal(phone.compact,false);
assert.deepEqual(phone.viewportStyle,{maxHeight:'100dvh',minHeight:0});
assert.equal(phone.navSafeStyle.marginBottom,'max(36px, calc(env(safe-area-inset-bottom, 0px) + 2px))');
assert.equal(cartFooterLayout({...base,width:320}).compact,true);
assert.equal(cartFooterLayout({...base,width:320}).wrap,false);
assert.equal(cartFooterLayout({...base,width:319}).wrap,true);
assert.equal(cartFooterLayout({...base,width:1440}).compact,false);
assert.equal(cartFooterLayout({...base,platform:'ios'}).navSafeStyle.marginBottom,2);
assert.equal(cartFooterLayout({...base,platform:'android'}).viewportStyle,null);
assert.equal(cartFooterLayout({...base,bottomInset:0}).navSafeStyle.marginBottom,'max(2px, calc(env(safe-area-inset-bottom, 0px) + 2px))');
for(const change of [{tab:'home'},{tab:'checkout'},{hasDetail:true},{hydrated:false},{cartLines:0}]){
 const other=cartFooterLayout({...base,...change});assert.equal(other.docked,false);
 assert.equal(other.compact,false);assert.equal(other.wrap,false);assert.deepEqual(other.navSafeStyle,{bottom:36});
}
console.log('Cart footer layout: populated/empty, iPhone safe-area, small phone, desktop and unaffected tabs passed.');
