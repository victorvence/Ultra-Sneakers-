import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Platform,StyleSheet,Text,View} from 'react-native';
import {attachPullRefresh,atScrollTop,PULL_REFRESH_THRESHOLD} from './pull-refresh-touch.mjs';
// An isolated overlay avoids re-rendering the product grid during a gesture.
export default function WebPullRefresh({scrollRef,scrollKey,scopeKey,enabled,onRefresh}){
 const [distance,D]=useState(0),[refreshing,R]=useState(false);
 const latest=useRef({enabled,onRefresh,scopeKey});latest.current={enabled,onRefresh,scopeKey};
 const runRef=useRef(null),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>D(0),[scopeKey]);
 useEffect(()=>{
  if(Platform.OS!=='web'||typeof window==='undefined')return;
  const scrollView=scrollRef.current;
  const node=scrollView?.getScrollableNode?.()||scrollView?.getNativeScrollRef?.()||scrollView;
  if(!node?.addEventListener)return;
  const prior=node.style?.overscrollBehaviorY;if(node.style)node.style.overscrollBehaviorY='contain';
  let alive=true;const canStart=()=>latest.current.enabled&&!runRef.current;
  const top=()=>atScrollTop(Number(node.scrollTop||0),Number(window.scrollY||document.scrollingElement?.scrollTop||0));
  const excluded=target=>{
   const element=target?.nodeType===1?target:target?.parentElement;
   if(element?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"],video,[aria-label="Open product photo full screen"]'))return true;
   // Nested horizontal carousels, category strips & thumbnails own their swipe.
   for(let el=element;el&&el!==node;el=el.parentElement){if(el.scrollWidth>el.clientWidth+2&&/auto|scroll/.test(window.getComputedStyle(el).overflowX))return true;}
   return false;
  };
  const detach=attachPullRefresh(node,{canStart,isAtTop:top,excludeTarget:excluded,onProgress:n=>{if(alive)D(n);},onRefresh:async()=>{
   if(!canStart())return;const run={scope:latest.current.scopeKey};runRef.current=run;D(0);R(true);const begin=Date.now();
   try{await latest.current.onRefresh();}catch{/* Existing screen-specific errors remain visible. */}
   finally{const remaining=320-(Date.now()-begin);if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));if(runRef.current===run){runRef.current=null;if(mounted.current)R(false);}}
  }});
  return()=>{alive=false;detach();if(node.style)node.style.overscrollBehaviorY=prior||'';};
 },[scrollRef,scrollKey,scopeKey]);
 if(Platform.OS!=='web')return null;
 const showRefresh=refreshing&&runRef.current?.scope===scopeKey;if(!showRefresh&&(!enabled||distance<=0))return null;
 const armed=distance>=PULL_REFRESH_THRESHOLD;
 return <View pointerEvents="none" accessibilityLiveRegion="polite" style={[s.position,{transform:[{translateY:showRefresh?8:Math.min(distance*.3,24)}]}]}><View style={s.badge}>{showRefresh?<ActivityIndicator color="#ff9db4" size="small"/>:<Text style={s.arrow}>{armed?'↑':'↓'}</Text>}<Text style={s.text}>{showRefresh?'Refreshing…':armed?'Release to refresh':'Pull down to refresh'}</Text></View></View>;
}
const s=StyleSheet.create({position:{position:'absolute',top:2,left:0,right:0,alignItems:'center',zIndex:100},badge:{flexDirection:'row',alignItems:'center',gap:8,backgroundColor:'#253951ee',borderColor:'#e6efff55',borderWidth:1,borderRadius:24,paddingVertical:10,paddingHorizontal:14,elevation:6,...(Platform.OS==='web'?{boxShadow:'0 6px 20px #0006',backdropFilter:'blur(12px)'}:{})},arrow:{fontSize:19,fontWeight:'900',lineHeight:21,color:'#ff9db4'},text:{color:'#f5f7fc',fontSize:12,fontWeight:'800'}});
