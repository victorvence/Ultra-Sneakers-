import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Linking,Pressable,StyleSheet,Text,View} from 'react-native';
import {StripeProvider,useStripe} from '@stripe/stripe-react-native';

const key=process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY||'';
const merchant=process.env.EXPO_PUBLIC_STRIPE_MERCHANT_ID||'';
const ready=/^pk_live_[A-Za-z0-9]+$/.test(key);
const online=new Set(['card','apple_pay','google_pay','Credit / Debit Card','Apple Pay','Google Pay']);
export const isStripeMethod=method=>online.has(method);
export function PaymentsProvider({children}){
 return ready?<StripeProvider publishableKey={key} merchantIdentifier={merchant||undefined} urlScheme="ultrasneakers"><StripeReturnHandler>{children}</StripeReturnHandler></StripeProvider>:children;
}
function StripeReturnHandler({children}){const {handleURLCallback}=useStripe();useEffect(()=>{const handle=url=>{if(url?.startsWith('ultrasneakers://stripe-redirect'))handleURLCallback(url).catch(()=>{});};Linking.getInitialURL().then(handle).catch(()=>{});const sub=Linking.addEventListener('url',e=>handle(e.url));return()=>sub.remove();},[handleURLCallback]);return children;}
async function request(db,body){
 const {data,error}=await db.functions.invoke('stripe-wallet',{body});
 if(error){
  let message='Secure payment is temporarily unavailable. Please retry.';
  try{const details=await error.context?.json();if(typeof details?.error==='string')message=details.error;}catch{}
  throw new Error(message);
 }
 if(!data||data.error)throw new Error(data?.error||'Payment response missing.');
 return data;
}
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
function Btn({children,onPress,disabled=false,secondary=false}){
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button,secondary&&styles.secondary,disabled&&{opacity:.45}]}><Text style={styles.buttonText}>{children}</Text></Pressable>;
}
export function Wallet({db}){
 const stripe=useStripe(),[cards,setCards]=useState([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),lock=useRef(false);
 async function refresh(){const d=await request(db,{action:'list'});setCards(Array.isArray(d.cards)?d.cards:[]);}
 async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setMsg('');try{await fn();}catch(e){setMsg(e.message||'Wallet unavailable.');}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{if(ready)run(refresh);},[db]);
 async function add(){
  const d=await request(db,{action:'setup',consent:true});
  const initialized=await stripe.initPaymentSheet({merchantDisplayName:'Ultra Sneakers',setupIntentClientSecret:d.client_secret,returnURL:'ultrasneakers://stripe-redirect'});
  if(initialized.error)throw new Error(initialized.error.message);
  const result=await stripe.presentPaymentSheet();
  if(result.error&&result.error.code!=='Canceled')throw new Error(result.error.message);
  await refresh();
 }
 function remove(id){Alert.alert('Remove saved card?','This does not change previous payments.',[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>run(async()=>{await request(db,{action:'remove',id});await refresh();})}]);}
 return <View style={styles.panel}><Text style={styles.heading}>Wallet</Text>{!ready?<Text style={styles.note}>Secure card storage is not configured in this app build.</Text>:<>
 <Text style={styles.note}>{cards.length} of 5 saved cards. Stripe securely stores card details; Ultra Sneakers never receives the full card number.</Text>
 {cards.map(c=><View key={c.id} style={styles.card}><View style={{flex:1}}><Text style={styles.text}>{c.brand.toUpperCase()} •••• {c.last4}</Text><Text style={styles.note}>Expires {c.exp_month}/{c.exp_year}</Text></View><Btn secondary disabled={busy} onPress={()=>remove(c.id)}>Remove</Btn></View>)}
 <Btn disabled={busy||cards.length>=5} onPress={()=>Alert.alert('Save a payment card','Allow Stripe to save this card for your future purchases. You can remove it any time.',[{text:'Cancel',style:'cancel'},{text:'Agree and add card',onPress:()=>run(add)}])}>Add card</Btn>
 <Btn secondary disabled={busy} onPress={()=>run(refresh)}>Refresh wallet</Btn>{!!msg&&<Text accessibilityLiveRegion="polite" style={styles.note}>{msg}</Text>}</>}</View>;
}
export function OrderPayment({db,order,onPaid,onBusy}){
 const stripe=useStripe(),[cards,setCards]=useState([]),[status,setStatus]=useState(order.payment_status),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{let live=true;if(ready&&isStripeMethod(order.payment_method)&&order.status==='pending'&&order.payment_status==='unpaid')request(db,{action:'list'}).then(d=>{if(live)setCards(d.cards||[]);}).catch(()=>{});return()=>{live=false;};},[db,order.id,order.payment_status]);
 async function refresh(){
  const {data,error}=await db.from('orders').select('payment_status,status,total_cents').eq('id',order.id).eq('is_test',false).single();
  if(error)throw new Error('Unable to verify payment. Check My Orders.');
  if(alive.current)setStatus(data.payment_status);
  if(data.payment_status==='paid'){onPaid?.();return true;}
  return false;
 }
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state==='active')refresh().catch(()=>{});});return()=>sub.remove();},[order.id]);
 async function pay(card){
  if(lock.current||!ready||status!=='unpaid')return;
  lock.current=true;setBusy(true);onBusy?.(true);setMsg('');
  try{
   if(await refresh())return;
   const d=await request(db,{action:'pay',order_id:order.id,amount:order.total_cents,...(card?{saved_card:card.id}:{})});
   if(typeof d.client_secret!=='string')throw new Error('Payment could not be initialized.');
   if(card){
    const result=await stripe.confirmPayment(d.client_secret,{paymentMethodType:'Card',paymentMethodData:{paymentMethodId:card.id}});
    if(result.error)throw new Error(result.error.message);
   }else{
    const init=await stripe.initPaymentSheet({merchantDisplayName:'Ultra Sneakers',paymentIntentClientSecret:d.client_secret,returnURL:'ultrasneakers://stripe-redirect',allowsDelayedPaymentMethods:false,...(merchant?{applePay:{merchantCountryCode:'US'}}:{}),googlePay:{merchantCountryCode:'US',testEnv:false}});
    if(init.error)throw new Error(init.error.message);
    const result=await stripe.presentPaymentSheet();
    if(result.error){if(result.error.code==='Canceled'){setMsg('Payment cancelled. You can pay this same order later.');return;}throw new Error(result.error.message);}
   }
   if(!(await refresh()))setMsg('Payment submitted. Waiting for Stripe confirmation. Refresh status before trying another payment.');
  }catch(e){setMsg(e.message||'Unable to complete payment. Retry using this order, not a new one.');}
  finally{lock.current=false;if(alive.current)setBusy(false);onBusy?.(false);}
 }
 if(!isStripeMethod(order.payment_method)||order.status!=='pending'||status==='refunded')return null;
 if(status==='paid')return <Text style={styles.paid}>Payment confirmed by the store.</Text>;
 if(!ready)return <Text style={styles.note}>Secure payment is not configured in this app build. Your order remains unpaid.</Text>;
 return <View style={styles.panel}><Text style={styles.heading}>Secure payment</Text>
 {cards.map(c=><Btn key={c.id} secondary disabled={busy} onPress={()=>Alert.alert('Confirm payment',money(order.total_cents)+' using '+c.brand+' ending '+c.last4,[{text:'Cancel',style:'cancel'},{text:'Pay now',onPress:()=>pay(c)}])}>{c.brand.toUpperCase()} •••• {c.last4} · {money(order.total_cents)}</Btn>)}
 <Btn disabled={busy} onPress={()=>pay(null)}>{busy?'Please wait…':'Pay '+money(order.total_cents)+' · card or wallet'}</Btn>
 <Btn secondary disabled={busy} onPress={()=>refresh().then(p=>{if(!p)setMsg('Awaiting payment confirmation.');}).catch(e=>setMsg(e.message))}>Refresh payment status</Btn>
 <Text style={styles.note}>Apple Pay and Google Pay appear on supported, configured devices. We never mark an order paid before Stripe confirms it.</Text>
 {!!msg&&<Text style={styles.note} accessibilityLiveRegion="polite">{msg}</Text>}</View>;
}
const styles=StyleSheet.create({panel:{gap:9,backgroundColor:'#1f2029',padding:14,borderRadius:14,borderWidth:1,borderColor:'#414353'},heading:{fontSize:18,fontWeight:'800',color:'white'},text:{color:'white',fontSize:14,fontWeight:'700'},note:{color:'#c7c8d1',fontSize:13,lineHeight:19},paid:{color:'#71d69c',fontWeight:'700'},button:{padding:13,backgroundColor:'#dc2643',borderRadius:12,alignItems:'center'},secondary:{backgroundColor:'#30323d',borderWidth:1,borderColor:'#454750'},buttonText:{color:'white',fontWeight:'700',textAlign:'center'},card:{flexDirection:'row',alignItems:'center',gap:10}});
