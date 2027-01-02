import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Linking,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import * as Crypto from 'expo-crypto';

const color={bg:'#14243b',text:'#f5f7fc',muted:'#bac9dd',line:'rgba(211,233,255,.23)',card:'rgba(184,213,250,.10)',accent:'#ff9db4',gold:'#ffd097',primary:'#c91f4c'};
const st=StyleSheet.create({
 panel:{backgroundColor:color.card,borderColor:color.line,borderWidth:1,borderRadius:16,padding:14,gap:10},
 heading:{fontSize:18,fontWeight:'800',color:color.text},body:{fontSize:14,lineHeight:20,color:color.text},muted:{fontSize:13,lineHeight:18,color:color.muted},
 stars:{color:color.gold,fontSize:24,fontWeight:'700'},row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8},
 btn:{alignItems:'center',justifyContent:'center',minHeight:44,backgroundColor:color.primary,borderRadius:12,padding:10},btnText:{color:'white',fontSize:14,fontWeight:'700'},
 input:{color:color.text,backgroundColor:color.bg,borderColor:color.line,borderWidth:1,borderRadius:10,minHeight:90,padding:12,textAlignVertical:'top'},
 thumb:{width:96,height:96,borderRadius:10,backgroundColor:color.bg},viewer:{flex:1,backgroundColor:'#080b11'},close:{alignSelf:'flex-end',padding:18},
});
function Button({label,onPress,disabled=false}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[st.btn,disabled&&{opacity:.45}]}><Text style={st.btnText}>{label}</Text></Pressable>}

