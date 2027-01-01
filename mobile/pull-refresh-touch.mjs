export const PULL_REFRESH_THRESHOLD=76;
const RATIO=1.3;
const touchById=(touches,id)=>Array.from(touches||[]).find(t=>t.identifier===id);
export function pullDirection(dx,dy){
 if(!Number.isFinite(dx)||!Number.isFinite(dy))return 'cancel';
 if(Math.hypot(dx,dy)<6)return 'wait';
 if(dy>0&&dy>Math.abs(dx)*RATIO)return 'pull';
 if(dy<0||Math.abs(dx)>Math.abs(dy)*RATIO||Math.hypot(dx,dy)>20)return 'cancel';
 return 'wait';
}
export function atScrollTop(scrollTop,pageTop=0){return Number.isFinite(scrollTop)&&Number.isFinite(pageTop)&&scrollTop<=2&&pageTop<=2;}
// Bind to the real scroll area. Never prevent horizontal, upward, away-from-top
// or multi-finger scrolling. A refresh only occurs on release of an armed pull.
export function attachPullRefresh(node,{canStart,isAtTop,excludeTarget=()=>false,onProgress,onRefresh}){
 let current=null;const eligible=()=>canStart()&&isAtTop();const clear=()=>{current=null;onProgress(0);};
 const start=e=>{
  if(e.touches?.length!==1||!eligible()||excludeTarget(e.target)){clear();return;}
  const t=e.touches[0];current={id:t.identifier,x:t.clientX,y:t.clientY,phase:'wait'};
 };
 const move=e=>{
  if(!current)return;
  if(e.touches?.length!==1||!eligible()){clear();return;}
  const t=touchById(e.touches,current.id);if(!t){clear();return;}
  const dx=t.clientX-current.x,dy=t.clientY-current.y;
  if(current.phase==='wait'){current.phase=pullDirection(dx,dy);if(current.phase==='cancel'){clear();return;}}
  if(current.phase!=='pull')return;
  // If the browser has already captured the scroll, don't also refresh.
  if(e.cancelable===false){clear();return;}
  e.preventDefault();onProgress(Math.min(160,Math.max(0,dy)));
 };
 const end=e=>{
  if(!current)return;const t=touchById(e.changedTouches,current.id);if(!t){clear();return;}
  const wasPull=current.phase==='pull',dx=t.clientX-current.x,dy=t.clientY-current.y;
  const ready=wasPull&&eligible()&&dy>=PULL_REFRESH_THRESHOLD&&dy>Math.abs(dx)*RATIO;
  if(wasPull&&e.cancelable!==false)e.preventDefault();clear();if(ready)onRefresh();
 };
 const cancel=()=>clear();
 node.addEventListener('touchstart',start,{passive:true});
 node.addEventListener('touchmove',move,{passive:false});
 node.addEventListener('touchend',end,{passive:false});
 node.addEventListener('touchcancel',cancel,{passive:true});
 return()=>{node.removeEventListener('touchstart',start);node.removeEventListener('touchmove',move);node.removeEventListener('touchend',end);node.removeEventListener('touchcancel',cancel);current=null;};
}
