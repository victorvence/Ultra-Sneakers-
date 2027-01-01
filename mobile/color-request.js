import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Image,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import {shoeSizeGroups,sizeGroupValid,sizeGroupLabel,isShoeProduct,formatRequestedSize} from './shoe-size-group.mjs';
const bucket='special-requests-private';
const mimeExt={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif'};
const alpha=['XXS','XS','S','M','L','XL','2XL','3XL','4XL','5XL','6XL','7XL','8XL'];
const uniq=a=>[...new Set(a.filter(Boolean))];
function orderedSizes(rows){return uniq(rows.map(v=>v.size_label)).sort((a,b)=>{const ai=alpha.indexOf(a.toUpperCase()),bi=alpha.indexOf(b.toUpperCase());return ai>=0&&bi>=0?ai-bi:String(a).localeCompare(String(b),'en',{numeric:true});});}
function Btn({label,onPress,disabled=false,secondary=false}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button,secondary&&s.secondary,disabled&&{opacity:.45}]}><Text style={s.buttonText}>{label}</Text></Pressable>;}
export default function ColorRequest({db,product,variants,ready,session,initialGender,initialSize,initialSizeGroup,onSignIn,onClose,onSent,renderIcon}){
 const uid=session?.user?.id;const shoes=isShoeProduct(product);const [sizeGroup,SG]=useState(initialSizeGroup||'');const groupReady=!shoes||sizeGroupValid(sizeGroup);
 const [file,F]=useState(null),[preview,P]=useState(''),[previewFailed,PF]=useState(false),[gender,G]=useState(initialGender||''),[size,S]=useState(initialSize||''),[color,C]=useState(''),[note,N]=useState(''),[expanded,X]=useState(false),[busy,B]=useState(false),[error,E]=useState('');
 const picker=useRef(null),locked=useRef(false),attempt=useRef(null),mounted=useRef(true);
 const genders=useMemo(()=>uniq(variants.map(v=>v.gender)),[variants]);
 const sizes=useMemo(()=>orderedSizes(variants.filter(v=>v.gender===gender)),[variants,gender]);
 useEffect(()=>{if(!ready)return;const g=genders.includes(gender)?gender:genders.includes('unisex')?'unisex':genders[0]||'';if(g!==gender){G(g);S('');}else if(size&&!sizes.includes(size))S('');},[ready,genders,gender,size,sizes]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;picker.current?.remove();};},[]);
 useEffect(()=>{PF(false);if(!file||Platform.OS!=='web'){P('');return;}const u=window.URL.createObjectURL(file);P(u);return()=>window.URL.revokeObjectURL(u);},[file]);
 function choose(camera){
  if(Platform.OS!=='web'){E('Open the Ultra Sneakers website to upload a reference photo.');return;}
  if(locked.current)return;picker.current?.remove();const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp,image/heic,image/heif';if(camera)input.setAttribute('capture','environment');input.style.display='none';document.body.appendChild(input);picker.current=input;
  const clear=()=>{if(picker.current===input)picker.current=null;input.remove();};input.onchange=()=>{const f=input.files?.[0];clear();if(!f)return;if(!mimeExt[f.type]||f.size<1||f.size>10485760){E('Choose a JPG, PNG, WebP, HEIC or HEIF photo under 10 MB.');return;}E('');F(f);};input.addEventListener('cancel',clear,{once:true});input.click();
 }
 async function send(){
  if(!uid||!ready||!file||!sizes.includes(size)||!groupReady||locked.current||!product?.id)return;
  locked.current=true;B(true);E('');
  try{
   const payload={product:product.id,gender,size,sizeGroup:shoes?sizeGroup:null,color:color.trim(),note:note.trim()};
   const key=JSON.stringify(payload);let a=attempt.current;
   if(!a||a.key!==key||a.file!==file){
    if(a?.path&&!a.completed)void db.storage.from(bucket).remove([a.path]).catch(()=>{});
    const id=Crypto.randomUUID();a={id,key,file,path:uid+'/'+id+'.'+mimeExt[file.type],uploaded:false,completed:false};attempt.current=a;
   }
   if(!a.uploaded){const {error}=await db.storage.from(bucket).upload(a.path,file,{contentType:file.type,upsert:false});if(error&&String(error.statusCode)!=='409'&&!/already exists|duplicate|resource already exists/i.test(error.message||''))throw error;a.uploaded=true;}
   const {data,error}=await db.rpc('submit_product_color_request_v2',{p_request_id:a.id,p_product_id:product.id,p_gender:gender,p_size_label:size,p_photo_path:a.path,p_color:payload.color,p_note:payload.note,p_size_group:payload.sizeGroup});
   if(error)throw error;if(data!==a.id)throw Error('The request could not be confirmed. Retry without changing the details.');
   a.completed=true;if(mounted.current)onSent(a.id);
  }catch(e){if(mounted.current)E(e?.message||'Unable to send your color request. Please try again.');}
  finally{locked.current=false;if(mounted.current)B(false);}
 }
 return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={()=>{if(!busy)onClose();}}><SafeAreaView style={s.screen}>
  <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Close color request" disabled={busy} onPress={onClose} style={s.close}>{renderIcon('close',25)}</Pressable><View style={{flex:1,minWidth:0}}><Text style={s.title}>Request Your Own Color</Text><Text style={s.muted}>Your own version, with a personal offer</Text></View>{renderIcon('camera-outline',26)}</View>
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
  <View style={s.card}><View style={s.product}>{product.image_urls?.[0]&&<Image source={{uri:product.image_urls[0]}} resizeMode="contain" style={s.thumb}/>}<View style={{flex:1,minWidth:0}}><Text style={s.muted}>{product.brand}</Text><Text style={s.heading}>{product.name}</Text><Text style={s.rose}>COLOR REQUEST</Text></View></View><Text style={s.muted}>Can’t find the color you want? Show us the exact version. We’ll check availability and send you a personal quote in chat.</Text></View>
  {!uid?<View style={s.card}><Text style={s.heading}>Sign in to request a color</Text><Text style={s.muted}>Your photo and conversation stay private to your account.</Text><Btn label="Sign in" onPress={onSignIn}/></View>:<>
  <View style={s.card}><Text style={s.heading}>Reference photo <Text style={s.rose}>*</Text></Text><View style={s.preview}>{preview&&!previewFailed?<Image accessibilityLabel="Your color reference photo" source={{uri:preview}} resizeMode="contain" onError={()=>PF(true)} style={{width:'100%',height:'100%'}}/>:<>{renderIcon('camera-outline',38)}<Text style={s.muted}>{file?'Photo attached · '+file.name:'Take a photo or choose from your gallery'}</Text></>}</View><View style={s.row}><View style={{flex:1}}><Btn label="Take photo" disabled={busy} onPress={()=>choose(true)}/></View><View style={{flex:1}}><Btn label="Gallery" secondary disabled={busy} onPress={()=>choose(false)}/></View></View>{file&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>F(null)}><Text style={s.rose}>Remove photo</Text></Pressable>}</View>
  <View style={s.card}><Text style={s.heading}>Your size <Text style={s.rose}>*</Text></Text>{!ready?<><ActivityIndicator color="#ff9db4"/><Text style={s.muted}>Loading product sizes…</Text></>:<>{genders.length>1&&<View style={s.chips}>{genders.map(g=><Pressable key={g} accessibilityRole="button" accessibilityState={{selected:g===gender}} disabled={busy} onPress={()=>{G(g);S('');X(false);}} style={[s.chip,g===gender&&s.selected]}><Text style={s.buttonText}>{g}</Text></Pressable>)}</View>}{shoes&&<View style={{gap:5}}><Text style={s.heading}>US shoe size type</Text><View style={s.chips}>{shoeSizeGroups.map(([key,label])=><Pressable key={key} accessibilityRole="button" accessibilityState={{selected:sizeGroup===key}} disabled={busy} onPress={()=>SG(key)} style={[s.chip,sizeGroup===key&&s.selected]}><Text style={s.buttonText}>{label}</Text></Pressable>)}</View></View>}<Pressable accessibilityRole="button" accessibilityLabel={'Requested size: '+(size||'Select size')} accessibilityState={{expanded}} disabled={busy||!sizes.length} style={s.sizeRow} onPress={()=>X(!expanded)}><Text style={s.buttonText}>{size?formatRequestedSize(size,shoes?sizeGroup:null).replace(/^Size /,''):'Select size'}</Text>{renderIcon(expanded?'chevron-up':'chevron-down',20)}</Pressable>{expanded&&<View style={s.chips}>{sizes.map(v=><Pressable accessibilityRole="button" accessibilityState={{selected:v===size}} key={v} disabled={busy} style={[s.chip,v===size&&s.selected]} onPress={()=>{S(v);X(false);}}><Text style={s.buttonText}>{v}</Text></Pressable>)}</View>}</>}</View>
  <View style={s.card}><Text style={s.heading}>Color details (optional)</Text><TextInput accessibilityLabel="Requested color name" value={color} onChangeText={C} maxLength={100} editable={!busy} placeholder="e.g. Pink and white" placeholderTextColor="#aabbd2" style={s.input}/><TextInput accessibilityLabel="Additional request details" value={note} onChangeText={N} maxLength={2000} editable={!busy} placeholder="Anything else we should know?" placeholderTextColor="#aabbd2" multiline style={[s.input,{minHeight:70,textAlignVertical:'top'}]}/></View>
  {!!error&&<Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
  <Btn label={busy?'Sending request…':'Send Color Request'} disabled={busy||!file||!sizes.includes(size)||!ready||!groupReady} onPress={send}/>
  <Text style={[s.muted,{textAlign:'center'}]}>No payment now. You can buy after Ultra Sneakers confirms availability and price. Your reference photo will be posted in your private chat.</Text>
  </>}
  </ScrollView></SafeAreaView></Modal>;
}
const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:'#101e32'},top:{padding:13,paddingBottom:14,backgroundColor:'#172b44',borderBottomWidth:1,borderColor:'#7690ae80',flexDirection:'row',alignItems:'center',gap:10},close:{padding:9,borderRadius:12,backgroundColor:'#263c57'},title:{color:'#f5f7fc',fontWeight:'900',fontSize:21},muted:{color:'#bac9dd',fontSize:13,lineHeight:19},body:{width:'100%',maxWidth:620,alignSelf:'center',padding:14,paddingBottom:30,gap:12},card:{backgroundColor:'#25364e',borderWidth:1,borderRadius:17,borderColor:'#7690ae80',padding:12,gap:10},product:{flexDirection:'row',alignItems:'center',gap:10},thumb:{width:66,height:56,borderRadius:8,backgroundColor:'#14243b'},heading:{color:'#f5f7fc',fontSize:15,fontWeight:'800'},rose:{color:'#ff9db4',fontWeight:'800',fontSize:12},preview:{height:158,borderRadius:12,backgroundColor:'#162940',borderWidth:1,borderColor:'#7690ae55',alignItems:'center',justifyContent:'center',padding:8,gap:7,overflow:'hidden'},row:{flexDirection:'row',gap:9},button:{minHeight:44,borderRadius:12,padding:10,backgroundColor:'#c91f4c',justifyContent:'center',alignItems:'center'},secondary:{backgroundColor:'#354d69',borderWidth:1,borderColor:'#7690ae80'},buttonText:{fontSize:13,fontWeight:'800',color:'#f5f7fc'},input:{backgroundColor:'#14243b',borderColor:'#7690ae80',borderWidth:1,borderRadius:10,padding:10,fontSize:14,color:'#f5f7fc'},sizeRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',backgroundColor:'#14243b',borderColor:'#7690ae80',borderWidth:1,borderRadius:10,padding:11},chips:{flexDirection:'row',flexWrap:'wrap',gap:7},chip:{borderRadius:10,borderWidth:1,borderColor:'#7690ae80',backgroundColor:'#172b44',padding:10,minWidth:44,alignItems:'center'},selected:{borderColor:'#ff9db4',backgroundColor:'#75324e'},error:{color:'#ffbfbd',fontSize:13,lineHeight:19}
});
