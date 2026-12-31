import React,{useCallback,useEffect,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';

/** Customer-only inbox. Requires the staged customer_message_notifications SQL migration. */
export default function CustomerMessageNotifications({db,userId,onOpenMessage}){
 const [items,setItems]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const refresh=useCallback(async()=>{
  if(!userId){setItems([]);return;}
  setLoading(true);
  const {data,error:err}=await db.from('customer_message_notifications')
   .select('id,title,preview,created_at,read_at,message_id')
   .eq('customer_id',userId).is('read_at',null).order('created_at',{ascending:false}).limit(50);
  setLoading(false);
  if(err){setError(err.message);return;}
  setError('');setItems(data||[]);
 },[db,userId]);
 useEffect(()=>{
  refresh();
  if(!userId)return;
  const channel=db.channel('customer-notifications-'+userId)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'customer_message_notifications',filter:'customer_id=eq.'+userId},refresh)
   .subscribe();
  return ()=>{db.removeChannel(channel);};
 },[db,userId,refresh]);
 const open=async(item)=>{
  const {error:err}=await db.from('customer_message_notifications').update({read_at:new Date().toISOString()}).eq('id',item.id).eq('customer_id',userId);
  if(err){setError(err.message);return;}
  setItems(prev=>prev.filter(x=>x.id!==item.id));
  onOpenMessage?.(item.message_id);
 };
 return <View style={{padding:16,gap:12}}>
  <Text style={{fontSize:20,fontWeight:'700',color:'#fff'}}>Messages {items.length?'('+items.length+')':''}</Text>
  {loading&&<ActivityIndicator/>}
  {!!error&&<Text accessibilityRole="alert" style={{color:'#ff9fa9'}}>{error}</Text>}
  <ScrollView style={{maxHeight:420}}>
   {items.map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Open message: '+item.preview} onPress={()=>open(item)} style={{padding:14,borderBottomWidth:1,borderBottomColor:'#383838',gap:5}}>
    <Text style={{color:'#fff',fontWeight:'700'}}>{item.title}</Text>
    <Text style={{color:'#ddd'}} numberOfLines={3}>{item.preview}</Text>
    <Text style={{color:'#aaa',fontSize:12}}>{new Date(item.created_at).toLocaleString()}</Text>
    <Ionicons name="arrow-forward" size={18} color="#fff"/>
   </Pressable>)}
   {!loading&&!items.length&&!error&&<Text style={{color:'#bbb'}}>No unread messages</Text>}
  </ScrollView>
 </View>;
}