export function ProductVideo({uri}){
 if(Platform.OS!=='web')return <Button label="Play video" onPress={()=>Linking.openURL(uri)}/>;
 return React.createElement('video',{src:uri,controls:true,playsInline:true,preload:'metadata',controlsList:'nodownload',style:{width:'100%',maxHeight:480,background:'#0b1220',borderRadius:12,objectFit:'contain'},'aria-label':'Product or review video'});
}
function FullPhoto({uri,close}){return <Modal visible={!!uri} onRequestClose={close} animationType="fade" presentationStyle="fullScreen"><View style={st.viewer}><Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close full screen photo" style={st.close}><Text style={st.btnText}>✕ Close</Text></Pressable><Image resizeMode="contain" source={{uri:uri||undefined}} style={{flex:1,width:'100%'}}/></View></Modal>}
function ReviewMedia({db,paths}){
 const [media,setMedia]=useState([]),[opened,setOpened]=useState(null);
 useEffect(()=>{let alive=true;setMedia([]);const files=Array.isArray(paths)?paths:[];Promise.all(files.map(async path=>{const {data}=await db.storage.from('review-media').createSignedUrl(path,300);return {path,url:data?.signedUrl};})).then(rows=>{if(alive)setMedia(rows.filter(x=>x.url));}).catch(()=>{});return()=>{alive=false};},[db,paths]);
 return <><View style={st.row}>{media.map(x=>/\.(mp4|webm)$/i.test(x.path)?<View key={x.path} style={{width:'100%'}}><ProductVideo uri={x.url}/></View>:<Pressable key={x.path} accessibilityRole="button" accessibilityLabel="Open review photo full screen" onPress={()=>setOpened(x.url)}><Image source={{uri:x.url}} style={st.thumb}/></Pressable>)}</View>{opened&&<FullPhoto uri={opened} close={()=>setOpened(null)}/>}</>;
}
export function ProductReviews({db,productId}){
 const [rows,setRows]=useState([]),[counts,setCounts]=useState([]),[msg,setMsg]=useState(''),[busy,setBusy]=useState(true);
 useEffect(()=>{let alive=true;setBusy(true);setRows([]);setCounts([]);setMsg('');
 const base=()=>db.from('product_reviews');
 Promise.all([base().select('id,stars,body,media_paths,admin_reply,created_at,display_name').eq('product_id',productId).eq('status','published').order('created_at',{ascending:false}).limit(50),...[1,2,3,4,5].map(stars=>base().select('id',{count:'exact',head:true}).eq('product_id',productId).eq('status','published').eq('stars',stars))]).then(results=>{if(!alive)return;if(results.some(r=>r.error))throw Error('Unable to load reviews.');setRows(results[0].data||[]);setCounts(results.slice(1).map(x=>x.count||0));}).catch(()=>{if(alive)setMsg('Reviews are unavailable right now.');}).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;};},[db,productId]);
 const count=counts.reduce((a,b)=>a+b,0),average=count?counts.reduce((a,b,i)=>a+b*(i+1),0)/count:0;
 return <View style={st.panel}><Text style={st.heading}>Customer reviews</Text>{busy?<ActivityIndicator color={color.accent}/>:msg?<Text style={st.muted}>{msg}</Text>:!count?<Text style={st.muted}>No published reviews yet.</Text>:<>
 <Text style={st.stars}>★ {average.toFixed(1)} / 5 <Text style={st.muted}>({count} verified reviews)</Text></Text>
 {[5,4,3,2,1].map(n=><View style={st.row} key={n}><Text style={st.muted}>{n} ★</Text><View style={{flex:1,height:7,backgroundColor:color.bg,borderRadius:4,overflow:'hidden'}}><View style={{width:(100*counts[n-1]/count)+'%',height:7,backgroundColor:color.gold}}/></View><Text style={st.muted}>{counts[n-1]}</Text></View>)}
 {rows.map(r=><View style={st.panel} key={r.id}><Text style={st.stars}>{'★'.repeat(r.stars)}{'☆'.repeat(5-r.stars)}</Text><Text style={{color:color.text,fontWeight:'700'}}>{r.display_name||'Anonymous customer'}</Text><Text style={st.muted}>Verified purchase · {new Date(r.created_at).toLocaleDateString()}</Text><Text style={st.body}>{r.body}</Text>{!!r.media_paths?.length&&<ReviewMedia db={db} paths={r.media_paths}/>} {!!r.admin_reply&&<Text style={st.body}>Ultra Sneakers: {r.admin_reply}</Text>}</View>)}
 {count>rows.length&&<Text style={st.muted}>Showing the latest {rows.length} reviews.</Text>}</>}</View>;
}
const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'};
function videoDuration(file){return new Promise((resolve,reject)=>{const video=document.createElement('video');const url=globalThis.URL.createObjectURL(file);let done=false;const end=(value,err)=>{if(done)return;done=true;clearTimeout(timer);video.removeAttribute('src');globalThis.URL.revokeObjectURL(url);err?reject(err):resolve(value);};const timer=setTimeout(()=>end(null,Error('Unable to verify video duration.')),10000);video.preload='metadata';video.onloadedmetadata=()=>end(video.duration);video.onerror=()=>end(null,Error('Unable to read video.'));video.src=url;});}
function maskName(name){return String(name||'').trim().split(/\s+/u).filter(Boolean).map(part=>{const chars=Array.from(part);return '*'.repeat(Math.min(3,chars.length))+chars.slice(3).join('');}).join(' ')||'Anonymous customer';}
function ReviewForm({db,item,fullName}){
 const [stars,S]=useState(0),[body,T]=useState(''),[files,F]=useState([]),[busy,B]=useState(false),[message,M]=useState(''),[sent,D]=useState(false),[visibility,V]=useState('masked');const locked=useRef(false),uploaded=useRef(null);
 async function select(raw){if(locked.current)return;locked.current=true;B(true);M('');try{const list=Array.from(raw||[]);if(list.length>5)throw Error('Choose at most five photos or videos.');
  for(const f of list){if(!extensions[f.type])throw Error('Choose JPG, PNG, WebP, MP4 or WebM files.');const video=f.type.startsWith('video/');if(f.size>(video?50:10)*1024*1024)throw Error('Photos: 10 MB max. Videos: 50 MB max.');if(video){const duration=await videoDuration(f);if(!Number.isFinite(duration)||duration>60)throw Error('Videos must be 60 seconds or less.');}}F(list);uploaded.current=null;
 }catch(e){M(e.message);}finally{locked.current=false;B(false);}}
 async function submit(){if(locked.current||sent||!stars||!body.trim())return;locked.current=true;B(true);M('');try{
  // Reuse paths if a temporary network error interrupted the same submission.
  if(!uploaded.current)uploaded.current={files,paths:[]};const attempt=uploaded.current;
  for(let i=attempt.paths.length;i<files.length;i++){const file=files[i],path=item.id+'/'+Crypto.randomUUID()+'.'+extensions[file.type];const {error}=await db.storage.from('review-media').upload(path,file,{contentType:file.type,upsert:false});if(error)throw error;attempt.paths.push(path);}
  const {error}=await db.from('product_reviews').insert({order_item_id:item.id,product_id:item.product_id,stars,body:body.trim(),media_paths:attempt.paths,name_visibility:visibility});if(error&&error.code!=='23505')throw error;
  D(true);M(error?'A review has already been submitted for this purchased item.':'Review received. It will appear after moderation.');
 }catch(e){M(e.message||'Could not submit review.');}finally{locked.current=false;B(false);}}
 if(Platform.OS!=='web')return <Text style={st.muted}>Use the online store to submit this review.</Text>;
 return <View style={st.panel}><Text style={st.heading}>{item.product_name}</Text>{sent?<Text style={st.body}>{message}</Text>:<>
 <View style={st.row}>{[1,2,3,4,5].map(n=><Pressable accessibilityRole="button" accessibilityLabel={n+' stars'} accessibilityState={{selected:stars===n}} key={n} disabled={busy} onPress={()=>S(n)} style={{padding:4}}><Text style={st.stars}>{n<=stars?'★':'☆'}</Text></Pressable>)}</View>
 <TextInput accessibilityLabel="Your review" value={body} onChangeText={T} maxLength={2000} multiline editable={!busy} style={st.input} placeholder="Describe your experience" placeholderTextColor={color.muted}/>
 <Text style={st.muted}>Optional photos or videos · up to 5 files</Text>
 {React.createElement('input',{type:'file',accept:Object.keys(extensions).join(','),multiple:true,disabled:busy,'aria-label':'Choose review photos and videos',onChange:e=>{select(e.target.files);e.target.value='';},style:{color:color.text,boxSizing:'border-box',maxWidth:'100%'}})}
 {files.map((file,i)=><Text key={i} style={st.muted}>{file.name}</Text>)}{files.length>0&&<Button label="Clear attachments" disabled={busy} onPress={()=>{F([]);uploaded.current=null;}}/>}
 <Text style={st.heading}>How should your name appear?</Text>
 {[['masked','Partially hidden',maskName(fullName)],['anonymous','Fully anonymous','Anonymous customer'],['public','Public full name',fullName||'Your profile name']].map(([value,label,preview])=><Pressable key={value} accessibilityRole="radio" accessibilityState={{checked:visibility===value}} disabled={busy} onPress={()=>V(value)} style={[st.row,{padding:10,borderWidth:1,borderColor:visibility===value?color.accent:color.line,borderRadius:10}]}><Text style={{color:visibility===value?color.accent:color.muted,fontSize:19}}>{visibility===value?'◉':'○'}</Text><View style={{flex:1}}><Text style={st.body}>{label}</Text><Text style={st.muted}>{preview}</Text></View></Pressable>)}
 <Text style={st.muted}>{visibility==='public'?'Your full profile name will be shown publicly with this review after approval.':visibility==='masked'?'The first three letters of each name are hidden; the rest may still identify you.':'Your name will not be shown.'} Your rating, text and media may be public after approval. Do not include private information in your review or images.</Text>
 <Button label={busy?'Please wait…':'Submit verified review'} disabled={busy||!stars||!body.trim()} onPress={submit}/>{!!message&&<Text style={st.muted} accessibilityLiveRegion="polite">{message}</Text>}</>}</View>;
}
export function DeliveredReviews({db,order,fullName}){
 const [items,I]=useState([]),[open,O]=useState(false),[busy,B]=useState(false),[message,M]=useState('');
 if(order.status!=='delivered'||order.payment_status!=='paid'||!order.delivered_at)return null;
 async function load(){if(busy)return;O(true);B(true);M('');try{const {data,error}=await db.from('order_items').select('id,product_id,product_name').eq('order_id',order.id);if(error)throw error;I((data||[]).filter(x=>x.product_id));}catch(e){M(e.message||'Unable to load purchased items.');}finally{B(false);}}
 return <View style={{gap:8}}>{!open?<Button label="Review purchased items" onPress={load}/>:busy?<ActivityIndicator color={color.accent}/>:message?<><Text style={st.muted}>{message}</Text><Button label="Retry" onPress={load}/></>:items.length?items.map(item=><ReviewForm key={item.id} item={item} db={db} fullName={fullName}/>):<Text style={st.muted}>No reviewable items.</Text>}</View>;
}

