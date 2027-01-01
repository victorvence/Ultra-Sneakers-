// The cart action and the bottom navigation must never occupy the same
// vertical space. On a populated cart, both are regular flex-flow siblings.
// Safe-area margin is applied only once: the native SafeAreaView already
// includes the bottom inset, while the web view only includes the top.
export function cartFooterLayout({tab,hasDetail,hydrated,cartLines,width,platform,bottomInset=0}){
 const docked=tab==='bag'&&!hasDetail&&hydrated&&cartLines>0;
 const inset=Number.isFinite(bottomInset)?Math.max(0,bottomInset):0;
 return {
  docked,
  compact:docked&&Number.isFinite(width)&&width<370,
  // Retain a one-row capsule on 320px phones; wrap only on ultra-narrow layouts.
  wrap:docked&&Number.isFinite(width)&&width<320,
  viewportStyle:docked&&platform==='web'?{maxHeight:'100dvh',minHeight:0}:null,
  navSafeStyle:docked?(platform==='web'?{
   // CSS env handles Safari/PWA insets even before SafeAreaProvider updates.
   marginBottom:`max(${inset+2}px, calc(env(safe-area-inset-bottom, 0px) + 2px))`
  }:{marginBottom:2}):{bottom:2+inset}
 };
}
