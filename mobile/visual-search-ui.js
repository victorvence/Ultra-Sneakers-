import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
const palette={bg:'#101e32',glass:'#25364e',line:'#7690ae80',white:'#f5f7fc',muted:'#bac9dd',rose:'#ff9db4',red:'#c91f4c',error:'#ffc2cb'};
let enginePromise;
function engine(){
 if(typeof window==='undefined'||Platform.OS!=='web')return Promise.reject(Error('Photo search is available in the web app.'));
 if(window.UltraVisualSearch?.searchImage)return Promise.resolve(window.UltraVisualSearch);
 if(!enginePromise)enginePromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/visual-search/engine-v1.js';script.async=true;
  const timer=setTimeout(()=>finish(Error('Visual search took too long to load. Try again.')),25000);
  function finish(err){clearTimeout(timer);script.onload=null;script.onerror=null;if(err){script.remove();reject(err);}else if(window.UltraVisualSearch?.searchImage){resolve(window.UltraVisualSearch);}else{script.remove();reject(Error('Visual search could not start.'));}}
  script.onload=()=>finish();script.onerror=()=>finish(Error('Visual search could not load. Check your connection and try again.'));
  document.head.appendChild(script);
 }).catch(e=>{enginePromise=null;throw e;});
 return enginePromise;
}
const fmt=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(n||0)/100);
function Btn({label,onPress,secondary=false,disabled=false,children}){return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[s.btn,secondary&&s.secondary,disabled&&{opacity:.5}]}>{children}<Text style={s.btnText}>{label}</Text></Pressable>;}
export default function VisualSearch({products,refreshCatalog,onClose,onProduct,onRequest,renderIcon}){
 const [file,F]=useState(null),[preview,P]=useState(''),[busy,B]=useState(false),[progress,G]=useState(''),[error,E]=useState(''),[results,R]=useState(null);
 const [searchedProducts,SP]=useState(products);
 const running=useRef(null),mounted=useRef(true),serial=useRef(0),picker=useRef(null);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;serial.current++;running.current?.abort();if(picker.current){picker.current.remove();picker.current=null;}};},[]);
 useEffect(()=>{if(!file){P('');return;}const url=URL.createObjectURL(file);P(url);return()=>URL.revokeObjectURL(url);},[file]);
 async function run(selected){
  if(!selected||!mounted.current)return;
  if(selected.size>25*1024*1024){E('Choose a photo smaller than 25 MB.');return;}
  if(selected.type&&!selected.type.startsWith('image/')){E('Select a photo, not a document or video.');return;}
  running.current?.abort();const ctl=new AbortController(),id=++serial.current;running.current=ctl;
  F(selected);R(null);E('');G('Loading visual search…');B(true);
  const alive=()=>mounted.current&&serial.current===id&&!ctl.signal.aborted;
  try{
   const [visual,latest]=await Promise.all([engine(),refreshCatalog()]);if(!alive())return;
   if(!Array.isArray(latest))throw Error('Unable to refresh the current catalog. Please retry.');SP(latest);
   const data=await visual.searchImage(selected,latest,{signal:ctl.signal,onProgress:step=>{if(alive())G(step);}});
   if(alive())R(data);
  }catch(e){
   if(alive())E(e?.message?.includes('Failed to fetch')?'Unable to load visual search. Check your connection and retry.':e?.message||'Unable to compare this photo.');
  }finally{if(alive()){B(false);G('');}}
 }
 function choose(camera){
  if(Platform.OS!=='web')return;
  if(picker.current){picker.current.remove();picker.current=null;}
  const input=document.createElement('input');input.type='file';input.accept='image/*';input.style.display='none';
  if(camera)input.setAttribute('capture','environment');
  document.body.appendChild(input);picker.current=input;
  const clean=()=>{if(picker.current===input)picker.current=null;input.remove();};
  input.onchange=()=>{const selected=input.files?.[0];clean();if(selected)run(selected);};
  input.addEventListener('cancel',clean,{once:true});input.click();
 }
 function close(){serial.current++;running.current?.abort();onClose();}
 function stop(){serial.current++;running.current?.abort();B(false);G('');E('Search cancelled. Choose a photo or try again.');}
 const resultMap=new Map(searchedProducts.map(p=>[p.id,p]));
 const shown=(results?.results||[]).map(r=>({...r,product:resultMap.get(r.id)})).filter(r=>r.product);
 const noStrong=shown.length>0&&shown[0].score<.47;
 return <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={close}>
 <SafeAreaView style={s.screen}><View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Close photo search" onPress={close} style={s.close}>{renderIcon('close',28)}</Pressable><View style={{flex:1}}><Text style={s.title}>Search by photo</Text><Text style={s.sub}>Find your style visually</Text></View>{renderIcon('camera',26)}</View>
 <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
 <View style={s.panel}>
 {preview?<Image accessibilityLabel="Selected reference photo" source={{uri:preview}} resizeMode="contain" style={s.preview}/>:<View style={s.emptyPhoto}>{renderIcon('camera',47)}<Text style={s.label}>Find products from a photo</Text><Text style={[s.sub,{textAlign:'center'}]}>Take a picture or choose an image from your gallery. For best matches, keep the item clear and centered.</Text></View>}
 <View style={s.actions}><View style={{flex:1}}><Btn disabled={busy} label="Take photo" onPress={()=>choose(true)}>{renderIcon('camera',20)}</Btn></View><View style={{flex:1}}><Btn secondary disabled={busy} label="Gallery" onPress={()=>choose(false)}>{renderIcon('images',20)}</Btn></View></View>
 <Text style={s.privacy}>Your reference photo is analyzed on this device and is not uploaded. Results are based on the current Ultra Sneakers catalog.</Text>
 </View>
 {busy&&<View style={s.panel}><View style={s.loading}><ActivityIndicator color={palette.rose} size="large"/><Text accessibilityLiveRegion="polite" style={s.label}>{progress}</Text></View><Text style={s.sub}>The first search may take longer while the visual model loads.</Text><Btn secondary label="Cancel search" onPress={stop}/></View>}
 {!!error&&<View style={s.panel}><Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>{!busy&&file&&<Btn secondary label="Try again" onPress={()=>run(file)}/>}</View>}
 {results&&<><View style={s.panel}><Text style={s.title}>{noStrong?'Possible visual matches':'Closest visual matches'}</Text><Text style={s.sub}>{noStrong?'No strong match was found. You can explore these suggestions or make a special request.':'Compare names, colors and photos before placing an order. Similarity does not verify an exact model.'}</Text>{results.partial&&<Text style={s.sub}>Compared {results.comparedProducts} of {results.totalProducts} catalog items; some reference photos were unavailable.</Text>}</View>
 <View style={s.grid}>{shown.map((r,i)=>{
  const p=r.product,urls=Array.isArray(p.image_urls)?p.image_urls:[],uri=urls.includes(r.matchedUrl)?r.matchedUrl:urls[0];
  return <Pressable accessibilityRole="button" accessibilityLabel={'View '+p.name} key={p.id} style={s.card} onPress={()=>{serial.current++;running.current?.abort();onProduct(p);}}>
   {!!uri&&<Image source={{uri}} style={s.productPhoto} resizeMode="contain" accessible={false}/>}
   <View style={s.cardBody}>{i===0&&<Text style={s.badge}>{r.veryClose?'VERY CLOSE MATCH':'CLOSEST MATCH'}</Text>}<Text style={s.sub}>{p.brand||'Ultra Sneakers'}</Text><Text style={s.label} numberOfLines={2}>{p.name}</Text><Text style={s.price}>{fmt(p.price_cents)}</Text></View><View style={s.resultArrow}>{renderIcon('chevron-forward',20)}</View>
  </Pressable>;
 })}</View>
 <View style={s.panel}><Text style={s.label}>Still can’t find it?</Text><Text style={s.sub}>Request any product, color or style through Special Requests.</Text><Btn secondary label="Request a product" onPress={()=>{serial.current++;running.current?.abort();onRequest();}}/></View></>}
 </ScrollView></SafeAreaView></Modal>;
}
const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:palette.bg},header:{padding:14,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:1,borderColor:palette.line,backgroundColor:'#172a43'},close:{padding:8,borderRadius:14,backgroundColor:'#213650'},title:{fontSize:23,fontWeight:'900',color:palette.white},sub:{fontSize:13,color:palette.muted,lineHeight:19},body:{width:'100%',maxWidth:740,alignSelf:'center',padding:16,gap:14,paddingBottom:34},
 panel:{backgroundColor:palette.glass,borderWidth:1,borderColor:palette.line,borderRadius:18,padding:14,gap:11},emptyPhoto:{height:190,alignItems:'center',justifyContent:'center',gap:10,borderWidth:1,borderColor:palette.line,borderRadius:14,backgroundColor:'#182940',padding:16},preview:{width:'100%',height:185,backgroundColor:'#162940',borderRadius:14},label:{fontSize:16,color:palette.white,fontWeight:'700'},actions:{flexDirection:'row',gap:10},btn:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,backgroundColor:palette.red,minHeight:45,padding:11,borderRadius:12},secondary:{backgroundColor:'#354d69',borderWidth:1,borderColor:palette.line},btnText:{fontSize:14,color:palette.white,fontWeight:'800'},privacy:{fontSize:12,lineHeight:18,color:'#b6d1df'},error:{fontSize:14,color:palette.error,lineHeight:20},loading:{flexDirection:'row',gap:11,alignItems:'center'},grid:{gap:10},card:{width:'100%',flexDirection:'row',alignItems:'center',borderRadius:14,borderColor:palette.line,borderWidth:1,backgroundColor:'#223149',overflow:'hidden',padding:8,gap:10},productPhoto:{width:108,height:108,borderRadius:10,backgroundColor:'#edf1f7'},cardBody:{flex:1,minWidth:0,paddingVertical:5,gap:5},resultArrow:{padding:6,borderRadius:8,borderWidth:1,borderColor:palette.line},badge:{fontSize:10,color:palette.rose,fontWeight:'900',letterSpacing:.6},price:{fontSize:18,color:palette.rose,fontWeight:'900'}
});
