import React,{useCallback,useEffect,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';

export default function CustomerNotificationBell({db,userId,onOpen}){
 const [count,setCount]=useState(0);
 const refresh=useCallback(async()=>{
  if(!userId){setCount(0);return;}
  const {count:total,error}=await db.from('customer_message_notifications')
   .select('id',{count:'exact',head:true}).eq('customer_id',userId).is('read_at',null);
  if(!error)setCount(total||0);
 },[db,userId]);
 useEffect(()=>{
  refresh();
  if(!userId)return;
  const channel=db.channel('customer-bell-'+userId)
   .on('postgres_changes',{event:'*',schema:'public',table:'customer_message_notifications',filter:'customer_id=eq.'+userId},refresh)
   .subscribe();
  const interval=setInterval(refresh,30000);
  return()=>{clearInterval(interval);db.removeChannel(channel);};
 },[db,userId,refresh]);
 if(!userId)return null;
 return <Pressable accessibilityRole="button" accessibilityLabel={count?'Messages, '+count+' unread':'Messages, no unread notifications'} onPress={onOpen} style={{width:43,height:43,alignItems:'center',justifyContent:'center',position:'relative'}}>
  <Ionicons name={count?'notifications':'notifications-outline'} size={25} color="#fff"/>
  {count>0&&<View style={{position:'absolute',top:0,right:0,minWidth:19,height:19,borderRadius:10,backgroundColor:'#e01c42',alignItems:'center',justifyContent:'center',paddingHorizontal:3,borderWidth:1,borderColor:'#fff'}}>
   <Text style={{color:'#fff',fontSize:10,fontWeight:'800'}}>{count>99?'99+':count}</Text>
  </View>}
 </Pressable>;
}