export function ReceiptConfirmation({db,order,onReceived}){
 const [confirm,C]=useState(false),[busy,B]=useState(false),[message,M]=useState(''),[received,R]=useState(false);
 const lock=useRef(false);
 if(order.payment_status!=='paid'||!['shipped','out_for_delivery','delivered'].includes(order.status))return null;
 if(order.customer_received_at||received)return <Text style={{color:'#9be3ba',fontWeight:'700'}}>✓ Receipt confirmed by you</Text>;
 async function submit(){
  if(lock.current||!confirm)return;
  lock.current=true;B(true);M('');
  try{const {data,error}=await db.rpc('confirm_my_order_received',{p_order_id:order.id});
   if(error)throw error;
   if(data?.status!=='delivered'||!data?.customer_received_at)throw Error('Unable to verify receipt confirmation. Please refresh.');
   R(true);C(false);await onReceived?.();
  }catch(e){M(e.message||'Unable to confirm receipt.');}finally{lock.current=false;B(false);}
 }
 return <View style={{gap:8}}>{!confirm?<Button label="Confirm package received" onPress={()=>C(true)}/>:<View style={st.panel}><Text style={st.heading}>Did your package arrive?</Text><Text style={st.body}>Confirm only if you actually received this package. This records delivery and enables your review. It does not waive your return or refund rights.</Text><Button label={busy?'Confirming…':'Yes, I received my package'} disabled={busy} onPress={submit}/><Pressable disabled={busy} accessibilityRole="button" onPress={()=>C(false)} style={{padding:10,alignItems:'center'}}><Text style={{color:color.accent,fontWeight:'700'}}>Cancel</Text></Pressable></View>}{!!message&&<Text style={st.muted} accessibilityLiveRegion="polite">{message}</Text>}</View>;
}
