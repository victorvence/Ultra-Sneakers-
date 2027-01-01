import assert from 'node:assert/strict';
import {attachPullRefresh,atScrollTop,pullDirection,PULL_REFRESH_THRESHOLD} from './pull-refresh-touch.mjs';
class TouchNode{
 constructor(){this.handlers=new Map();}
 addEventListener(name,fn,options){this.handlers.set(name,{fn,options});}
 removeEventListener(name){this.handlers.delete(name);}
 emit(name,{touches=[],changedTouches=[],cancelable=true,target='area'}={}){
  let prevented=false;this.handlers.get(name)?.fn({touches,changedTouches,cancelable,target,preventDefault(){prevented=true;}});return prevented;
 }
}
const touch=(x,y,id=1)=>({identifier:id,clientX:x,clientY:y});
const node=new TouchNode();let top=true,enabled=true,refreshes=0,progress=0,locked=false;
const off=attachPullRefresh(node,{canStart:()=>enabled&&!locked,isAtTop:()=>top,excludeTarget:t=>t==='input'||t==='gallery',onProgress:n=>{progress=n;},onRefresh:()=>{refreshes++;}});
assert.equal(node.handlers.get('touchmove').options.passive,false);
const gesture=(dx,dy,{target='area',cancelable=true,endingDy=dy}={})=>{
 node.emit('touchstart',{touches:[touch(100,100)],target});
 const prevented=node.emit('touchmove',{touches:[touch(100+dx,100+dy)],cancelable,target}),distance=progress;
 const endPrevented=node.emit('touchend',{changedTouches:[touch(100+dx,100+endingDy)],target});return {prevented,distance,endPrevented};
};
assert.equal(atScrollTop(0,0),true);assert.equal(atScrollTop(-5,0),true);assert.equal(atScrollTop(3,0),false);assert.equal(atScrollTop(0,22),false);
assert.equal(pullDirection(80,3),'cancel');assert.equal(pullDirection(2,-30),'cancel');assert.equal(pullDirection(1,8),'pull');
assert.deepEqual(gesture(1,PULL_REFRESH_THRESHOLD+10),{prevented:true,distance:PULL_REFRESH_THRESHOLD+10,endPrevented:true});
assert.equal(refreshes,1);assert.equal(progress,0);
gesture(2,100,{endingDy:25});assert.equal(refreshes,1);
assert.equal(gesture(80,10).prevented,false);assert.equal(gesture(2,-100).prevented,false);
assert.equal(gesture(2,30).prevented,true);assert.equal(refreshes,1);
top=false;assert.equal(gesture(1,120).prevented,false);top=true;
enabled=false;assert.equal(gesture(1,120).prevented,false);enabled=true;
locked=true;assert.equal(gesture(1,120).prevented,false);locked=false;
assert.equal(gesture(1,120,{target:'input'}).prevented,false);assert.equal(gesture(1,120,{target:'gallery'}).prevented,false);
assert.equal(gesture(1,120,{cancelable:false}).prevented,false);assert.equal(refreshes,1);
node.emit('touchstart',{touches:[touch(100,100)]});node.emit('touchmove',{touches:[touch(100,200),touch(120,200,2)]});node.emit('touchend',{changedTouches:[touch(100,200)]});assert.equal(refreshes,1);
node.emit('touchstart',{touches:[touch(100,100)]});node.emit('touchmove',{touches:[touch(100,200)]});node.emit('touchcancel');node.emit('touchend',{changedTouches:[touch(100,200)]});assert.equal(refreshes,1);
node.emit('touchstart',{touches:[touch(100,100)]});node.emit('touchmove',{touches:[touch(100,200)]});enabled=false;node.emit('touchend',{changedTouches:[touch(100,200)]});assert.equal(refreshes,1);enabled=true;
off();assert.equal(node.handlers.size,0);
console.log('Touch pull-to-refresh: threshold, top-only, horizontal/upward, canceled/blocked, multi-touch and form/gallery exclusions passed.');
