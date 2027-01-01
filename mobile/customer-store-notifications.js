import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {alertIcon,alertTarget,isStoreAlert} from './customer-alerts.mjs';

const C={bg:'#101e32',card:'rgba(184,213,250,.10)',line:'rgba(211,233,255,.23)',text:'#f5f7fc',muted:'#bac9dd',accent:'#ff9db4',red:'#e01c42'};
// Identical crystal background and translucent surface treatment to the shop.
const CRYSTAL_BACKGROUND='radial-gradient(ellipse at 12% 8%, #29496d 0%, transparent 49%), radial-gradient(ellipse at 95% 48%, #472741 0%, transparent 50%), linear-gradient(145deg,#101e32,#0c1423 56%,#1a162b)';
const crystalWeb=Platform.OS==='web'?{backdropFilter:'blur(16px) saturate(145%)',WebkitBackdropFilter:'blur(16px) saturate(145%)',boxShadow:'0 8px 28px rgba(0,5,19,.20), inset 0 1px 0 rgba(255,255,255,.13)'}:{};
const crystalSurface={backgroundColor:C.card,borderColor:C.line,borderWidth:1,...crystalWeb};
const PAGE=30;
export default function CustomerStoreNotifications({db,userId,onOpenOrder,onOpenRequest,onSignIn,onOpenChange,renderIcon}){
 const [open,setOpen]=useState(false),[count,setCount]=useState(0),[rows,setRows]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[canMore,setCanMore]=useState(false),[selected,setSelected]=useState(null),[busy,setBusy]=useState('');
 useEffect(()=>()=>onOpenChange?.(false),[onOpenChange]);
 const alive=useRef(true),sequence=useRef(0),localOpen=useRef(false),readBusy=useRef(false),limit=useRef(PAGE);
 const openState=next=>{localOpen.current=next;setOpen(next);onOpenChange?.(next);};
 const refresh=useCallback(async(withList=localOpen.current)=>{
  if(!db||!userId){setCount(0);setRows([]);setCanMore(false);setLoading(false);return;}
  const ticket=++sequence.current;
  try{
   const own=()=>db.from('store_notifications').select('id,event_key,title,body,created_at,read_at',{count:'exact'}).eq('recipient_id',userId).not('event_key','ilike','message:%');
   const unread=()=>db.from('store_notifications').select('id',{count:'exact',head:true}).eq('recipient_id',userId).not('event_key','ilike','message:%').is('read_at',null);
   const [counter,feed]=await Promise.all([unread(),withList?own().order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit.current):Promise.resolve(null)]);
   if(!alive.current||ticket!==sequence.current)return;
   if(counter.error||feed?.error)throw counter.error||feed.error;
   setCount(counter.count||0);
   if(feed){setRows((feed.data||[]).filter(isStoreAlert));setCanMore((feed.count||0)>limit.current);setError('');}
  }catch(e){if(alive.current&&ticket===sequence.current&&withList)setError(e.message||'Unable to load your notifications.');}
  finally{if(alive.current&&ticket===sequence.current)setLoading(false);}
 },[db,userId]);
 useEffect(()=>{
  alive.current=true;refresh();
  if(!db||!userId)return ()=>{alive.current=false;sequence.current++;};
  const channel=db.channel('buyer-store-alerts-'+userId).on('postgres_changes',{event:'*',schema:'public',table:'store_notifications',filter:'recipient_id=eq.'+userId},()=>refresh()).subscribe();
  const poll=setInterval(()=>refresh(),30000);
  const visibility=()=>{if(document.visibilityState==='visible')refresh();};
  if(Platform.OS==='web'&&typeof document!=='undefined')document.addEventListener('visibilitychange',visibility);
  const state=Platform.OS!=='web'?AppState.addEventListener('change',next=>{if(next==='active')refresh();}):null;
  return()=>{alive.current=false;sequence.current++;clearInterval(poll);db.removeChannel(channel);state?.remove();if(Platform.OS==='web'&&typeof document!=='undefined')document.removeEventListener('visibilitychange',visibility);};
 },[db,userId,refresh]);
 function close(){if(readBusy.current)return;setSelected(null);openState(false);}
 function show(){setSelected(null);setError('');setLoading(!!userId);openState(true);refresh(true);}
 function loadMore(){limit.current+=PAGE;setLoading(true);refresh(true);}
 async function viewAlert(row){
  if(readBusy.current||!db||!userId||!isStoreAlert(row))return;
  readBusy.current=true;setBusy(row.id);setSelected(row.id);setError('');
  try{
   if(!row.read_at){
    const now=new Date().toISOString();
    const {data,error}=await db.from('store_notifications').update({read_at:now}).eq('recipient_id',userId).eq('id',row.id).not('event_key','ilike','message:%').is('read_at',null).select('id,read_at').maybeSingle();
    if(error)throw error;
    if(!alive.current)return;
    sequence.current++;setRows(old=>old.map(x=>x.id===row.id?{...x,read_at:data?.read_at||now}:x));
   }
   const target=alertTarget(row.event_key);
   if(target?.type==='order'){
    const {data,error}=await db.from('orders').select('id,order_number').eq('customer_id',userId).eq('is_test',false).eq('id',target.id).maybeSingle();
    if(error)throw error;
    if(!alive.current)return;
    if(!data){setError('This order is no longer available in My Orders.');return;}
    if(onOpenOrder?.(data.id,data.order_number)!==false){setSelected(null);openState(false);}
    else setError('Finish the current checkout first, then open this order.');
   }else if(target?.type==='request'){
    if(onOpenRequest?.(target.id)!==false){setSelected(null);openState(false);}
    else setError('Finish the current checkout first, then open this request.');
   }
  }catch(e){if(alive.current)setError(e.message||'Unable to open this notification.');}
  finally{readBusy.current=false;if(alive.current){setBusy('');refresh();}}
 }
 return <>
  <Pressable accessibilityRole="button" accessibilityLabel={count?'Notifications, '+count+' unread':'Notifications, no unread alerts'} onPress={show} style={s.button}>
   {renderIcon('notifications-outline',25)}
   {count>0&&<View style={s.badge}><Text style={s.badgeText}>{count>99?'99+':count}</Text></View>}
  </Pressable>
  <Modal visible={open} animationType="slide" onRequestClose={close}>
   <SafeAreaView style={s.screen} edges={['top','bottom']}>
    <View style={s.top}><View style={s.topLabel}>{renderIcon('notifications-outline',25)}<View><Text style={s.heading}>Notifications</Text><Text style={s.muted}>{count?count+' unread alert'+(count===1?'':'s'):'Order & store updates'}</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="Close notifications" disabled={!!busy} onPress={close} style={[s.button,s.closeButton]}>{renderIcon('close',25)}</Pressable></View>
    {!userId?<View style={[s.empty,s.guestEmpty]}><View style={s.emptyIcon}>{renderIcon('lock-closed-outline',36)}</View><Text style={s.title}>Sign in to see your updates</Text><Text style={s.center}>Your order confirmations, shipping and tracking notices will appear here.</Text><Pressable accessibilityRole="button" onPress={()=>{if(onSignIn?.()!==false)close();}} style={s.primary}><Text style={s.primaryLabel}>Sign in</Text></Pressable></View>:
      <ScrollView contentContainerStyle={s.feed}>
        {error?<View style={s.error}><Text style={s.errorText}>{error}</Text><Pressable accessibilityRole="button" onPress={()=>{setError('');setLoading(true);refresh(true);}}><Text style={s.accent}>Try again</Text></Pressable></View>:null}
        {loading&&!rows.length?<ActivityIndicator color={C.accent}/>:!rows.length&&!error?<View style={s.empty}><View style={s.emptyIcon}>{renderIcon('notifications-outline',36)}</View><Text style={s.title}>You're all caught up</Text><Text style={s.center}>We'll let you know when there are updates to your orders.</Text></View>:null}
        {rows.map(r=><Pressable key={r.id} accessibilityRole="button" accessibilityLabel={(r.read_at?'Read':'Unread')+' notification: '+r.title} disabled={!!busy} onPress={()=>viewAlert(r)} style={[s.notice,!r.read_at&&s.unread,selected===r.id&&s.selected]}>
         <View style={s.noticeIcon}>{renderIcon(alertIcon(r.event_key),24)}</View>
         <View style={{flex:1,minWidth:0,gap:5}}><View style={s.noticeTitle}><Text style={s.title}>{r.title}</Text>{!r.read_at&&<View style={s.dot}/>}</View><Text style={s.body}>{r.body}</Text><Text style={s.date}>{new Date(r.created_at).toLocaleString()}</Text>{alertTarget(r.event_key)&&<Text style={s.accent}>View details ›</Text>}</View>
         {busy===r.id?<ActivityIndicator color={C.accent}/>:alertTarget(r.event_key)?renderIcon('chevron-forward',20):null}
        </Pressable>)}
        {canMore&&<Pressable accessibilityRole="button" disabled={loading} onPress={loadMore} style={s.secondary}><Text style={s.accent}>{loading?'Loading…':'Load older notifications'}</Text></Pressable>}
      </ScrollView>}
   </SafeAreaView>
  </Modal>
 </>;
}
const s=StyleSheet.create({
 button:{width:44,height:44,borderRadius:15,backgroundColor:C.bg,alignItems:'center',justifyContent:'center',position:'relative'},
 badge:{position:'absolute',top:0,right:0,minWidth:19,height:19,borderRadius:10,backgroundColor:C.red,alignItems:'center',justifyContent:'center',paddingHorizontal:3,borderWidth:1,borderColor:'#fff'},badgeText:{color:'#fff',fontSize:10,fontWeight:'800'},
 screen:{flex:1,backgroundColor:C.bg,...(Platform.OS==='web'?{backgroundImage:CRYSTAL_BACKGROUND}:{})},top:{...crystalWeb,flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:'rgba(184,213,250,.13)',borderBottomWidth:1,borderColor:C.line,padding:15,gap:10},closeButton:{...crystalSurface,borderRadius:20,backgroundColor:'rgba(12,27,48,.42)' },topLabel:{flexDirection:'row',alignItems:'center',gap:11,flex:1},heading:{fontSize:23,color:C.text,fontWeight:'900'},muted:{fontSize:12,color:C.muted,marginTop:2},
 feed:{width:'100%',maxWidth:680,alignSelf:'center',padding:15,gap:11,paddingBottom:40},empty:{...crystalSurface,borderRadius:27,paddingVertical:30,paddingHorizontal:22,gap:14,alignItems:'center',justifyContent:'center',marginTop:10},guestEmpty:{width:'92%',maxWidth:680,alignSelf:'center',marginTop:20},emptyIcon:{...crystalSurface,width:72,height:72,borderRadius:24,backgroundColor:'rgba(184,213,250,.12)',alignItems:'center',justifyContent:'center'},center:{color:C.muted,textAlign:'center',lineHeight:21,fontSize:14},title:{fontSize:16,color:C.text,fontWeight:'800',flexShrink:1},primary:{backgroundColor:'#c91f4c',paddingHorizontal:30,paddingVertical:13,borderRadius:12},primaryLabel:{color:'#fff',fontWeight:'800',fontSize:16},
 notice:{...crystalSurface,flexDirection:'row',alignItems:'center',gap:11,padding:14,borderRadius:20},unread:{borderColor:'rgba(255,157,180,.65)',backgroundColor:'rgba(236,91,137,.14)'},selected:{borderColor:C.accent},noticeIcon:{...crystalSurface,width:43,height:43,borderRadius:14,backgroundColor:'rgba(12,27,48,.30)',alignItems:'center',justifyContent:'center'},noticeTitle:{flexDirection:'row',alignItems:'center',gap:6},dot:{width:8,height:8,borderRadius:4,backgroundColor:C.accent},body:{color:C.text,lineHeight:19,fontSize:14},date:{color:C.muted,fontSize:11},accent:{color:C.accent,fontWeight:'700',fontSize:13},secondary:{...crystalSurface,borderRadius:16,alignItems:'center',padding:12},error:{...crystalSurface,borderColor:C.accent,borderRadius:16,padding:12,gap:8},errorText:{color:C.text,fontSize:14}
});
