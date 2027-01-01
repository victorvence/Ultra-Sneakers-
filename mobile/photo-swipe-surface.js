import React,{useMemo,useRef} from 'react';
import {PanResponder,Platform,Pressable,View} from 'react-native';
import {horizontalGesture,movedFromTap,photoSwipeDirection} from './photo-swipe.mjs';

// Only the large product image uses these handlers. A vertical gesture remains
// available to the enclosing product page scroll; no thumbnail or full-screen
// viewer behavior is replaced.
const CLICK_GUARD_MS=650;
export default function PhotoSwipeSurface({children,disabled=false,multiple=false,index,count,onSwipe,onOpen}){
 const latest=useRef({disabled,multiple,onSwipe,onOpen});
 latest.current={disabled,multiple,onSwipe,onOpen};
 const gesture=useRef(null);
 const blockedUntil=useRef(0);
 const nativeInvalid=useRef(false);
 const hint=multiple?'Photo '+(index+1)+' of '+count+'. Swipe left or right to change photo. Tap to open full screen.':'Tap to open full screen.';
 const blockClick=()=>{blockedUntil.current=Date.now()+CLICK_GUARD_MS;};
 const finish=(id,x,y,cancelled=false)=>{
  const start=gesture.current;if(!start||start.id!==id)return;
  gesture.current=null;
  const dx=x-start.x,dy=y-start.y;
  if(cancelled||start.moved||movedFromTap(dx,dy))blockClick();
  const direction=cancelled?0:photoSwipeDirection(dx,dy);
  if(direction&&latest.current.multiple&&!latest.current.disabled)latest.current.onSwipe(direction);
 };
 const begin=(id,x,y)=>{
  if(latest.current.disabled)return;
  if(gesture.current&&gesture.current.id!==id){gesture.current=null;blockClick();return;}
  blockedUntil.current=0;gesture.current={id,x,y,moved:false};
 };
 const update=(id,x,y)=>{
  const start=gesture.current;
  if(start&&start.id===id&&movedFromTap(x-start.x,y-start.y)){start.moved=true;blockClick();}
 };
 const onPress=()=>{
  if(!latest.current.disabled&&Date.now()>=blockedUntil.current)latest.current.onOpen();
 };
 // Native RN responder captures only once a predominantly horizontal drag is
 // clear. The Pressable underneath continues handling a normal tap, and the
 // parent ScrollView keeps vertical scrolling and refresh gestures.
 const pan=useMemo(()=>PanResponder.create({
  onStartShouldSetPanResponder:()=>false,
  onMoveShouldSetPanResponderCapture:(_e,g)=>!latest.current.disabled&&g.numberActiveTouches===1&&horizontalGesture(g.dx,g.dy),
  onPanResponderGrant:()=>{nativeInvalid.current=false;blockClick();},
  onPanResponderMove:(_e,g)=>{if(g.numberActiveTouches>1)nativeInvalid.current=true;},
  onPanResponderRelease:(_e,g)=>{
   blockClick();
   const d=nativeInvalid.current?0:photoSwipeDirection(g.dx,g.dy);
   if(d&&latest.current.multiple&&!latest.current.disabled)latest.current.onSwipe(d);
  },
  onPanResponderTerminate:()=>{nativeInvalid.current=true;blockClick();},
  onPanResponderTerminationRequest:()=>true,
  onShouldBlockNativeResponder:()=>true,
 }),[]);
 if(Platform.OS!=='web'){
  return <View {...pan.panHandlers}><Pressable accessibilityRole="button" accessibilityLabel="Open product photo full screen" accessibilityHint={hint} disabled={disabled} onPressIn={()=>{blockedUntil.current=0;nativeInvalid.current=false;}} onPress={onPress}>{children}</Pressable></View>;
 }
 // A pointer-driven surface supports modern iPhone Safari/PWA as well as
 // mouse/touch/pen on other browsers. Native browser vertical scrolling and
 // pinch zoom remain allowed by touch-action. A drag-generated click must
 // never open the viewer, even if the photo is already at either boundary.
 const pointers=typeof window!=='undefined'&&'PointerEvent' in window;
 const onPointerDown=e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(e.isPrimary===false){gesture.current=null;blockClick();return;}
  begin(e.pointerId,e.clientX,e.clientY);
  if(disabled)return;
  try{e.currentTarget.setPointerCapture?.(e.pointerId);}catch{/* pointer capture is optional */}
 };
 const onPointerMove=e=>update(e.pointerId,e.clientX,e.clientY);
 const onPointerUp=e=>finish(e.pointerId,e.clientX,e.clientY);
 const onPointerCancel=e=>finish(e.pointerId,e.clientX,e.clientY,true);
 const onLostPointerCapture=e=>{if(gesture.current?.id===e.pointerId)finish(e.pointerId,e.clientX,e.clientY,true);};
 // For older WebKit builds without PointerEvent, use the same classifier with
 // the single changed touch; no duplicated touch/pointer event handlers.
 const onTouchStart=e=>{
  if(e.touches.length!==1){gesture.current=null;blockClick();return;}
  const t=e.touches[0];begin(t.identifier,t.clientX,t.clientY);
 };
 const onTouchMove=e=>{
  if(e.touches.length!==1){gesture.current=null;blockClick();return;}
  const t=e.touches[0];update(t.identifier,t.clientX,t.clientY);
 };
 const onTouchEnd=e=>{for(let i=0;i<e.changedTouches.length;i++){const t=e.changedTouches[i];finish(t.identifier,t.clientX,t.clientY);}};
 const onTouchCancel=e=>{for(let i=0;i<e.changedTouches.length;i++){const t=e.changedTouches[i];finish(t.identifier,t.clientX,t.clientY,true);}gesture.current=null;blockClick();};
 const onKeyDown=e=>{
  if(disabled)return;
  if(e.key==='Enter'||e.key===' '){e.preventDefault();latest.current.onOpen();}
  else if(multiple&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();latest.current.onSwipe(e.key==='ArrowRight'?1:-1);}
 };
 return React.createElement('div',{
  role:'button','aria-label':'Open product photo full screen','aria-description':hint,'aria-disabled':disabled,tabIndex:disabled?-1:0,
  style:{position:'relative',display:'block',width:'100%',cursor:disabled?'default':'pointer',touchAction:'pan-y pinch-zoom',WebkitUserSelect:'none',userSelect:'none',WebkitTapHighlightColor:'transparent'},
  ...(pointers?{onPointerDown,onPointerMove,onPointerUp,onPointerCancel,onLostPointerCapture}: {onTouchStart,onTouchMove,onTouchEnd,onTouchCancel}),
  onDragStart:e=>e.preventDefault(),onClick:e=>{if(Date.now()<blockedUntil.current){e.preventDefault();e.stopPropagation();return;}onPress();},onKeyDown
 },children);
}
