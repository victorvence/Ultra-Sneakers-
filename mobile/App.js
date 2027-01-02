import {POLICY_DATE,STORE_POLICIES} from './store-policies.mjs';
import {customerTier} from './customer-tier.mjs';
import {contactValues,validContact,hasContact} from './customer-contact.mjs';
import 'react-native-url-polyfill/auto';
import React,{useEffect,useState,useMemo,useRef,useCallback,memo} from 'react';
import {ActivityIndicator,Alert,AppState,Image,Modal,KeyboardAvoidingView,Linking,Platform,Pressable,RefreshControl,ScrollView,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {SafeAreaProvider,SafeAreaView,useSafeAreaInsets} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {Ionicons} from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import bootsCategoryIcon from './boots-category-icon.mjs';
import {catalogPreviewUri} from './catalog-previews.mjs';
import {createClient} from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import {ProductReviews,DeliveredReviews,ProductVideo,ReceiptConfirmation} from './catalog-reviews';
import SharedOfferScreen from './shared-offer-screen';
import CustomerNotificationBell from './customer-notification-bell';
import CustomerStoreNotifications from './customer-store-notifications';
import SizeGuide from './size-guide';
import VisualSearch from './visual-search-ui';
import PhotoSwipeSurface from './photo-swipe-surface';
import WebPullRefresh from './web-pull-refresh';
import {cartFooterLayout} from './cart-footer-layout.mjs';
import {boundedPhotoIndex} from './photo-swipe.mjs';
import {catalogPhotos,photoMatch,photoEligibleVariants,canBuyPhoto,photoCartKey,skuUnits,photoCheckoutItems,safePhotoUrl,gallerySelection,photoForColor} from './catalog-photo-choice.mjs';
import {getCatalog,getProductVariants,getCartVariants,cartVariantKey,matchesAvailability} from './catalog-api.mjs';
import {editorKind,inStorefrontSection,storefrontSections,storefrontSectionNames,sectionNames,sizesForKind} from './catalog-sections.mjs';
import SpecialRequests,{SpecialRequestCard,SpecialRequestsSummary} from './special-requests';
import ColorRequest from './color-request';
import {shoeSizeGroups,sizeGroupValid,sizeGroupLabel,isShoeProduct,formatRequestedSize} from './shoe-size-group.mjs';

const ULTRA_MARK=require('./assets/ultra-mark.png');
function BrandMark({size=44}){
 return <Image accessible={false} source={ULTRA_MARK} resizeMode="contain" style={{width:size,height:size,borderRadius:Math.round(size*.26),flexShrink:0,backgroundColor:'#100208'}}/>;
}

const URL=process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY=process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const configured=!!URL&&!!KEY;
// Capture only callback state before the Auth SDK processes the URL; never read or store tokens.
const authReturn=(()=>{try{if(Platform.OS!=='web'||typeof window==='undefined')return null;const u=new globalThis.URL(window.location.href),h=new URLSearchParams(u.hash.slice(1));const type=h.get('type')||u.searchParams.get('type'),error=h.get('error_code')||u.searchParams.get('error_code');return error==='otp_expired'||error==='access_denied'?'expired':type==='recovery'?'recovery':['signup','magiclink','email','invite'].includes(type)?'verified':null;}catch{return null;}})();
const db=configured?createClient(URL,KEY,{auth:{storage:AsyncStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:Platform.OS==='web'}}):null;
// Subscribe before React mounts so a recovery callback cannot be missed during SDK initialization.
let observedRecoveryUser=null;
if(db)db.auth.onAuthStateChange((event,next)=>{if(event==='PASSWORD_RECOVERY')observedRecoveryUser=next?.user?.id||null;else if(event==='SIGNED_OUT')observedRecoveryUser=null;});
const COLORS={bg:'#101e32',card:'rgba(184,213,250,.10)',line:'rgba(211,233,255,.23)',text:'#f5f7fc',muted:'#bac9dd',red:'#ff9db4',action:'#c91f4c',green:'#8de3b3',amber:'#ffd097',tint:'rgba(236,91,137,.17)',field:'#14243b',solid:'#22354f',media:'#edf1f7'};
const CRYSTAL_BACKGROUND='radial-gradient(ellipse at 12% 8%, #29496d 0%, transparent 49%), radial-gradient(ellipse at 95% 48%, #472741 0%, transparent 50%), linear-gradient(145deg,#101e32,#0c1423 56%,#1a162b)';
const crystalWeb=Platform.OS==='web'?{backdropFilter:'blur(16px) saturate(145%)',WebkitBackdropFilter:'blur(16px) saturate(145%)',boxShadow:'0 8px 28px rgba(0,5,19,.20), inset 0 1px 0 rgba(255,255,255,.13)'}:{};
const crystalSurface={backgroundColor:COLORS.card,borderColor:COLORS.line,borderWidth:1,...crystalWeb};
const cashFormatter=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const CASH=n=>cashFormatter.format(Number(n||0)/100);
const STORAGE='ultra-mobile-cart-v1';
const FAVS='ultra-mobile-favorites-v1';
const imageURLs=p=>Array.isArray(p?.image_urls)?p.image_urls.filter(u=>typeof u==='string'&&u.startsWith('https://')):[];
const firstImage=p=>imageURLs(p)[0];
const sizeRanks=new Map(),emptyVariants=Object.freeze([]);
const sizeSort=(a,b,kind)=>{if(!sizeRanks.has(kind))sizeRanks.set(kind,new Map(sizesForKind(kind).map((x,i)=>[x.toUpperCase(),i])));const rank=sizeRanks.get(kind),x=rank.get(String(a).toUpperCase())??Infinity,y=rank.get(String(b).toUpperCase())??Infinity;return x!==y?x-y:String(a).localeCompare(String(b),'en',{numeric:true});};
const videoURLs=p=>Array.isArray(p?.video_urls)?p.video_urls.filter(u=>typeof u==='string'&&u.startsWith('https://')):[];
const unique=items=>[...new Set(items.filter(x=>typeof x==='string'&&x.trim()))];
const cartKey=photoCartKey;
const cleanLabel=value=>typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
const categoryKey=value=>cleanLabel(value).toLowerCase();
const productModel=p=>cleanLabel(p.model)||cleanLabel(p.name);
const categoryEmoji={all:'🛍️',sneakers:'👟',clothing:'👕',men:'👨🏻',women:'👩🏻',accessories:'🧢',bags:'👜',caps:'🧢',slides:'🩴',heels:'👠',boots:'👢',socks:'🧦'};
const BRAND_LOGOS={
 'nike':require('./assets/brands/nike.png'),
 // Chanel Inc. interlocking-C brand identifier (public domain US; trademark applies).
 'chanel':require('./assets/brands/chanel.png'),
 'nike / louis vuitton':require('./assets/brands/nikelouisvuitton.png'),
 'nike/louis vuitton':require('./assets/brands/nikelouisvuitton.png'),
 'nike x louis vuitton':require('./assets/brands/nikelouisvuitton.png'),
 'nike × louis vuitton':require('./assets/brands/nikelouisvuitton.png'),
 'adidas':require('./assets/brands/adidas.png'),
 'louis vuitton':require('./assets/brands/louisvuitton.png'),
 'jordan':require('./assets/brands/jordan.png'),
 'air jordan':require('./assets/brands/jordan.png'),
 'new balance':require('./assets/brands/newbalance.png'),
 'puma':require('./assets/brands/puma.png'),
 'converse':require('./assets/brands/converse.png'),
 'vans':require('./assets/brands/vans.png'),
 'asics':require('./assets/brands/asics.png'),
 'reebok':require('./assets/brands/reebok.png'),
 'alo yoga':require('./assets/brands/aloyoga.png'),
 'alo':require('./assets/brands/aloyoga.png'),
 'lululemon':require('./assets/brands/lululemon.png'),
};

function categoryOptions(values){
 const result=new Map();for(const value of values){const label=cleanLabel(value),key=categoryKey(label);if(key&&!result.has(key))result.set(key,label);}
 return [...result].map(([key,label])=>({key,label}));
}

const WEB_ICONS={
 medal:'M7 2h4l1 5 1-5h4l-3 7h-4z M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12z M12 12v6',
 ribbon:'M7 2h4l1 5 1-5h4l-3 7h-4z M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12z M10 13h4l-4 5h4',
 'gold-medal':'M7 2h4l1 5 1-5h4l-3 7h-4z M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12z M12 11.5l1.1 2.2 2.4.4-1.8 1.7.4 2.4-2.1-1.1-2.1 1.1.4-2.4-1.8-1.7 2.4-.4z',
 diamond:'M3 8l4-5h10l4 5-9 13z M3 8h18 M7 3l2 5 3 13 3-13 2-5',
 crown:'M3 7l5 4 4-7 4 7 5-4-3 11H6z M6 21h12',
 bag:'M4 7h16l1 14H3z M8 8V6a4 4 0 0 1 8 0v2',
 belt:'M2 8h20v8H2z M8 7h8v10H8z M10 10h4v4h-4z M16 12h3 M5 12h.01 M20 12h.01',
 close:'M6 6l12 12M18 6L6 18',
 camera:'M3 7h4l2-3h6l2 3h4v14H3z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
 images:'M7 3h14v14H7z M3 7v14h14 M9 13l4-4 6 6 M16 7h.01',
 expand:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
 download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
 send:'M3 3l18 9-18 9 4-9z M7 12h14',
 mic:'M9 4a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8',
 stop:'M6 6h12v12H6z',
 mail:'M3 5h18v14H3z M3 6l9 7 9-7',
 checkmark:'M5 12l4 4L19 6',
 play:'M8 4l13 8-13 8z',pause:'M9 5v14M15 5v14',
 'volume-medium':'M3 9h4l5-5v16l-5-5H3z M16 8a6 6 0 0 1 0 8',
 'volume-mute':'M3 9h4l5-5v16l-5-5H3z M16 9l5 6m0-6l-5 6',
 film:'M3 3h18v18H3z M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4',
 'alert-circle':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 7v6m0 4h.01',
 'chatbubble-ellipses':'M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.9L3 21l1.9-5A9 9 0 1 1 21 11z M8 11h.01M12 11h.01M16 11h.01',
 'add-circle':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M7 12h10M12 7v10',
 'remove-circle':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M7 12h10',
 headset:'M3 12v-2a9 9 0 0 1 18 0v2M3 12h4v7H3zm14 0h4v7h-4zm4 7c0 2-3 3-6 3',
 card:'M3 5h18v14H3z M3 9h18M6 15h5',
 document:'M6 3h8l4 4v14H6z M14 3v5h4M9 12h6m-6 4h6',
 'cube':'M12 3l9 5v9l-9 5-9-5V8z M3 8l9 5 9-5M12 13v9',
 'return-up-back':'M8 4l-5 5 5 5M3 9h10a7 7 0 0 1 7 7v4',
 notifications:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
 settings:'M12 3l2 3 4-.2 1.5 3.6L22 12l-2.5 2.6-1.5 3.6-4-.2-2 3-2-3-4 .2-1.5-3.6L2 12l2.5-2.6L6 5.8l4 .2z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',

 home:'M3 10.5L12 3l9 7.5V21h-6v-7H9v7H3z',
 grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 heart:'M20.8 4.8c-2.3-2.4-6.2-1.7-8.8 1.4C9.4 3.1 5.5 2.4 3.2 4.8c-2.5 2.6-2 6.3.6 8.9L12 21l8.2-7.3c2.6-2.6 3.1-6.3.6-8.9z',
 cart:'M2 3h3l3.3 12h11.1L22 6H6 M10 20a1.3 1.3 0 1 0 0 .01z M19 20a1.3 1.3 0 1 0 0 .01z',
 person:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-2a8 8 0 0 1 16 0v2',
 'person-circle':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M5 19a7 7 0 0 1 14 0',
 search:'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z M16 16l5 5',
 'close-circle':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9 9l6 6m0-6l-6 6',
 'chevron-back':'M15 5l-7 7 7 7',
 'chevron-forward':'M9 5l7 7-7 7',
 'chevron-down':'M5 9l7 7 7-7',
 'chevron-up':'M5 15l7-7 7 7',
 'arrow-forward':'M3 12h17m-7-7 7 7-7 7',
 image:'M3 3h18v18H3z M6 15l4-4 4 4 2-2 5 5 M15 7h.01',
 'cloud-offline':'M3 3l18 18 M7 7a6 6 0 0 1 11 3 4 4 0 0 1 2 7 M4 10a4 4 0 0 0 1 8h10',
 'checkmark-circle':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M7 12l3 3 7-7',
 'radio-button-on':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
 'radio-button-off':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
 'lock-closed':'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
 'shield-checkmark':'M12 2l8 4v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M8 12l3 3 5-6',
 location:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
 wallet:'M3 5h17v15H3z M3 7V4l14-2v3 M20 11h-6v5h6m-3-2.5h.01',
 pricetag:'M3 3h9l9 9-9 9-9-9z M7.5 7.5h.01',
 refresh:'M20 8a9 9 0 1 0 1 7 M20 3v5h-5',
 receipt:'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2z M8 9h8m-8 4h8m-8 4h5',
 add:'M12 4v16M4 12h16',remove:'M4 12h16',
 man:'M10 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z M14 8l7-5m-6 0h6v6',
 woman:'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12z M12 15v7m-4-3h8',
 flash:'M13 2L4 14h7l-1 8 10-13h-7z',
 time:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2',
 car:'M3 6h12v12H3z M15 10h4l3 4v4h-7 M7 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M18 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
 options:'M4 7h16 M7 4v6 M4 17h16 M16 14v6',
 'swap-vertical':'M7 4v16m-4-4 4 4 4-4 M17 20V4m-4 4 4-4 4 4',
 'trash':'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7',
};
function Icon({name,size=21,color=COLORS.text}){
 if(Platform.OS!=='web')return <Ionicons name={name==='crown-outline'?'trophy-outline':name==='gold-medal-outline'?'medal-outline':name} size={size} color={color}/>;
 const base=name.replace(/-outline$/,'');
 const filled=name==='heart';
 return React.createElement('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:filled?color:'none',stroke:color,strokeWidth:1.85,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false,style:{flexShrink:0}},React.createElement('path',{d:WEB_ICONS[base]||WEB_ICONS.grid}));
}
const quickCategoryItems=[['all','grid-outline','All'],['sneakers','footsteps-outline','Sneakers'],['clothing','shirt-outline','Clothing'],['accessories','shirt-outline','Accessories'],['bags','bag-outline','Bags'],['slides','footsteps-outline','Slides'],['heels','footsteps-outline','Heels'],['boots','footsteps-outline','Boots'],['men','man-outline','Men'],['women','woman-outline','Women'],['stock','flash-outline','In stock'],['preorder','time-outline','Pre-order']];
function CategoryStrip({category,onChange}){
 const {width}=useWindowDimensions(),compact=width<540;
 const scroller=useRef(null),[viewport,setViewport]=useState(0),[contentWidth,setContentWidth]=useState(0),[offset,setOffset]=useState(0);
 const max=Math.max(0,contentWidth-viewport),overflow=viewport>0&&max>5,atEnd=overflow&&offset>=max-5;
 const advance=()=>{const x=atEnd?0:Math.min(max,offset+Math.max(80,viewport-48));scroller.current?.scrollTo({x,y:0,animated:true});};
 return <View style={s.categoryStrip}>
  <ScrollView ref={scroller} style={s.categoryScroller} horizontal showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onLayout={e=>setViewport(e.nativeEvent.layout.width)} onContentSizeChange={w=>setContentWidth(w)} onScroll={e=>setOffset(Math.max(0,e.nativeEvent.contentOffset.x))} contentContainerStyle={[s.quickCategories,{gap:compact?6:10}]}>
   {quickCategoryItems.map(([value,icon,label])=><Pressable key={value} accessibilityRole="button" accessibilityLabel={label==='All'?'All products':label} accessibilityState={{selected:category===value}} onPress={()=>onChange(value)} style={[s.categoryButton,{flex:0,minWidth:compact?(value==='accessories'?76:59):(value==='accessories'?90:72),gap:compact?4:6}]}><View style={[s.categoryIcon,compact&&s.categoryIconCompact,category===value&&s.categoryActive]}>{value==='boots'?<Image accessible={false} source={{uri:bootsCategoryIcon}} resizeMode="contain" style={{width:compact?37:41,height:compact?37:41}}/>:categoryEmoji[value]?<Text accessibilityElementsHidden style={{fontSize:compact?28:32,lineHeight:compact?34:40,textAlign:'center'}}>{categoryEmoji[value]}</Text>:<Icon name={icon} size={compact?22:25} color={category===value?COLORS.red:COLORS.text}/>}</View><Text style={[s.categoryLabel,compact&&s.categoryLabelCompact,category===value&&s.red]} numberOfLines={1}>{label}</Text></Pressable>)}
  </ScrollView>
  <View style={s.categoryRailSlot}>{overflow&&<Pressable accessibilityRole="button" accessibilityLabel={atEnd?'Scroll categories back to start':'More categories, scroll right'} hitSlop={5} onPress={advance} style={[s.categoryRail,atEnd&&s.categoryRailEnd]}><Icon name={atEnd?'chevron-back':'chevron-forward'} size={13} color={COLORS.text}/></Pressable>}</View>
 </View>;
}
function GlassNavIcon({name,avatar}){
 const colors={home:'#1689df',grid:'#c78a18',heart:'#e32b58',cart:'#168c91',person:'#5968c8',chat:'#4ca9e8'};
 const glyphs={home:'🏠',grid:'🛍️',heart:'❤️',cart:'🛒',person:'👤',chat:'💬'};
 if(name==='person'&&avatar)return <Image source={{uri:avatar}} style={{width:32,height:32,borderRadius:16,borderWidth:1,borderColor:'white'}}/>;
 return <View style={{width:36,height:36,alignItems:'center',justifyContent:'center',shadowColor:colors[name],shadowOffset:{width:0,height:2},shadowOpacity:.25,shadowRadius:3}}><Text style={{fontSize:27,lineHeight:34}}>{glyphs[name]}</Text></View>;
}
function Action({label,onPress,disabled=false,secondary=false,icon}){
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.action,secondary&&s.actionSecondary,disabled&&s.disabled]}>{icon&&<Icon name={icon} size={19} color={secondary?COLORS.text:"white"}/>}<Text style={[s.actionLabel,secondary&&s.actionSecondaryLabel]}>{label}</Text></Pressable>;
}
function Chip({label,active,onPress,disabled=false}){
 return <Pressable accessibilityRole="button" accessibilityState={{selected:active,disabled}} disabled={disabled} onPress={onPress} style={[s.chip,active&&s.chipActive,disabled&&s.disabled]}><Text style={[s.chipText,active&&s.chipActiveText]}>{label}</Text></Pressable>;
}
function BrandTile({label,brandKey='',active,onPress,compact=false}){
 const logo=Object.prototype.hasOwnProperty.call(BRAND_LOGOS,brandKey)?BRAND_LOGOS[brandKey]:null;
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected:active}} onPress={onPress} style={[s.brandTile,compact&&s.brandTileCompact,active&&s.brandTileActive]}>
  <View style={s.brandLogoFrame}>
   {logo?<Image accessible={false} source={logo} style={s.brandLogo} resizeMode="contain"/>:<Icon name={brandKey?'pricetag-outline':'grid-outline'} size={26} color={active?'#9e1639':'#293951'}/>}
  </View>
  <Text style={[s.brandTileLabel,active&&s.red]} numberOfLines={2}>{label}</Text>
 </Pressable>;
}
function ProductImage({uri,style,cardPriority=null,preview=false}){
 const [failedUri,fail]=useState('');
 useEffect(()=>fail(''),[uri]);
 const small=preview||cardPriority!==null;
 const candidate=small?catalogPreviewUri(uri,Platform.OS==='web'):uri;
 const src=failedUri===candidate&&candidate!==uri?uri:candidate;
 if(uri&&failedUri!==uri){
  // Preview assets are display-only. Gallery choice, cart and orders still
  // use the exact original URL. Missing previews fall back to the original.
  if(Platform.OS==='web'&&small)return React.createElement('img',{src,alt:'',loading:cardPriority===true?'eager':'lazy',decoding:'async',fetchPriority:cardPriority===true?'high':'auto',style:{...StyleSheet.flatten(style),display:'block',objectFit:'contain'},onError:()=>fail(src)});
  return <Image source={{uri:src}} style={style} resizeMode="contain" onError={()=>fail(src)}/>;
 }
 return <View style={[style,s.noImage]}><Icon name="image-outline" size={30} color={COLORS.muted}/><Text style={s.small}>Photo unavailable</Text></View>;
}
function ProductGallery({images,photo,setPhoto,name}){
 const [open,O]=useState(false);
 const {width,height}=useWindowDimensions();
 const gallery=useRef(null);
 const [zoom,Z]=useState(false);
 const index=boundedPhotoIndex(photo,images.length);
 function move(i){const n=boundedPhotoIndex(i,images.length);Z(false);setPhoto(n);gallery.current?.scrollTo({x:n*width,animated:true});}
 function swipeMain(direction){setPhoto(current=>boundedPhotoIndex(current+direction,images.length));}
 useEffect(()=>{if(!open||Platform.OS!=='web')return;function key(e){if(e.key==='Escape')O(false);if(e.key==='ArrowRight')move(index+1);if(e.key==='ArrowLeft')move(index-1);}document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[open,index,width]);
 return <><PhotoSwipeSurface disabled={!images.length} multiple={images.length>1} count={images.length} index={index} onSwipe={swipeMain} onOpen={()=>{Z(false);O(true);}}><ProductImage uri={images[index]} style={s.detailPhoto}/>{images.length>1&&<View pointerEvents="none" style={{position:'absolute',bottom:12,left:12,backgroundColor:'#171922bb',borderRadius:12,paddingVertical:6,paddingHorizontal:10}}><Text style={{color:'white',fontSize:11,fontWeight:'700'}}>{index+1} / {images.length}</Text></View>}{!!images.length&&<View pointerEvents="none" style={{position:'absolute',bottom:12,right:12,backgroundColor:'#171922bb',borderRadius:20,padding:9}}><Icon name="expand-outline" size={22} color="white"/></View>}</PhotoSwipeSurface>
 <Modal visible={open} animationType="fade" presentationStyle="fullScreen" onRequestClose={()=>O(false)}><SafeAreaView style={{flex:1,backgroundColor:'#08080b'}}><View style={{flexDirection:'row',alignItems:'center',padding:14,gap:12}}><Pressable accessibilityLabel="Close gallery" onPress={()=>O(false)} style={{padding:10}}><Icon name="close" size={30} color="white"/></Pressable><Text numberOfLines={1} style={{color:'white',flex:1,fontWeight:'700'}}>{name}</Text><Text style={{color:'white'}}>{index+1} / {images.length}</Text></View>
 <View style={{flex:1,minHeight:0}}>{zoom?<ScrollView horizontal contentContainerStyle={{alignItems:'center'}}><ScrollView contentContainerStyle={{alignItems:'center',justifyContent:'center'}}><Image source={{uri:images[index]}} resizeMode="contain" style={{width:width*2,height:Math.max(200,height-180)*2}}/></ScrollView></ScrollView>:<ScrollView ref={gallery} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onLayout={()=>gallery.current?.scrollTo({x:index*width,animated:false})} onMomentumScrollEnd={e=>setPhoto(Math.max(0,Math.min(images.length-1,Math.round(e.nativeEvent.contentOffset.x/width))))} style={{flex:1}}>{images.map((uri,i)=><View key={uri+i} style={{width,flex:1,justifyContent:'center'}}><ProductImage uri={uri} preview={i!==index} style={{width:'100%',height:'100%'}}/></View>)}</ScrollView>}</View>
 <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',padding:12}}><Pressable accessibilityLabel="Previous photo" disabled={index===0} onPress={()=>move(index-1)} style={{padding:10,opacity:index===0?.3:1}}><Icon name="chevron-back" size={28} color="white"/></Pressable><Pressable accessibilityLabel={zoom?'Reset zoom':'Zoom image'} onPress={()=>Z(!zoom)} style={{padding:10}}><Icon name={zoom?'remove-circle-outline':'add-circle-outline'} size={28} color="white"/></Pressable><Pressable accessibilityLabel="Next photo" disabled={index===images.length-1} onPress={()=>move(index+1)} style={{padding:10,opacity:index===images.length-1?.3:1}}><Icon name="chevron-forward" size={28} color="white"/></Pressable></View>
 <ScrollView horizontal style={{flexGrow:0}} contentContainerStyle={{padding:10,gap:8}}>{images.map((uri,i)=><Pressable key={uri+i} accessibilityLabel={'Photo '+(i+1)} onPress={()=>move(i)} style={{borderWidth:2,borderColor:i===index?COLORS.red:'#444',borderRadius:8,overflow:'hidden'}}><ProductImage uri={uri} preview style={{width:58,height:58,backgroundColor:'white'}}/></Pressable>)}</ScrollView></SafeAreaView></Modal></>;
}

function Empty({icon,title,description,button,onPress}){
 return <View style={s.empty}><Icon name={icon} size={42} color={COLORS.muted}/><Text style={s.h2}>{title}</Text><Text style={[s.muted,{textAlign:'center'}]}>{description}</Text>{button&&<Action label={button} onPress={onPress}/>}</View>;
}
// MOBILE V2 — checkout UI. Only the server decides prices, stock, discounts and order status.
const CHECKOUT_ATTEMPT='ultra-mobile-checkout-attempt-v2';
const EMPTY_ADDRESS={name:'',phone:'',line1:'',line2:'',city:'',state:'',postal_code:'',country:'United States'};
const checkoutMoney=(n,currency='USD')=>{
 try{return new Intl.NumberFormat('en-US',{style:'currency',currency}).format(Number(n)/100);}
 catch{return currency+' '+(Number(n)/100).toFixed(2);}
};
const deliveryDate=value=>{
 if(!value)return '';
 const d=new Date(value);
 return Number.isNaN(d.getTime())?'':d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
};
const checkoutSource=Platform.OS==='ios'?'ios':Platform.OS==='android'?'android':'website';
const checkoutItems=photoCheckoutItems;
const checkoutError=e=>e?.decline_code==='insufficient_funds'?'Insufficient funds. Choose another card or payment method and try again.':e?.code==='processing_error'?'Your card could not be processed. Try another card or contact your bank if this continues.':String(e?.message||'Unable to complete this action. Please try again.').slice(0,300);
const stripeMethod=v=>['card','apple_pay','google_pay','Credit / Debit Card','Apple Pay','Google Pay'].includes(v);
const stripeEndpoint=()=>URL.replace(/\/$/,'')+'/functions/v1/stripe-checkout';
async function stripeReady(){try{const res=await fetch(stripeEndpoint(),{method:'GET'});return res.ok&&(await res.json()).ready===true;}catch{return false;}}
async function openStripeCheckout(orderId){
 const {data,error}=await db.auth.getSession();
 if(error||!data?.session?.access_token)throw new Error('Sign in to complete payment.');
 const res=await fetch(stripeEndpoint(),{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({order_id:orderId})});
 const result=await res.json().catch(()=>({}));
 if(!res.ok||!result.url)throw new Error(result.error||'Unable to start Stripe payment. Retry from My Orders.');
 const target=new globalThis.URL(result.url);
 if(target.protocol!=='https:'||target.hostname!=='checkout.stripe.com')throw new Error('Payment link could not be verified.');
 if(Platform.OS==='web')window.location.assign(target.href);else await Linking.openURL(target.href);
}
function StripePay({orderId,disabled=false}){
 const [busy,B]=useState(false),[error,E]=useState('');const lock=useRef(false);
 async function pay(){if(lock.current||disabled)return;lock.current=true;B(true);E('');try{await openStripeCheckout(orderId);}catch(e){E(checkoutError(e));}finally{lock.current=false;B(false);}}
 return <View style={{gap:8}}><Action label={busy?'Opening Stripe…':'Pay securely with Stripe'} icon="lock-closed-outline" disabled={busy||disabled} onPress={pay}/>{!!error&&<Text style={s.notice}>{error}</Text>}</View>;
}

const STRIPE_PUBLIC_KEY='pk_live_51O5T1yI7BQoDPlWMqID4O5bTpxTkGLwkRmbO6CqtIO0U4BqyYF632LJvAiUHGws3Oy4JfA9glJkEX2ffJygZB98S00rYWY3lAz';
let stripeJsPromise;
function stripeJs(){
 if(Platform.OS!=='web')return Promise.reject(new Error('Open Ultra Sneakers in your browser to use secure payment.'));
 if(window.Stripe)return Promise.resolve(window.Stripe(STRIPE_PUBLIC_KEY));
 if(!stripeJsPromise)stripeJsPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://js.stripe.com/endive/stripe.js';script.async=true;
  script.onload=()=>{try{resolve(window.Stripe(STRIPE_PUBLIC_KEY));}catch(e){stripeJsPromise=null;reject(e);}};
  script.onerror=()=>{stripeJsPromise=null;script.remove();reject(new Error('Secure payment form could not load. Please try again.'));};
  document.head.appendChild(script);
 });
 return stripeJsPromise;
}
async function walletRequest(action,params={}){
 const {data,error}=await db.auth.getSession();
 if(error||!data?.session?.access_token)throw new Error('Sign in to use your wallet.');
 const response=await fetch(URL.replace(/\/$/,'')+'/functions/v1/stripe-wallet',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({action,...params})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'Secure payment is temporarily unavailable.');
 return result;
}
const stripeAppearance={theme:'night',variables:{colorPrimary:'#ff9db4',colorBackground:'#14243b',colorText:'#f5f7fc',colorDanger:'#ff9db4',borderRadius:'12px',fontSizeBase:'16px'}};
const returnPaymentURL=()=>window.location.origin+'/?stripe_return=success';
const cardExpired=card=>{const now=new Date();return card.exp_year<now.getFullYear()||(card.exp_year===now.getFullYear()&&card.exp_month<now.getMonth()+1);};
function MaskedCard({card,selected,onPress}){
 return <Pressable accessibilityRole="radio" accessibilityState={{checked:!!selected,disabled:cardExpired(card)}} disabled={cardExpired(card)} onPress={onPress} style={[s.paymentOption,selected&&s.paymentSelected,cardExpired(card)&&{opacity:.6}]}>
  <Icon name={selected?'radio-button-on':'radio-button-off'} color={selected?COLORS.red:COLORS.muted}/><Icon name="card-outline" size={25} color={COLORS.red}/><View style={{flex:1}}><Text style={s.label}>{card.brand.toUpperCase()} •••• {card.last4}</Text><Text style={s.small}>{cardExpired(card)?'Expired':'Expires'} {String(card.exp_month).padStart(2,'0')}/{card.exp_year}</Text></View>
 </Pressable>;
}
function WalletPanel(){
 const [cards,C]=useState([]),[loading,L]=useState(true),[message,M]=useState(''),[setup,S]=useState(null),[busy,B]=useState(false),[ready,R]=useState(false);
 const root=useRef(null),elementsRef=useRef(null),stripeRef=useRef(null),lock=useRef(false);
 async function refresh(){try{L(true);const res=await walletRequest('list');C(res.cards||[]);}catch(e){M(checkoutError(e));}finally{L(false);}}
 useEffect(()=>{refresh();},[]);
 useEffect(()=>{if(!setup)return;let live=true,element;R(false);
  stripeJs().then(stripe=>{if(!live||!root.current)return;stripeRef.current=stripe;const elements=stripe.elements({clientSecret:setup,appearance:stripeAppearance});elementsRef.current=elements;element=elements.create('payment',{layout:'accordion',wallets:{applePay:'never',googlePay:'never'}});element.on('ready',()=>{if(live)R(true);});element.on('loaderror',()=>{if(live)M('Card form could not load.');});element.mount(root.current);}).catch(e=>{if(live)M(checkoutError(e));});
  return()=>{live=false;element?.destroy();elementsRef.current=null;};
 },[setup]);
 async function add(){if(lock.current)return;lock.current=true;B(true);M('');try{const res=await walletRequest('setup',{consent:true});S(res.client_secret);}catch(e){M(checkoutError(e));}finally{lock.current=false;B(false);}}
 async function save(){if(lock.current||!ready)return;lock.current=true;B(true);M('');try{const result=await stripeRef.current.confirmSetup({elements:elementsRef.current,confirmParams:{return_url:window.location.origin+'/?wallet_return=1'},redirect:'if_required'});if(result.error)throw result.error;if(result.setupIntent?.status!=='succeeded')throw new Error('Card verification is not finished.');S(null);M('Card saved securely.');await refresh();}catch(e){M(checkoutError(e));}finally{lock.current=false;B(false);}}
 async function remove(card){if(lock.current||!window.confirm('Remove this saved card ending in '+card.last4+'?'))return;lock.current=true;B(true);M('');try{await walletRequest('remove',{id:card.id});await refresh();}catch(e){M(checkoutError(e));}finally{lock.current=false;B(false);}}
 if(Platform.OS!=='web')return <Text style={s.muted}>Open Ultra Sneakers in your browser to manage saved cards.</Text>;
 return <View style={s.summary}><Text style={s.h2}>My wallet</Text><Text style={s.small}>{cards.length} of 5 saved cards</Text>{loading?<ActivityIndicator color={COLORS.red}/>:cards.length===0?<Text style={s.muted}>No saved cards yet.</Text>:cards.map(card=><View key={card.id} style={[s.paymentOption,{alignItems:'center'}]}><Icon name="card-outline" color={COLORS.red} size={25}/><View style={{flex:1}}><Text style={s.label}>{card.brand.toUpperCase()} •••• {card.last4}</Text><Text style={s.small}>{cardExpired(card)?'Expired':'Expires'} {String(card.exp_month).padStart(2,'0')}/{card.exp_year}</Text></View><Pressable disabled={busy} onPress={()=>remove(card)}><Text style={s.retryLink}>Remove</Text></Pressable></View>)}
 {setup?<><Text style={s.label}>Add a debit or credit card</Text>{React.createElement('div',{ref:root,style:{width:'100%',minHeight:150}})}<Action label={busy?'Verifying…':'Save card'} disabled={busy||!ready} onPress={save}/><Action secondary label="Cancel" disabled={busy} onPress={()=>S(null)}/></>:<><Text style={s.small}>By choosing Add card, you agree to save it securely with Stripe for future purchases you explicitly authorize. No purchase is charged now.</Text><Action label="Add card" icon="add-circle-outline" disabled={busy||loading||cards.length>=5} onPress={add}/></>}
 {!!message&&<Text style={s.notice}>{message}</Text>}<Action secondary label="Refresh wallet" disabled={busy||loading} onPress={refresh}/></View>;
}
function InlinePay({amount,currency='USD',disabled=false,onPay,showSaved=true,errorMessage=''}){
 const [cards,C]=useState([]),[selected,S]=useState(''),[ready,R]=useState(false),[wallets,W]=useState(false),[busy,B]=useState(false),[message,M]=useState(''),[version,V]=useState(0);
 const payRoot=useRef(null),expressRoot=useRef(null),stripeRef=useRef(null),elementsRef=useRef(null),lock=useRef(false),latest=useRef(null);
 latest.current={disabled,onPay,selected,ready};
 useEffect(()=>{let live=true;if(showSaved)walletRequest('list').then(x=>{if(live)C(x.cards||[]);}).catch(()=>{});return()=>{live=false;};},[showSaved]);
 useEffect(()=>{let live=true,payment,express;R(false);W(false);M('');
  stripeJs().then(stripe=>{if(!live||!payRoot.current||!expressRoot.current)return;stripeRef.current=stripe;
   const elements=stripe.elements({mode:'payment',amount,currency:currency.toLowerCase(),allowedPaymentMethodTypes:['card'],appearance:stripeAppearance});
   elementsRef.current=elements;payment=elements.create('payment',{layout:'accordion',wallets:{applePay:'never',googlePay:'never'}});
   express=elements.create('expressCheckout',{buttonHeight:48,buttonTheme:{applePay:'black',googlePay:'black'},paymentMethods:{applePay:'auto',googlePay:'auto',link:'never',paypal:'never',amazonPay:'never',klarna:'never'}});
   payment.on('ready',()=>{if(live)R(true);});payment.on('loaderror',()=>{if(live)M('Secure card form could not load.');});express.on('ready',e=>{if(live)W(!!(e.availablePaymentMethods?.applePay||e.availablePaymentMethods?.googlePay));});
   express.on('confirm',e=>{if(live)pay(e);});
   payment.mount(payRoot.current);express.mount(expressRoot.current);
  }).catch(e=>{if(live)M(checkoutError(e));});
  return()=>{live=false;payment?.destroy();express?.destroy();elementsRef.current=null;};
 },[amount,currency,version]);
 async function pay(event=null){
  if(lock.current||latest.current.disabled)return;
  const saved=event?null:latest.current.selected||null;
  const stripe=stripeRef.current,elements=elementsRef.current;
  if(!stripe||(!saved&&!elements))return;
  lock.current=true;B(true);M('');
  try{
   if(!saved){const submitted=await elements.submit();if(submitted.error)throw submitted.error;}
   const ok=await latest.current.onPay(async order=>{
    if(order.total_cents!==amount)throw new Error('Order total changed. Review the order before paying.');
    const result=await walletRequest('pay',{order_id:order.id,amount,saved_card:saved});
    const confirmed=saved?await stripe.confirmCardPayment(result.client_secret,{payment_method:saved}):await stripe.confirmPayment({elements,clientSecret:result.client_secret,confirmParams:{return_url:returnPaymentURL()},redirect:'if_required'});
    if(confirmed.error)throw confirmed.error;
    return confirmed.paymentIntent?.status;
   });
   if(ok!==true&&event?.paymentFailed)event.paymentFailed({reason:'fail'});
  }catch(e){M(checkoutError(e));if(event?.paymentFailed)event.paymentFailed({reason:'fail'});}
  finally{lock.current=false;B(false);}
 }
 if(Platform.OS!=='web')return null;
 return <View style={{gap:12}}><Text style={s.h2}>Pay securely</Text>
 <View style={{height:wallets?undefined:0,overflow:'hidden'}}>{React.createElement('div',{ref:expressRoot,style:{width:'100%',minHeight:48}})}</View>
 {cards.length>0&&<><Text style={s.label}>Saved cards</Text>{cards.map(card=><MaskedCard key={card.id} card={card} selected={selected===card.id} onPress={()=>S(card.id)}/>)}<Action secondary label="Use a different card" disabled={busy||disabled} onPress={()=>S('')}/></>}
 <View style={{display:selected?'none':'flex',gap:8}}><Text style={s.label}>Credit or debit card</Text>{React.createElement('div',{ref:payRoot,style:{width:'100%',minHeight:100}})}</View>
 {!ready&&!message&&<ActivityIndicator color={COLORS.red}/>}
 <Action label={busy||disabled?'Processing…':'Order and Pay · '+checkoutMoney(amount,currency)} icon="lock-closed-outline" disabled={disabled||busy||(!selected&&!ready)} onPress={()=>pay()}/>
 {!!(message||errorMessage)&&<><Text accessibilityLiveRegion="assertive" style={s.notice}>{message||errorMessage}</Text>{!ready&&<Action secondary label="Reload secure form" onPress={()=>V(v=>v+1)}/>}</>}<Text style={s.small}>Payments are authorized by you and securely processed by Stripe. Apple Pay and Google Pay appear on compatible devices.</Text></View>;
}
async function verifiedPayment(order){
 for(let i=0;i<5;i++){
  const {data}=await db.from('orders').select('id,payment_status,payment_method,status').eq('id',order.id).maybeSingle();
  if(data?.payment_status==='paid')return {...order,...data};
  await new Promise(resolve=>setTimeout(resolve,900));
 }
 return order;
}
function DirectOrderPay({order}){
 const [opened,O]=useState(false),[message,M]=useState(''),[done,D]=useState(false);
 if(done)return <Text style={s.notice}>{message}</Text>;
 if(!opened)return <Action label="Complete payment" icon="lock-closed-outline" onPress={()=>O(true)}/>;
 return <><InlinePay amount={order.total_cents} onPay={async confirm=>{M('');try{const status=await confirm(order);if(status!=='succeeded'&&status!=='processing')throw new Error('Payment was not completed. Try another payment method.');M(status==='succeeded'?'Payment approved by Stripe. Updating your order.':'Payment processing. Do not pay again.');D(true);return true;}catch(e){M(checkoutError(e));return false;}}}/>{!!message&&<Text style={s.notice}>{message}</Text>}</>;
}

const couponValue=v=>v.trim().toUpperCase()||null;
const validQuote=q=>!!q&&typeof q.quote_key==='string'&&/^[0-9a-f]{32}$/.test(q.quote_key)&&Array.isArray(q.items)&&q.items.length>0&&['subtotal_cents','shipping_cents','discount_cents','tax_cents','total_cents'].every(k=>Number.isSafeInteger(q[k])&&q[k]>=0);
const validReceipt=o=>!!o&&typeof o.id==='string'&&o.is_test===false&&Number.isSafeInteger(o.total_cents)&&o.total_cents>=0;

function CheckoutField({label,value,onChange,placeholder,keyboardType='default',autoCapitalize='words',maxLength=120,autoComplete,disabled=false}){
 return <View style={s.formField}>
  <Text style={s.label}>{label}</Text>
  <TextInput accessibilityLabel={label} style={[s.input,disabled&&s.fieldDisabled]} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={COLORS.muted} keyboardType={keyboardType} autoCapitalize={autoCapitalize} autoComplete={autoComplete} maxLength={maxLength} editable={!disabled} autoCorrect={false}/>
 </View>;
}
const ADDRESS_KEYS=['line1','line2','city','state','postal_code','country'];
const LEGACY_ADDRESS={'line1':'Street address','line2':'Apartment / Unit','city':'City','state':'State','postal_code':'ZIP code','country':'Country'};
const addressOnly=a=>Object.fromEntries(ADDRESS_KEYS.map(k=>[k,String(a?.[k]??(k==='country'?'United States':'')).trim()]));
const usAddress=a=>['US','USA','UNITED STATES','UNITED STATES OF AMERICA'].includes(String(a?.country||'').trim().toUpperCase());
const completeAddress=a=>!!(a?.line1?.trim()&&a?.city?.trim()&&a?.country?.trim()&&(!usAddress(a)||(a?.state?.trim()&&/^\d{5}(-\d{4})?$/.test(a?.postal_code?.trim()||''))));
const sameAddress=(a,b)=>ADDRESS_KEYS.every(k=>String(a?.[k]||'').trim().toLowerCase()===String(b?.[k]||'').trim().toLowerCase());
function legacyAddress(meta){const p=meta?.store_profile||{};return addressOnly(Object.fromEntries(ADDRESS_KEYS.map(k=>[k,p[LEGACY_ADDRESS[k]]])));}
function savedAddresses(meta){
 const legacy=legacyAddress(meta);
 const rows=Array.isArray(meta?.store_addresses)?meta.store_addresses.map(addressOnly).filter(completeAddress):[];
 if(completeAddress(legacy)&&!rows.some(a=>sameAddress(a,legacy)))rows.unshift(legacy);
 return rows.slice(0,5);
}
function profileAddress(meta){const p=meta?.store_profile||{},legacy=legacyAddress(meta);return {...EMPTY_ADDRESS,...(savedAddresses(meta)[0]||legacy),name:String(p['Full name']||''),phone:String(p['Phone number']||'')};}
async function persistDefaultAddress(a,extra={}){
 if(!completeAddress(a))throw Error('Confirm a complete address and ZIP code.');
 const {data,error}=await db.auth.getUser();if(error)throw error;
 const meta=data.user.user_metadata||{},current=savedAddresses(meta),clean=addressOnly(a),next=[clean,...current.filter(x=>!sameAddress(x,clean))].slice(0,5);
 const legacy=Object.fromEntries(ADDRESS_KEYS.map(k=>[LEGACY_ADDRESS[k],clean[k]]));
 const merged={...meta.store_profile,...extra,...legacy};
 const upd=await db.auth.updateUser({data:{store_profile:merged,store_addresses:next}});if(upd.error)throw upd.error;
 return {next,merged};
}
function AddressCard({address,compact=false}){
 return <View style={{borderWidth:1,borderColor:COLORS.line,borderRadius:14,padding:compact?11:15,backgroundColor:COLORS.card,gap:5}}>
  <View style={{flexDirection:'row',gap:9,alignItems:'center'}}><Icon name="location-outline" size={20} color={COLORS.red}/><Text style={{fontSize:16,fontWeight:'800',color:COLORS.text,flex:1}}>{address.line1}</Text></View>
  {!!address.line2&&<Text style={s.muted}>{address.line2}</Text>}<Text style={s.muted}>{[address.city,address.state,address.postal_code].filter(Boolean).join(', ')}</Text><Text style={s.small}>{address.country}</Text>
 </View>;
}
function AddressEditor({address,onChange,onSelect,disabled,token}){
 const [query,Q]=useState(''),[matches,M]=useState([]),[busy,B]=useState(false),[message,N]=useState(''),[source,S]=useState(''),[selected,SEL]=useState(false),[auto,AU]=useState(true);
 useEffect(()=>{
  const q=query.trim();M([]);N('');S('');B(false);
  if(disabled||!auto||selected||!usAddress(address)||q.length<8||!/^\d/.test(q)||!token)return;
  if(Platform.OS!=='web'){N('Online search is available on the web app.');return;}
  const controller=new AbortController();let live=true;const timer=setTimeout(async()=>{
   B(true);try{
    const res=await fetch('/api/address-search',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({query:q}),signal:controller.signal});
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'Address search unavailable.');
    if(live){M(Array.isArray(data.matches)?data.matches:[]);S(data.source||'');N(data.needsLocality?'Include the city and state or ZIP code to find a matching address.':!data.matches?.length?'No matching address yet. Try adding the city, state or ZIP, or enter it manually.':'');}
   }catch(e){if(live&&!controller.signal.aborted)N('Search unavailable. You can enter and confirm your address manually.');}finally{if(live)B(false);}
  },850);
  return()=>{live=false;clearTimeout(timer);controller.abort();};
 },[query,auto,selected,disabled,address.country,token]);
 function choose(a){onSelect(addressOnly({...a,line2:address.line2||''}));SEL(true);M([]);Q(a.label||a.line1);N('Review the suggested address, including any apartment or unit, before confirming.');}
 return <View style={{gap:11}}><CheckoutField label="Country" value={address.country} onChange={v=>onChange('country',v)} disabled={disabled}/>
 {usAddress(address)&&<View style={{gap:8,padding:13,borderRadius:15,borderWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.field}}>
  <View style={{flexDirection:'row',gap:8,alignItems:'center'}}><Icon name="search-outline" color={COLORS.red}/><Text style={[s.label,{flex:1}]}>Search US addresses</Text></View>
  <Text style={s.small}>Enter a house number, street and city or ZIP. Search uses an external address service. Apartment details can be added below.</Text>
  <CheckoutField label="Find an address" placeholder="123 Main St, City, ST or ZIP" value={query} onChange={v=>{SEL(false);Q(v);}} disabled={disabled||!auto} maxLength={200} autoComplete="off"/>
  {busy&&<ActivityIndicator color={COLORS.red}/>}
  {matches.map((a,i)=><Pressable key={a.label||i} accessibilityRole="button" onPress={()=>choose(a)} style={{padding:12,backgroundColor:COLORS.solid,borderRadius:10,borderWidth:1,borderColor:COLORS.line,flexDirection:'row',alignItems:'center',gap:9}}><Icon name="location-outline" size={19} color={COLORS.red}/><View style={{flex:1}}><Text style={{fontWeight:'700',color:COLORS.text}}>{a.line1}</Text><Text style={s.small}>{[a.city,a.state,a.postal_code].filter(Boolean).join(', ')}</Text></View><Icon name="chevron-forward" size={16}/></Pressable>)}
  {!!message&&<Text style={s.small}>{message}</Text>}{!!source&&<Text style={s.small}>Address data: {source}. A match is not a guarantee of postal delivery.</Text>}
  <Pressable accessibilityRole="button" onPress={()=>{AU(!auto);SEL(false);}} disabled={disabled}><Text style={s.red}>{auto?'Enter manually without online search':'Enable address suggestions'}</Text></Pressable>
 </View>}
 <CheckoutField label="Street address" value={address.line1} onChange={v=>onChange('line1',v)} placeholder="Street and house number" maxLength={200} autoComplete="street-address" disabled={disabled}/>
 <CheckoutField label="Apartment / unit (optional)" value={address.line2} onChange={v=>onChange('line2',v)} placeholder="Apartment, suite, unit" maxLength={200} disabled={disabled}/>
 <CheckoutField label="City" value={address.city} onChange={v=>onChange('city',v)} disabled={disabled}/>
 <View style={s.formRow}><View style={{flex:1,minWidth:0}}><CheckoutField label="State / region" value={address.state} onChange={v=>onChange('state',v)} disabled={disabled}/></View><View style={{flex:1,minWidth:0}}><CheckoutField label="ZIP / postal code" value={address.postal_code} onChange={v=>onChange('postal_code',v)} autoComplete="postal-code" maxLength={30} disabled={disabled}/></View></View>
 {!!address.postal_code&&usAddress(address)&&!/^\d{5}(-\d{4})?$/.test(address.postal_code.trim())&&<Text style={s.warning}>Enter a valid US ZIP format (5 digits or ZIP+4).</Text>}
 {completeAddress(address)&&<><Text style={s.label}>Is this your correct delivery address?</Text><AddressCard address={address}/></>}
 </View>;
}

function MoneyRow({label,value,currency='USD',discount=false,total=false}){
 return <View style={s.sectionRow}><Text style={total?s.h2:s.muted}>{label}</Text><Text style={[total?s.detailPrice:s.moneyValue,discount&&value>0&&{color:COLORS.green}]}>{discount&&value>0?'−':''}{checkoutMoney(value,currency)}</Text></View>;
}
function StorePolicyContent({kind}){
 const policy=STORE_POLICIES[kind]||STORE_POLICIES.terms;
 return <View style={{gap:14}}><Text style={s.h2}>{policy.title}</Text><Text style={s.small}>{policy.subtitle} · Effective {POLICY_DATE}</Text>{policy.sections.map(([title,body])=><View key={title} style={{gap:5}}><Text accessibilityRole="header" style={s.label}>{title}</Text><Text style={s.muted}>{body}</Text></View>)}</View>;
}
function StorePolicyLinks({context='browse'}){
 const [policy,P]=useState('');
 const links=[['terms','Terms & Conditions'],['returns','Returns & Refunds'],['privacy','Privacy Policy']];
 const close=()=>P('');
 return <View style={{gap:7}}>{context==='register'&&<Text style={s.small}>By creating an account, you agree to the Terms & Conditions. Please review our Privacy Policy.</Text>}{context==='checkout'&&<Text style={s.small}>Review our purchase and return terms before placing your order.</Text>}<View style={{flexDirection:'row',flexWrap:'wrap',gap:8,alignItems:'center'}}>{links.map(([key,label])=><Pressable accessibilityRole="button" key={key} onPress={()=>P(key)} style={{paddingVertical:8,paddingHorizontal:4}}><Text style={{color:COLORS.red,fontSize:12,fontWeight:'700',textDecorationLine:'underline'}}>{label}</Text></Pressable>)}</View><Modal visible={!!policy} animationType="fade" transparent onRequestClose={close}><View style={{flex:1,backgroundColor:'#030b18bf',justifyContent:'center',alignItems:'center',padding:12}}><View accessibilityViewIsModal style={[s.summary,{width:'100%',maxWidth:620,maxHeight:'90%',backgroundColor:COLORS.field,padding:16,gap:10}]}><View style={s.sectionRow}><Text style={s.small}>ULTRA SNEAKERS · STORE POLICIES</Text><Pressable accessibilityRole="button" accessibilityLabel="Close store policy" onPress={close} style={{padding:9}}><Icon name="close" size={24}/></Pressable></View><ScrollView style={{flexShrink:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom:12}}><StorePolicyContent kind={policy}/></ScrollView><Action label="Close" secondary onPress={close}/></View></View></Modal></View>;
}
function CheckoutScreen({session,cart,config,configBusy,configError,refreshConfig,goBack,goOrders,onPlaced,onSubmitBusy,directPurchase=null}){
 const uid=session?.user?.id;
 const retryKey=uid?CHECKOUT_ATTEMPT+':'+URL+':'+uid:null;
 const [form,setForm]=useState(()=>profileAddress(session.user.user_metadata));
 const [addressEditing,setAddressEditing]=useState(()=>!completeAddress(profileAddress(session.user.user_metadata)));
 const [addressConfirmed,setAddressConfirmed]=useState(()=>completeAddress(profileAddress(session.user.user_metadata)));
 const [savingDelivery,setSavingDelivery]=useState(false),[deliveryNotice,setDeliveryNotice]=useState('');
 async function saveDelivery(){if(savingDelivery||!addressConfirmed)return;setSavingDelivery(true);setDeliveryNotice('');try{await persistDefaultAddress(form,{'Full name':form.name.trim(),'Phone number':form.phone.trim()});setDeliveryNotice('Delivery information saved for future orders.');}catch(e){setDeliveryNotice(e.message||'Unable to save delivery information.');}finally{setSavingDelivery(false);}}
 const [stripeAvailable,setStripeAvailable]=useState(null);
 useEffect(()=>{let live=true;stripeReady().then(v=>{if(live)setStripeAvailable(v);});return()=>{live=false;};},[]);
 const [coupon,setCoupon]=useState('');
 const [method,setMethod]=useState('');
 const [quote,setQuote]=useState(null);
 const [reviewBusy,setReviewBusy]=useState(false);
 const [submitBusy,setSubmitBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [receipt,setReceipt]=useState(null),[paymentSubmitted,setPaymentSubmitted]=useState(false),[stripeApproval,setStripeApproval]=useState(''),[retryOrder,setRetryOrder]=useState(null);
 const [receiptCurrency,setReceiptCurrency]=useState('USD');
 const [pending,setPending]=useState(null);
 const [retryReady,setRetryReady]=useState(false);
 const [retryError,setRetryError]=useState('');
 const alive=useRef(true),reviewLock=useRef(false),submitLock=useRef(false),reviewRun=useRef(0),autoReviewKey=useRef(null);
 const methods=Array.isArray(config?.payment_methods)?config.payment_methods.filter(m=>typeof m?.code==='string'&&typeof m?.name==='string'):[];
 const selectedMethod=methods.find(m=>m.code===method);
 const items=useMemo(()=>checkoutItems(cart),[cart]);
 const currentCartKey=JSON.stringify(items);
 const formDisabled=reviewBusy||submitBusy||savingDelivery;
 const formLocked=formDisabled||!!retryOrder;
 useEffect(()=>{if(!receipt||!paymentSubmitted||receipt.payment_status==='paid')return;let active=true;let timer;let attempts=0;async function sync(){try{const {data}=await db.from('orders').select('id,payment_status,payment_method,status').eq('id',receipt.id).maybeSingle();if(!active)return;if(data?.payment_status==='paid'){setReceipt(old=>old?.id===receipt.id?{...old,...data}:old);return;}}catch{}if(active&&++attempts<20)timer=setTimeout(sync,1500);}sync();return()=>{active=false;clearTimeout(timer);};},[receipt?.id,receipt?.payment_status,paymentSubmitted]);

 function normalizeAttempt(raw){
  if(!raw)return null;
  const a=JSON.parse(raw);
  if(!a||typeof a.requestId!=='string'||!/^[0-9a-f-]{36}$/i.test(a.requestId)||typeof a.fingerprint!=='string'||!/^[0-9a-f]{64}$/.test(a.fingerprint)||typeof a.quoteKey!=='string'||!/^[0-9a-f]{32}$/.test(a.quoteKey)||typeof a.method!=='string')throw new Error('Retry information is unavailable. Check My Orders before starting a new purchase.');
  return a;
 }
 async function readRetry(){
  if(!retryKey)return;
  setRetryReady(false);setRetryError('');
  try{
   const a=normalizeAttempt(await AsyncStorage.getItem(retryKey));
   if(!alive.current)return;
   setPending(a);
   if(a)setMethod(a.method);
   setRetryReady(true);
  }catch(e){if(alive.current)setRetryError(checkoutError(e));}
 }
 useEffect(()=>{
  alive.current=true;
  readRetry();
  return()=>{alive.current=false;reviewRun.current++;};
 },[retryKey]);

 useEffect(()=>{
  if(!method&&!pending&&retryReady){const first=methods.find(m=>stripeMethod(m.code)&&stripeAvailable===true)||(stripeAvailable===false?methods.find(m=>!stripeMethod(m.code)):null);if(first)setMethod(first.code);}
 },[config,method,pending,retryReady,stripeAvailable]);

 useEffect(()=>{
  autoReviewKey.current=null;setQuote(null);
  reviewRun.current++;
 },[currentCartKey]);

 function invalidate(){autoReviewKey.current=null;setQuote(null);setMessage('');reviewRun.current++;}
 function edit(key,value){
  if(formLocked)return;
  setForm(old=>({...old,[key]:value}));if(ADDRESS_KEYS.includes(key))setAddressConfirmed(false);invalidate();
 }
 function chooseMethod(value){
  if(formLocked)return;
  setMethod(value);invalidate();
 }
 function editCoupon(value){
  if(formLocked)return;
  setCoupon(value.toUpperCase());invalidate();
 }
 function detailsPayload(quoteKey,allowPrevious=false){
  if(!uid||!session?.user?.email)throw new Error('Sign in with your verified email to continue.');
  if(items.length<1||items.length>50||items.reduce((sum,l)=>sum+l.quantity,0)>100||items.some(l=>!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>99))throw new Error('Adjust your cart to 1–50 item lines and at most 100 units.');
  const f=Object.fromEntries(Object.entries(form).map(([k,v])=>[k,v.trim()]));
  if(!f.name||f.phone.length<5)throw new Error('Enter your full name and phone number.');
  if(!f.line1||!f.city||!f.country)throw new Error('Complete your shipping address.');
  if(!addressConfirmed)throw new Error('Review and confirm your shipping address first.');
  if(['US','USA','UNITED STATES','UNITED STATES OF AMERICA'].includes(f.country.toUpperCase())&&(!f.state||!f.postal_code))throw new Error('State and ZIP code are required for US delivery.');
  if(!method||(!allowPrevious&&!selectedMethod))throw new Error('Select an available payment method.');
  if(!allowPrevious&&stripeMethod(method)&&stripeAvailable!==true)throw new Error('Secure online payment is unavailable. Choose an available manual method or return later.');
  const code=couponValue(coupon);
  if(code&&!/^[A-Z0-9_-]{3,40}$/.test(code))throw new Error('Enter a valid coupon code.');
  return {
   p_items:items,
   p_customer_name:f.name,
   p_customer_phone:f.phone,
   p_shipping_address:{line1:f.line1,line2:f.line2||null,city:f.city,state:f.state||null,postal_code:f.postal_code||null,country:f.country},
   p_payment_method:method,
   p_source:checkoutSource,
   p_expected_quote_key:quoteKey,
   p_coupon_code:code
  };
 }
 async function review(){
  if(reviewLock.current||submitLock.current||!db||!retryReady||pending||!config||config.maintenance_mode)return;
  let payload;
  try{payload=detailsPayload(null);}catch(e){setMessage(checkoutError(e));return;}
  reviewLock.current=true;
  const run=++reviewRun.current;
  setReviewBusy(true);setMessage('');setQuote(null);
  try{
   const {data,error}=await db.rpc('preview_customer_checkout_with_tax',{p_items:payload.p_items,p_coupon_code:payload.p_coupon_code,p_shipping_address:payload.p_shipping_address});
   if(error)throw error;
   if(!validQuote(data))throw new Error('The store returned an invalid checkout review.');
   if(alive.current&&run===reviewRun.current)setQuote({...data,reviewPayload:{...payload,p_expected_quote_key:data.quote_key}});
  }catch(e){if(alive.current&&run===reviewRun.current)setMessage(checkoutError(e));}
  finally{reviewLock.current=false;if(alive.current)setReviewBusy(false);}
 }
 // Automatically calculate the final payable amount as delivery, coupon or method changes.
 useEffect(()=>{
  if(receipt||pending||!retryReady||!config?.checkout_enabled||configBusy||config.maintenance_mode||formDisabled||quote)return;
  let payload;
  try{payload=detailsPayload(null);}catch{return;}
  const key=JSON.stringify(payload);
  if(autoReviewKey.current===key)return;
  const timer=setTimeout(()=>{if(!alive.current||reviewLock.current||submitLock.current)return;autoReviewKey.current=key;review();},450);
  return()=>clearTimeout(timer);
 },[receipt,pending,retryReady,config,configBusy,formDisabled,quote,method,stripeAvailable,form,addressConfirmed,coupon,currentCartKey]);
 async function submit(retry=false,confirm=null){
  if(submitLock.current||reviewLock.current||!db||!retryReady||!uid||receipt)return false;
  if(retryOrder&&confirm){
   if(!config?.checkout_enabled||config.maintenance_mode||configBusy)return false;
   submitLock.current=true;onSubmitBusy(true);setSubmitBusy(true);setMessage('');
   try{
    const status=await confirm(retryOrder);
    if(status!=='succeeded'&&status!=='processing')throw new Error('Payment was not completed. Try another payment method.');
    if(!alive.current)return false;
    setStripeApproval(status);setPaymentSubmitted(true);setReceipt(retryOrder);setRetryOrder(null);setQuote(null);
    try{if(await onPlaced(uid)){await AsyncStorage.removeItem(retryKey);if(alive.current)setPending(null);}}catch{}
    return true;
   }catch(e){if(alive.current)setMessage(checkoutError(e));return false;}
   finally{submitLock.current=false;onSubmitBusy(false);if(alive.current)setSubmitBusy(false);}
  }
  if(!retry&&(!quote||!config?.checkout_enabled||config.maintenance_mode||configBusy||pending))return false;
  if(retry&&!pending)return false;
  let payload;
  try{
   payload=detailsPayload(retry?pending.quoteKey:quote.quote_key,retry);
   if(!retry&&JSON.stringify(payload)!==JSON.stringify(quote.reviewPayload))throw new Error('Your information changed. Review the order again.');
  }catch(e){setMessage(checkoutError(e));return false;}
  submitLock.current=true;onSubmitBusy(true);setSubmitBusy(true);setMessage('');
  let attempt=null,hadPrevious=false,rpcStarted=false,receivedOrder=false;
  try{
   const fingerprint=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,JSON.stringify(payload));
   attempt=normalizeAttempt(await AsyncStorage.getItem(retryKey));
   hadPrevious=!!attempt;
   if(attempt){
    if(attempt.fingerprint!==fingerprint||attempt.quoteKey!==payload.p_expected_quote_key||attempt.method!==payload.p_payment_method)throw new Error('Previous details do not match. Re-enter the same delivery details, coupon, payment method and cart; or check My Orders before discarding the retry ID.');
   }else{
    if(retry)throw new Error('No previous request is saved. Check My Orders.');
    if(!config?.checkout_enabled||config.maintenance_mode)throw new Error('Checkout is not open yet.');
    attempt={requestId:Crypto.randomUUID(),fingerprint,quoteKey:payload.p_expected_quote_key,method:payload.p_payment_method,currency:quote.currency||config.currency||'USD'};
    // Persist the retry ID BEFORE the first network submission. No raw address or phone is saved here.
    await AsyncStorage.setItem(retryKey,JSON.stringify(attempt));
   }
   if(!alive.current)return false;
   setPending(attempt);
   const {data:authData,error:authError}=await db.auth.getSession();
   if(authError||authData?.session?.user?.id!==uid)throw new Error('Your sign-in changed. Open checkout again.');
   if(!alive.current)return false;
   rpcStarted=true;
   const response=await db.rpc('submit_customer_checkout',{...payload,p_request_id:attempt.requestId});
   if(response.error){
    const err=response.error;
    // SQL application errors mean this transaction was rolled back, but an earlier
    // ambiguous attempt must still be preserved and resolved through My Orders.
    const rolledBack=typeof err.code==='string'&&(/^(P0001|42501|22[A-Z0-9]{3}|23[A-Z0-9]{3}|40[A-Z0-9]{3})$/).test(err.code);
    if(!hadPrevious&&rolledBack){
     await AsyncStorage.removeItem(retryKey);
     attempt=null;
     if(alive.current){setPending(null);setQuote(null);}
    }
    throw err;
   }
   if(!validReceipt(response.data))throw new Error('Order status could not be verified. Check My Orders or retry the same submission.');
   receivedOrder=true;
   if(!alive.current)return false;
   let finalReceipt=response.data,paymentError='',paymentSent=false;
   if(confirm&&stripeMethod(response.data.payment_method||attempt.method)&&response.data.payment_status==='unpaid'){
    try{const status=await confirm(response.data);if(status!=='succeeded'&&status!=='processing')throw new Error('Payment was not completed. Try another payment method.');paymentSent=true;if(alive.current){setStripeApproval(status);setPaymentSubmitted(true);}}
    catch(e){if(alive.current){setRetryOrder(response.data);setReceiptCurrency(attempt.currency||config?.currency||'USD');setMessage(checkoutError(e));}return false;}
   }
   if(!alive.current)return false;
   setReceipt(finalReceipt);setReceiptCurrency(attempt.currency||config?.currency||'USD');
   setQuote(null);
   // Never clear the cart until the server returns an actual LIVE order owned by this account.
   try{
    const bagSaved=await onPlaced(uid);
    if(bagSaved){
     await AsyncStorage.removeItem(retryKey);
     if(alive.current)setPending(null);
    }else if(alive.current)setMessage('Your order was placed. If the cart reappears after restarting, check My Orders before purchasing again.');
   }catch(e){
    if(alive.current)setMessage('Your order is saved. Check My Orders before starting another purchase.');
   }
   // Continue directly to Stripe, using the server-created order and its approved total.
   if(confirm){return !paymentError;}
   if(alive.current&&stripeMethod(response.data.payment_method||attempt.method)&&response.data.payment_status==='unpaid'){
    if(Platform.OS==='web'){setMessage('Complete this same saved order below.');}
    else{try{await openStripeCheckout(response.data.id);}catch(e){if(alive.current)setMessage(checkoutError(e));}}
   }
  }catch(e){
   if(alive.current){
    if(attempt)setPending(attempt);
    setMessage(receivedOrder?'Order placed. Check My Orders before starting another purchase.':checkoutError(e)+(rpcStarted&&attempt?' Check My Orders or retry the exact same order.':''));
   }
   return false;
  }finally{
   submitLock.current=false;
   onSubmitBusy(false);
   if(alive.current)setSubmitBusy(false);
  }
 }
 function discardRetry(){
  const title='Discard saved retry ID?';
  const warning='If the previous order was created, a new submission could create another order. Only continue after checking My Orders with the store. This does not cancel an existing order.';
  const discard=async()=>{
   if(submitLock.current||!alive.current)return;
   try{await AsyncStorage.removeItem(retryKey);if(alive.current){setPending(null);setRetryReady(true);setRetryError('');invalidate();}}
   catch(e){if(alive.current)setMessage(checkoutError(e));}
  };
  if(Platform.OS==='web'){
   if(typeof window!=='undefined'&&window.confirm(title+'\n\n'+warning))discard();
  }else Alert.alert(title,warning,[
   {text:'Keep retry ID',style:'cancel'},
   {text:'Discard retry ID',style:'destructive',onPress:discard}
  ]);
 }
 if(receipt&&stripeMethod(receipt.payment_method||method)&&receipt.payment_status==='unpaid'&&submitBusy&&!paymentSubmitted)return <View style={s.checkoutStack}>
  <View style={[s.summary,s.receiptCard]}><ActivityIndicator size="large" color={COLORS.red}/><Text style={s.h1}>Opening secure payment…</Text><Text style={s.detailPrice}>{checkoutMoney(receipt.total_cents,receiptCurrency)}</Text><Text style={s.muted}>Please wait while we connect to Stripe. You will authorize your payment there.</Text></View>
 </View>;
 if(receipt)return <View style={s.checkoutStack}>
  <View style={[s.summary,s.receiptCard]}>
   <Icon name={stripeMethod(receipt.payment_method||method)&&receipt.payment_status!=='paid'&&stripeApproval!=='succeeded'?'time-outline':'checkmark-circle'} size={58} color={stripeMethod(receipt.payment_method||method)&&receipt.payment_status!=='paid'&&stripeApproval!=='succeeded'?COLORS.amber:COLORS.green}/>
   <Text style={s.h1}>{receipt.payment_status==='paid'?'Payment confirmed':stripeMethod(receipt.payment_method||method)?(stripeApproval==='succeeded'?'Payment approved':paymentSubmitted?'Payment processing':'Payment not completed'):'Order received'}</Text>
   <Text style={s.muted}>{receipt.payment_status==='paid'?'Your payment has been verified.':stripeMethod(receipt.payment_method||method)?(stripeApproval==='succeeded'?'Stripe approved your payment. Your order is being updated.':paymentSubmitted?'Your payment is processing. Do not pay again.':'Your order is saved. Retry the same order below if payment did not complete.'):'Your order has been submitted to Ultra Sneakers.'}</Text>
   <Text style={s.orderNumber}>{receipt.order_number||receipt.id}</Text>
   <Text style={s.detailPrice}>{checkoutMoney(receipt.total_cents,receiptCurrency)}</Text>
   <View style={s.receiptStatus}><Text style={s.label}>{String(receipt.status||'pending').replaceAll('_',' ').toUpperCase()}</Text><Text style={s.label}>{stripeApproval==='succeeded'&&receipt.payment_status!=='paid'?'STRIPE APPROVED':paymentSubmitted&&receipt.payment_status!=='paid'?'PROCESSING':String(receipt.payment_status||'unpaid').toUpperCase()}</Text></View>
   <Text style={s.muted}>Payment: {receipt.payment_method||'Contact the store'}</Text>
   {!!deliveryDate(receipt.estimated_delivery_at)&&<Text style={s.muted}>Estimated delivery: {deliveryDate(receipt.estimated_delivery_at)}</Text>}
   {receipt.payment_status==='paid'?null:stripeMethod(receipt.payment_method||method)?<><Text style={s.notice}>Payment is confirmed only after Stripe verifies it.</Text>{receipt.payment_status==='unpaid'&&!paymentSubmitted&&(Platform.OS==='web'?<DirectOrderPay order={receipt}/>:<StripePay orderId={receipt.id} disabled={submitBusy}/>)}</>:<Text style={s.notice}>No automatic payment was taken. The store will confirm payment before processing.</Text>}
   <Action label="View My Orders" disabled={submitBusy} onPress={goOrders}/>
  </View>{!!message&&<Text style={s.notice}>{message}</Text>}
 </View>;
 return <View style={s.checkoutStack}>
  <Pressable onPress={goBack} disabled={submitBusy} style={s.back}><Icon name="chevron-back" size={20}/><Text style={s.muted}>{directPurchase?'Back to product':'Back to shopping cart'}</Text></Pressable>
  <Text style={s.h1}>Checkout</Text>
  <View style={s.checkoutProgress}><View style={s.progressDot}/><Text style={s.label}>Delivery & payment</Text><View style={s.progressLine}/><Text style={[s.small,quote&&{color:COLORS.green}]}>Review</Text></View>
  <View style={s.summary}><View style={s.sectionRow}><Text style={s.h2}>Your account</Text><Icon name="shield-checkmark-outline" color={COLORS.green}/></View><Text style={s.muted}>{session?.user?.email}</Text><Text style={s.small}>{cart.reduce((n,l)=>n+l.quantity,0)} item(s) in this order</Text></View>
  {directPurchase&&<View style={s.summary}><Text style={s.h2}>Buy Now selection</Text>{safePhotoUrl(directPurchase.selectedPhotoUrl)&&<View style={s.photoChoicePreview}><ProductImage uri={directPurchase.selectedPhotoUrl} style={s.photoChoiceThumbnail} preview/><Text style={s.small}>Selected photo</Text></View>}<Text style={s.productName}>{directPurchase.productName}</Text><Text style={s.muted}>{[directPurchase.requestedSizeGroup?null:directPurchase.gender,directPurchase.color,formatRequestedSize(directPurchase.sizeLabel,directPurchase.requestedSizeGroup)].filter(Boolean).join(' · ')}</Text><Text style={s.small}>{directPurchase.quantity} × {directPurchase.kind==='preorder'?'Pre-order':'In stock'} · Your saved cart is unchanged.</Text></View>}
  {configBusy&&!config&&<View style={s.checkoutLoading}><ActivityIndicator color={COLORS.red}/><Text style={s.muted}>Loading store settings…</Text></View>}
  {!!configError&&<View style={s.summary}><Text style={s.notice}>{configError}</Text><Action secondary label="Reload checkout settings" disabled={configBusy||formDisabled} onPress={refreshConfig}/></View>}
  {!!config&&config.maintenance_mode&&<Text style={s.notice}>{config.maintenance_message||'The store is under maintenance.'}</Text>}
  {!!config&&!config.checkout_enabled&&!config.maintenance_mode&&<View style={s.checkoutNotice}><Icon name="lock-closed-outline" size={22} color={COLORS.amber}/><View style={{flex:1}}><Text style={s.label}>Checkout is not open yet</Text><Text style={s.small}>You can review your order and coupon. Placing a real order is disabled by the store.</Text><Pressable disabled={configBusy||formDisabled} onPress={refreshConfig}><Text style={s.retryLink}>Refresh availability</Text></Pressable></View></View>}
  {!retryReady&&!retryError&&<ActivityIndicator color={COLORS.red}/>}
  {!!retryError&&<View style={s.summary}><Text style={s.notice}>{retryError}</Text><Action secondary label="Retry loading previous request" onPress={readRetry}/><Action secondary label="Check My Orders" onPress={goOrders}/><Action secondary label="Discard saved retry ID" onPress={discardRetry}/></View>}
  {!!pending&&!retryOrder&&<View style={s.summary}><Text style={s.h2}>Previous checkout request</Text><Text style={s.notice}>The outcome of an earlier checkout may be unknown. Check My Orders. To retry safely, use the exact same cart, delivery details, coupon and payment method.</Text><Action secondary label="Check My Orders" disabled={formDisabled} onPress={goOrders}/><Action secondary label="Discard saved retry ID" disabled={formDisabled} onPress={discardRetry}/></View>}
  <View style={s.summary}>
   <View style={s.sectionRow}><Text style={s.h2}>Delivery information</Text><Icon name="location-outline" color={COLORS.muted}/></View>
   <CheckoutField label="Full name" value={form.name} onChange={v=>edit('name',v)} placeholder="First and last name" autoComplete="name" disabled={formLocked}/>
   <CheckoutField label="Phone number" value={form.phone} onChange={v=>edit('phone',v)} placeholder="Phone number" keyboardType="phone-pad" autoComplete="tel" maxLength={40} disabled={formLocked}/>
   {!addressEditing?<><AddressCard address={form}/><Action secondary label="Change delivery address" icon="location-outline" disabled={formLocked} onPress={()=>{setAddressEditing(true);setAddressConfirmed(false);invalidate();}}/></>:<><AddressEditor address={form} onChange={edit} onSelect={a=>{setForm(old=>({...old,...a}));setAddressConfirmed(false);invalidate();}} disabled={formLocked} token={session.access_token}/><Action label="Confirm delivery address" icon="checkmark-circle-outline" disabled={formLocked||!completeAddress(form)} onPress={()=>{setAddressConfirmed(true);setAddressEditing(false);invalidate();}}/></>}
   {addressConfirmed&&<><Text style={{color:COLORS.green,fontSize:13,fontWeight:'600'}}>✓ Address confirmed</Text>{(!sameAddress(form,profileAddress(session.user.user_metadata))||form.name!==profileAddress(session.user.user_metadata).name||form.phone!==profileAddress(session.user.user_metadata).phone)&&<Action secondary label={savingDelivery?'Saving…':'Save for future orders'} icon="bookmark-outline" disabled={formLocked||!form.name.trim()||!form.phone.trim()} onPress={saveDelivery}/>}</>}
   {!!deliveryNotice&&<Text style={s.small}>{deliveryNotice}</Text>}
   {addressEditing&&savedAddresses(session.user.user_metadata).length>0&&<><Text style={s.label}>Previously saved addresses</Text>{savedAddresses(session.user.user_metadata).map((a,i)=><Pressable key={i} onPress={()=>{setForm(old=>({...old,...addressOnly(a)}));setAddressConfirmed(false);invalidate();}} disabled={formLocked}><AddressCard address={a} compact/></Pressable>)}</>}

  </View>
  <View style={s.summary}>
   <View style={s.sectionRow}><Text style={s.h2}>Payment method</Text><Icon name="wallet-outline" color={COLORS.muted}/></View>
   {methods.length===0&&<Text style={s.muted}>{configBusy?'Loading payment methods…':'No payment methods available.'}</Text>}
   {methods.map(m=>{const online=stripeMethod(m.code),disabled=formLocked||(online&&stripeAvailable!==true);return <Pressable key={m.code} accessibilityRole="radio" accessibilityState={{checked:method===m.code,disabled}} disabled={disabled} onPress={()=>chooseMethod(m.code)} style={[s.paymentOption,method===m.code&&s.paymentSelected,disabled&&{opacity:.65}]}><Icon name={method===m.code?'radio-button-on':'radio-button-off'} color={method===m.code?COLORS.red:COLORS.muted}/><View style={{flex:1}}><Text style={[s.label,{marginTop:0}]}>{m.name}</Text><Text style={s.small}>{online?(stripeAvailable===true?'Stripe secure checkout':stripeAvailable===null?'Checking availability…':'Temporarily unavailable'):'Manual confirmation'}</Text></View></Pressable>;})}
   {!!pending&&method===pending.method&&!selectedMethod&&<Text style={s.notice}>Previously selected payment method: {pending.method} (no longer available for new orders).</Text>}
   <Text style={s.small}>Card payments use Stripe. Apple Pay and Google Pay appear when supported by your device and Stripe account. Other methods require manual confirmation. Card details are never stored by Ultra Sneakers.</Text>
  </View>
  <View style={s.summary}>
   <View style={s.sectionRow}><Text style={s.h2}>Discount code</Text><Icon name="pricetag-outline" color={COLORS.muted}/></View>
   <CheckoutField label="Coupon (optional)" value={coupon} onChange={editCoupon} placeholder="Enter coupon code" autoCapitalize="characters" maxLength={40} disabled={formLocked}/>
   {!!coupon.trim()&&<Pressable onPress={()=>editCoupon('')} disabled={formLocked}><Text style={s.retryLink}>Remove coupon</Text></Pressable>}
   <Text style={s.small}>Member benefits apply automatically; eligible coupons do not stack. The better discount is applied during review.</Text>
  </View>
  {!!message&&<Text accessibilityLiveRegion="polite" style={s.notice}>{message}</Text>}
  {!!pending&&!retryOrder?<Action label={submitBusy?'Checking previous order…':'Retry previous submission'} disabled={formDisabled||!retryReady} icon="refresh-outline" onPress={()=>submit(true)}/>:!quote&&<Action secondary label={reviewBusy?'Calculating total…':'Calculate total'} disabled={formDisabled||!config||configBusy||config.maintenance_mode||!retryReady||!cart.length} icon="receipt-outline" onPress={review}/>}
  {!!retryOrder&&<View style={s.summary}><Text style={s.h2}>Retry payment</Text><Text style={s.notice}>Order {retryOrder.order_number||''} is saved but unpaid. Choose another card or wallet below. No new order will be created.</Text></View>}
  {!!quote&&<View style={[s.summary,s.reviewCard]}>
   <View style={s.sectionRow}><Text style={s.h2}>Order review</Text><Icon name="checkmark-circle-outline" color={COLORS.green}/></View>
   {quote.items.map((l,i)=><View style={s.reviewItem} key={l.variant_id+':'+l.fulfillment_type+':'+i}>{safePhotoUrl(l.selected_photo_url)&&<ProductImage uri={l.selected_photo_url} style={s.photoChoiceThumbnail} preview/>}<View style={{flex:1,gap:3}}><Text style={s.productName}>{l.product_name}</Text>{l.selected_photo_url&&<Text style={s.small}>Selected photo</Text>}<Text style={s.small}>{[l.requested_size_group?null:l.gender,l.color,formatRequestedSize(l.size_label,l.requested_size_group)].filter(Boolean).join(' · ')}</Text><Text style={[s.small,{color:l.fulfillment_type==='preorder'?COLORS.amber:COLORS.green}]}>{l.quantity} × {l.fulfillment_type==='preorder'?'Pre-order':'In stock'}</Text></View><Text style={s.moneyValue}>{checkoutMoney(l.unit_price_cents*l.quantity,quote.currency)}</Text></View>)}
   <View style={s.checkoutDivider}/>
   <MoneyRow label="Subtotal" value={quote.subtotal_cents} currency={quote.currency}/>
   <MoneyRow label="Shipping" value={quote.shipping_cents} currency={quote.currency}/>
   <MoneyRow label={quote.membership_benefit?customerTier(quote.membership_benefit.tier)?.label+' member discount':quote.coupon_code?'Discount · '+quote.coupon_code:'Discount'} discount value={quote.discount_cents} currency={quote.currency}/>
   {quote.membership_benefit&&customerTier(quote.membership_benefit.tier)&&<View style={[s.checkoutNotice,{borderWidth:1,borderColor:customerTier(quote.membership_benefit.tier).color,backgroundColor:customerTier(quote.membership_benefit.tier).background}]}><Icon name={customerTier(quote.membership_benefit.tier).icon} size={26} color={customerTier(quote.membership_benefit.tier).color}/><View style={{flex:1,gap:4}}><Text style={[s.label,{marginTop:0,color:customerTier(quote.membership_benefit.tier).color}]}>{customerTier(quote.membership_benefit.tier).label} Member · You saved {checkoutMoney(quote.membership_benefit.discount_cents,quote.currency)}</Text><Text style={s.small}>Your exclusive member benefit is automatically applied. Thank you for shopping with Ultra Sneakers!</Text>{!!coupon.trim()&&<Text style={s.small}>Your member benefit gives you the better discount. Coupons do not stack.</Text>}</View></View>}
   <MoneyRow label="Sales Tax" value={quote.tax_cents} currency={quote.currency}/>
   <View style={s.checkoutDivider}/>
   <MoneyRow label="Total" total value={quote.total_cents} currency={quote.currency}/>
   <View style={s.checkoutDivider}/>
   <Text style={s.label}>Deliver to</Text>
   <Text style={s.muted}>{quote.reviewPayload.p_customer_name} · {quote.reviewPayload.p_customer_phone}</Text>
   <Text style={s.muted}>{Object.values(quote.reviewPayload.p_shipping_address).filter(Boolean).join(', ')}</Text>
   <Text style={s.label}>Payment: {selectedMethod?.name||method}</Text>
   {!!deliveryDate(quote.estimated_delivery_at)&&<Text style={s.muted}>Estimated delivery: {deliveryDate(quote.estimated_delivery_at)} ({quote.delivery_days} days)</Text>}
   <Text style={s.small}>Prices and availability are verified again when you place the order. Stock is confirmed by the store after submission.</Text><StorePolicyLinks context="checkout"/>
   {stripeMethod(method)&&Platform.OS==='web'&&config?.checkout_enabled?<InlinePay amount={quote.total_cents} currency={quote.currency} disabled={formDisabled||configBusy||config.maintenance_mode||!selectedMethod||!!(pending&&!retryOrder)||!retryReady||stripeAvailable!==true} errorMessage={retryOrder?message:''} onPay={confirm=>submit(false,confirm)}/>:<Action label={submitBusy?'Submitting…':config?.checkout_enabled?'Place order · '+checkoutMoney(quote.total_cents,quote.currency):'Checkout not open yet'} icon="lock-closed-outline" disabled={formDisabled||configBusy||!config?.checkout_enabled||config.maintenance_mode||!selectedMethod||!!pending||!retryReady} onPress={()=>submit(false)}/>}

  </View>}
 </View>;
}

function StoreAdvertisements({onNavigate,refreshRef}){
 const [items,setItems]=useState([]),[index,setIndex]=useState(0);
 const {width}=useWindowDimensions();
 useEffect(()=>{setIndex(i=>items.length?i%items.length:0);if(items.length<2)return;const timer=setInterval(()=>setIndex(i=>(i+1)%items.length),10000);return()=>clearInterval(timer);},[items.length]);
 useEffect(()=>{
  if(!db)return;
  let alive=true,request=0,running=null;
  function load(){
   if(!alive)return Promise.resolve();if(running)return running;
   running=(async()=>{
   const seq=++request,now=new Date().toISOString();
   try{
    const {data,error}=await db.from('advertisements').select('id,title,description,media_type,media_url,button_text,button_url,starts_at,ends_at').eq('active',true).neq('sort_order',2147483000).or('starts_at.is.null,starts_at.lte.'+now).or('ends_at.is.null,ends_at.gt.'+now).order('sort_order',{ascending:true}).order('created_at',{ascending:false});
    if(alive&&seq===request)setItems(error?[]:(data||[]));
   }catch(e){if(alive&&seq===request)setItems([]);}
   })().finally(()=>{running=null;});return running;
  }
  if(refreshRef)refreshRef.current=load;
  load();const timer=setInterval(load,30000);
  const sub=AppState.addEventListener('change',state=>{if(state==='active')load();});
  return()=>{alive=false;clearInterval(timer);sub.remove();if(refreshRef?.current===load)refreshRef.current=null;};
 },[refreshRef]);
 function open(url){
  if(typeof url!=='string')return;
  if(onNavigate){onNavigate(url);return;}
  if(/^https?:\/\//i.test(url))Linking.openURL(url).catch(()=>{});
  else if(url.startsWith('/')&&!url.startsWith('//')&&!url.includes('\\')){
   if(Platform.OS==='web'&&typeof window!=='undefined')window.location.assign(url);
   else Linking.openURL('https://ultra-sneakers.pages.dev'+url).catch(()=>{});
  }
 }
 if(!items.length)return null;
 const ad=items[index%items.length],small=width<420,accent='#70dca0';
 const mediaStyle={width:'100%',aspectRatio:1,borderRadius:14,backgroundColor:'#080a0b'};
 const video=Platform.OS==='web'&&ad.media_type==='video'?React.createElement('video',{key:ad.id,src:ad.media_url,autoPlay:true,muted:true,loop:true,playsInline:true,controls:!ad.button_url,style:{width:'100%',aspectRatio:'1 / 1',display:'block',objectFit:'contain',backgroundColor:'#080a0b',pointerEvents:ad.button_url?'none':'auto'}}):null;
 return <View style={{...crystalSurface,marginBottom:12,borderRadius:20,padding:small?10:16,overflow:'hidden'}}>
 <View style={{flexDirection:'row',alignItems:'center',gap:small?10:16}}>
 <View style={{flex:1.15,minWidth:0,gap:5}}>
 <Pressable accessibilityRole={ad.button_url?'link':undefined} accessibilityLabel={ad.button_url?'Open '+(ad.title||'advertised product'):undefined} disabled={!ad.button_url} onPress={()=>open(ad.button_url)} style={{gap:5}}>
 <Text style={{color:accent,fontSize:small?10:13,fontWeight:'600',letterSpacing:0.6}}>{ad.ends_at?'LIMITED TIME OFFER':'SPECIAL OFFER'}</Text>
 {!!ad.title&&<Text style={{color:'#fff',fontSize:small?21:28,fontWeight:'800',lineHeight:small?24:32}}>{ad.title.toUpperCase()}</Text>}
 {!!ad.description&&<Text style={{color:accent,fontSize:small?17:22,fontWeight:'700'}}>{ad.description}</Text>}</Pressable>
 {!!ad.button_url&&<Pressable accessibilityRole="link" onPress={()=>open(ad.button_url)} style={{backgroundColor:'#207d3b',paddingVertical:9,paddingHorizontal:8,borderRadius:10,alignItems:'center',marginTop:4}}><Text style={{color:'#fff',fontWeight:'800',fontSize:small?14:17,textAlign:'center'}}>{(ad.button_text||'Shop Now').toUpperCase()}</Text></Pressable>}
 </View>
 <View style={{flex:1,minWidth:0,borderRadius:14,overflow:'hidden'}}>
 {ad.media_type==='video'?(Platform.OS==='web'?(ad.button_url?<Pressable accessibilityRole="link" accessibilityLabel="Open advertised product" onPress={()=>open(ad.button_url)}>{video}</Pressable>:video):<Pressable accessibilityRole="link" onPress={()=>ad.button_url?open(ad.button_url):Linking.openURL(ad.media_url).catch(()=>{})} style={{padding:16}}><Text style={{color:accent,fontWeight:'700'}}>{ad.button_url?'View advertised product':'Play video'}</Text></Pressable>):<Pressable disabled={!ad.button_url} onPress={()=>open(ad.button_url)} accessibilityLabel={ad.button_url?'Open advertised product':undefined} accessibilityRole={ad.button_url?'link':undefined}><Image source={{uri:ad.media_url}} resizeMode="contain" style={mediaStyle}/></Pressable>}
 </View>
 </View>
 {items.length>1&&<View style={{flexDirection:'row',justifyContent:'center',gap:8,marginTop:12}}>{items.map((item,i)=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Advertisement '+(i+1)} onPress={()=>setIndex(i)} hitSlop={8} style={{width:8,height:8,borderRadius:4,backgroundColor:i===index%items.length?'#fff':'#666'}}/>)}</View>}
 </View>;
}

const chatTime=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});};
function chatDate(value){
 const d=new Date(value);if(Number.isNaN(d.getTime()))return '';
 const today=new Date(),yesterday=new Date();yesterday.setDate(today.getDate()-1);
 if(d.toDateString()===today.toDateString())return 'Today';
 if(d.toDateString()===yesterday.toDateString())return 'Yesterday';
 return d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:d.getFullYear()===today.getFullYear()?undefined:'numeric'});
}
function ChatAvatar({small=false}){
 return <BrandMark size={small?28:44}/>;
}
function ChatButton({icon,label,onPress,disabled=false,primary=false,dark=false}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} onPress={onPress} disabled={disabled} style={({pressed})=>[cs.iconButton,primary&&cs.primaryButton,dark&&cs.darkButton,disabled&&{opacity:.38},pressed&&{opacity:.72}]}><Icon name={icon} size={22} color={primary||dark?'white':COLORS.text}/></Pressable>;
}
function VoiceMessage({uri}){
 const ref=useRef(null),[playing,P]=useState(false),[failed,F]=useState(false),[progress,T]=useState(0);
 useEffect(()=>{P(false);F(false);T(0);},[uri]);
 async function toggle(){try{if(!ref.current)return;if(playing)ref.current.pause();else await ref.current.play();}catch{F(true);P(false);}}
 if(Platform.OS!=='web')return <View style={cs.voice}><Icon name="volume-medium-outline" color={COLORS.muted}/><Text style={cs.mediaLabel}>Voice message · unavailable here</Text></View>;
 return <View style={cs.voice}>
 {React.createElement('audio',{ref,src:uri,preload:'none',onPlay:()=>P(true),onPause:()=>P(false),onEnded:()=>{P(false);T(0);},onTimeUpdate:e=>{const a=e.currentTarget;T(Number.isFinite(a.duration)&&a.duration>0?a.currentTime/a.duration:0);},onError:()=>{P(false);F(true);}})}
 <ChatButton icon={failed?'volume-mute-outline':playing?'pause':'play'} label={failed?'Voice message unavailable':playing?'Pause voice message':'Play voice message'} disabled={failed} onPress={toggle}/>
 <View style={{flex:1,gap:5}}><Text style={cs.mediaLabel}>{failed?'Voice message unavailable':'Voice message'}</Text><View style={cs.progressTrack}><View style={[cs.progressFill,{width:Math.round(progress*100)+'%'}]}/></View></View>
 </View>;
}
function CustomerSupport({session,close,signIn,context,onContextSent,onOpenRequest,onOpenProduct,onOpenOrder,onOpenOffer}){
 const uid=session?.user?.id, {width}=useWindowDimensions();
 const [rows,M]=useState([]),[body,B]=useState(''),[error,E]=useState(''),[busy,Q]=useState(false),[ready,D]=useState(false),[blocked,K]=useState(false),[urls,V]=useState({}),[share,H]=useState(false),[info,F]=useState({});
 const [menu,J]=useState(false),[pending,A]=useState(null),[preview,PV]=useState(''),[viewer,showViewer]=useState(null);
 const [recording,recordingSet]=useState(false),[seconds,secondsSet]=useState(0),[micBusy,micBusySet]=useState(false);
 const recorder=useRef(null),micStream=useRef(null),recTimer=useRef(null),recStart=useRef(0),discardRecording=useRef(false);
 const stopMic=()=>{clearInterval(recTimer.current);recTimer.current=null;micStream.current?.getTracks().forEach(t=>t.stop());micStream.current=null;};
 useEffect(()=>()=>{discardRecording.current=true;if(recorder.current?.state==='recording')recorder.current.stop();stopMic();},[]);
 const list=useRef(null),alive=useRef(true),lock=useRef(false),nearBottom=useRef(true),signing=useRef(new Set()),urlTimes=useRef({}),mediaFailures=useRef({}),notificationsRead=useRef(new Set());
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{if(!uid)return;let live=true,running=false;async function load(){if(running||lock.current)return;running=true;try{let {data,error}=await db.from('support_threads').select('*').eq('customer_id',uid).maybeSingle();if(error)throw error;if(!data){const result=await db.from('support_threads').insert({customer_id:uid});if(result.error&&result.error.code!=='23505')throw result.error;}const result=await db.from('support_messages').select('*').eq('customer_id',uid).order('created_at',{ascending:false}).limit(200);if(result.error)throw result.error;if(live&&!lock.current){const next=(result.data||[]).reverse();M(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);K(!!data?.blocked);D(true);const ids=next.filter(m=>m.sender_id!==uid&&!notificationsRead.current.has(m.id)).map(m=>m.id);for(let i=0;i<ids.length&&live;i+=50){const batch=ids.slice(i,i+50);const {error:readError}=await db.from('customer_message_notifications').update({read_at:new Date().toISOString()}).eq('customer_id',uid).is('read_at',null).in('message_id',batch);if(!readError)batch.forEach(id=>notificationsRead.current.add(id));}}}catch(e){if(live)E(e.message||'Unable to load messages.');}finally{running=false;}}load();const t=setInterval(load,3000);return()=>{live=false;clearInterval(t);};},[uid]);
 async function refreshMedia(m,force=false){
  if(!m.attachment_path||signing.current.has(m.id)||(!force&&Date.now()-(urlTimes.current[m.id]||0)<55*60*1000))return;
  signing.current.add(m.id);urlTimes.current[m.id]=Date.now();
  try{const {data,error}=await db.storage.from(m.is_color_request?'special-requests-private':'support-private').createSignedUrl(m.attachment_path,3600);if(error||!data?.signedUrl)throw error||Error('Attachment unavailable');if(alive.current){V(old=>({...old,[m.id]:data.signedUrl}));}}
  catch{if(alive.current)V(old=>({...old,[m.id]:null}));}
  finally{signing.current.delete(m.id);}
 }
 useEffect(()=>{if(!uid)return;rows.filter(m=>m.attachment_path).forEach(m=>refreshMedia(m));const timer=setInterval(()=>rows.filter(m=>m.attachment_path).forEach(m=>refreshMedia(m)),60000);return()=>clearInterval(timer);},[uid,rows]);
 function mediaError(m){if(mediaFailures.current[m.id]!==urls[m.id]){mediaFailures.current[m.id]=urls[m.id];V(old=>({...old,[m.id]:null}));}}
 useEffect(()=>{if(!pending||Platform.OS!=='web'){PV('');return;}const url=globalThis.URL.createObjectURL(pending);PV(url);return()=>globalThis.URL.revokeObjectURL(url);},[pending]);
 async function send(file,custom){
  if(!uid||!ready||blocked||lock.current||!alive.current)return false;
  const contextTitle=context?('Special request #'+context.id.slice(0,8).toUpperCase()+' — '+([context.brand,context.model,context.color].filter(Boolean).join(' ')||'Product request')):'';const value=[contextTitle,custom??body.trim()].filter(Boolean).join('\n');if(!file&&!value)return false;
  lock.current=true;Q(true);E('');try{
   let path=null,type=null;
   if(file){type=file.type.split('/')[0];if(!['image','video','audio'].includes(type)||file.size>52428800)throw Error('Choose media under 50 MB.');path=uid+'/'+Crypto.randomUUID()+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const {error}=await db.storage.from('support-private').upload(path,file,{contentType:file.type.split(';')[0]});if(error)throw error;}
   const {data,error}=await db.from('support_messages').insert({customer_id:uid,body:value,attachment_path:path,attachment_type:type,...(context?.id?{special_request_id:context.id}:{})}).select().single();if(error)throw error;
   if(alive.current){nearBottom.current=true;M(old=>old.some(m=>m.id===data.id)?old:[...old,data]);if(custom===undefined)B('');if(context?.id)onContextSent?.();if(custom!==undefined){H(false);F({});}if(file)A(null);J(false);list.current?.scrollToEnd({animated:true});}return true;
  }catch(e){if(alive.current)E(e.message||'Unable to send. Try again.');return false;}finally{lock.current=false;if(alive.current)Q(false);}
 }
 async function download(m){
  if(m.attachment_type!=='image')return;
  if(Platform.OS!=='web'){if(urls[m.id])Linking.openURL(urls[m.id]);return;}
  try{const {data,error}=await db.storage.from(m.is_color_request?'special-requests-private':'support-private').download(m.attachment_path);if(error)throw error;const url=globalThis.URL.createObjectURL(data),a=document.createElement('a');a.href=url;a.download=m.attachment_path.split('/').pop();document.body.appendChild(a);a.click();a.remove();setTimeout(()=>globalThis.URL.revokeObjectURL(url),30000);}catch(e){E(e.message||'Unable to download photo.');}
 }
 const disabled=busy||blocked||!ready, canSend=!!body.trim()||!!pending||!!context;
 async function startVoice(){
  if(disabled||micBusy||recording||pending)return;
  if(Platform.OS!=='web'||!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){E('Voice recording is unavailable on this device.');return;}
  micBusySet(true);E('');discardRecording.current=false;
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!alive.current){stream.getTracks().forEach(t=>t.stop());return;}
   micStream.current=stream;const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(x=>MediaRecorder.isTypeSupported(x));
   const rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);recorder.current=rec;const chunks=[];
   rec.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
   rec.onerror=()=>{discardRecording.current=true;stopMic();if(alive.current){recordingSet(false);E('Recording failed. Try again.');}};
   rec.onstop=()=>{stopMic();if(!alive.current)return;recordingSet(false);if(discardRecording.current)return;const rawType=rec.mimeType||chunks[0]?.type||'audio/webm';const type=rawType.startsWith('audio/')?rawType:'audio/mp4';const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';const file=new File(chunks,'voice-'+Crypto.randomUUID()+'.'+ext,{type});if(file.size)A(file);else E('No sound was recorded. Try again.');};
   rec.start();recStart.current=Date.now();secondsSet(0);recordingSet(true);J(false);
   recTimer.current=setInterval(()=>{const n=Math.floor((Date.now()-recStart.current)/1000);if(alive.current)secondsSet(n);if(n>=120&&rec.state==='recording')rec.stop();},250);
  }catch(e){stopMic();E('Microphone unavailable. Allow microphone access in your browser and try again.');}finally{if(alive.current)micBusySet(false);}
 }
 function finishVoice(cancel=false){discardRecording.current=cancel;if(recorder.current?.state==='recording')recorder.current.stop();else stopMic();}

 function pick(accept,capture){
  if(Platform.OS!=='web'||disabled)return;const input=document.createElement('input');input.type='file';input.accept=accept;if(capture)input.setAttribute('capture','environment');
  input.onchange=()=>{const file=input.files?.[0];if(!file)return;if(!/^(image|video)\//.test(file.type)||file.size>52428800){E('Choose a photo or video under 50 MB.');return;}E('');A(file);J(false);};input.click();
 }
 function openMedia(m){if(urls[m.id])showViewer(m);else refreshMedia(m,true);}
 useEffect(()=>{if(!viewer||Platform.OS!=='web')return;const esc=e=>{if(e.key==='Escape')showViewer(null);};document.addEventListener('keydown',esc);return()=>document.removeEventListener('keydown',esc);},[viewer]);
 const fields=['Full name','Email','Phone','Street address','Apartment / Unit','City','State','ZIP code','Country'];
 const mediaWidth=Math.min(272,Math.max(160,width*.68));
 const entries=rows.map((m,i)=>({m,own:m.sender_id===uid,newDay:!i||new Date(rows[i-1].created_at).toDateString()!==new Date(m.created_at).toDateString(),showAvatar:i===rows.length-1||rows[i+1].sender_id!==m.sender_id||new Date(rows[i+1].created_at).toDateString()!==new Date(m.created_at).toDateString()}));
 function renderMedia(m){
  const kind=m.attachment_type,uri=urls[m.id];
  if(!m.attachment_path)return null;
  if(!uri)return <Pressable accessibilityRole="button" accessibilityLabel="Retry attachment" onPress={()=>refreshMedia(m,true)} style={cs.mediaUnavailable}><Icon name={uri===null?'refresh-outline':'image-outline'} color={COLORS.muted}/><Text style={cs.mediaLabel}>{uri===null?'Attachment unavailable · Retry':'Loading attachment…'}</Text></Pressable>;
  if(kind==='audio')return <VoiceMessage uri={uri}/>;
  if(kind!=='image'&&kind!=='video')return <Text style={cs.mediaLabel}>Attachment unavailable</Text>;
  return <View style={{width:mediaWidth,maxWidth:'100%',gap:4}}>
   <Pressable accessibilityRole="button" accessibilityLabel={kind==='image'?'Open full screen image':'Open full screen video'} onPress={()=>openMedia(m)} style={cs.mediaFrame}>
    {kind==='image'?<Image source={{uri}} resizeMode="contain" style={{width:'100%',height:mediaWidth,backgroundColor:'#f5f6f8'}} onError={()=>mediaError(m)}/>:Platform.OS==='web'?React.createElement('video',{src:uri,preload:'metadata',muted:true,playsInline:true,onError:()=>mediaError(m),style:{display:'block',width:'100%',height:mediaWidth*.72,objectFit:'contain',pointerEvents:'none',background:'#22232b'}}):<View style={{height:146,backgroundColor:'#25242a'}}/>}
    <View pointerEvents="none" style={kind==='video'?cs.playOverlay:cs.expandOverlay}><Icon name={kind==='video'?'play':'expand-outline'} size={kind==='video'?27:18} color="white"/></View>
   </Pressable>
   {kind==='image'&&<Pressable accessibilityRole="button" accessibilityLabel="Download image" onPress={()=>download(m)} style={cs.download}><Icon name="download-outline" size={18} color={COLORS.red}/><Text style={cs.downloadLabel}>Save photo</Text></Pressable>}
  </View>;
 }
 return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={cs.screen}>
  <View style={cs.header}><ChatButton icon="chevron-back" label="Close chat" onPress={close}/><ChatAvatar/><View style={{flex:1,minWidth:0,gap:3}}><Text style={cs.headerTitle} numberOfLines={1}>Ultra Sneakers</Text><Text style={cs.headerSubtitle}>Customer support</Text></View><View accessibilityLabel="Private conversation" style={cs.privacyIcon}><Icon name="lock-closed-outline" size={17} color={COLORS.red}/></View></View>
  {!uid?<View style={cs.conversation}><View style={{flex:1,justifyContent:'center',padding:20}}><View style={cs.guestCard}><ChatAvatar/><Text style={{fontSize:20,fontWeight:'800',color:COLORS.text}}>Sign in to chat</Text><Text style={{fontSize:14,color:COLORS.muted,textAlign:'center'}}>Your messages are private to your account.</Text><Action label="Sign in" onPress={signIn}/></View></View></View>:<>
   <View style={cs.conversation}>
    <ScrollView ref={list} style={{flex:1}} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} scrollEventThrottle={32} onScroll={e=>{const {contentOffset,contentSize,layoutMeasurement}=e.nativeEvent;nearBottom.current=contentSize.height-contentOffset.y-layoutMeasurement.height<110;}} onContentSizeChange={()=>{if(nearBottom.current)list.current?.scrollToEnd({animated:false});}} contentContainerStyle={cs.messages}>
     <View style={cs.privatePill}><Icon name="lock-closed-outline" size={12} color={COLORS.muted}/><Text style={cs.privateText}>Private conversation</Text></View>
     {!ready&&!error&&<ActivityIndicator color={COLORS.red}/>}
     {ready&&!rows.length&&<View style={cs.messageLine}><ChatAvatar small/><View style={[cs.bubble,cs.incoming]}><Text style={cs.messageText}>Welcome to Ultra Sneakers! How can we help you?</Text></View></View>}
     {entries.map(({m,own,newDay,showAvatar})=><React.Fragment key={m.id}>
      {newDay&&<Text style={cs.date}>{chatDate(m.created_at)}</Text>}
      {m.order_ref_id?<View style={cs.orderCard}>
       <View style={cs.orderLabel}><Icon name="receipt" size={15} color={COLORS.red}/><Text style={cs.orderKicker}>Order received</Text></View>
       <Text style={{fontSize:18,color:COLORS.text,fontWeight:'800'}}>Order {m.system_order_number}</Text>
       <Text style={cs.messageText} selectable>{m.body}</Text>
       <Pressable accessibilityRole="button" accessibilityLabel={'View order '+m.system_order_number} onPress={()=>onOpenOrder(m.order_ref_id,m.system_order_number)} style={{borderWidth:1,borderColor:'#f195b470',borderRadius:10,padding:10,alignItems:'center'}}><Text style={{color:COLORS.red,fontWeight:'800'}}>View order ›</Text></Pressable>
       <Text style={[cs.timeText,{textAlign:'right'}]}>{chatTime(m.created_at)}</Text>
      </View>:<View style={[cs.messageLine,own&&cs.ownLine]}>{!own&&(showAvatar?<ChatAvatar small/>:<View style={{width:28}}/>)}
       <View style={[cs.messageGroup,own&&{alignItems:'flex-end'}]}>
        <View style={[cs.bubble,own?cs.outgoing:cs.incoming,!!m.attachment_path&&cs.mediaBubble]}>
         {renderMedia(m)}
         {!!m.special_request_id&&<Pressable accessibilityRole="button" onPress={()=>onOpenRequest(m.special_request_id)} style={{borderWidth:1,borderColor:'#9cb5d655',borderRadius:11,padding:9,gap:3,marginBottom:5}}><Text style={{color:COLORS.red,fontWeight:'800'}}>{m.is_color_request?'Color request':'Special request'} #{m.special_request_id.slice(0,8).toUpperCase()}</Text><Text style={cs.messageText}>View request ›</Text></Pressable>}{!!m.product_ref_id&&<Pressable accessibilityRole="button" onPress={()=>onOpenProduct(m.product_ref_id)} style={{borderWidth:1,borderColor:'#9cb5d655',borderRadius:11,padding:9,gap:3,marginBottom:5}}><Text style={{color:COLORS.red,fontWeight:'800'}}>View product ›</Text></Pressable>}

         {!!m.body&&<Text selectable style={[cs.messageText,!!m.attachment_path&&{paddingHorizontal:5,paddingBottom:3}]}>{m.body.split(/(https?:\/\/[^\s]+)/g).map((v,i)=>/^https?:\/\//.test(v)?<Text key={i} style={cs.link} onPress={()=>{try{const u=new globalThis.URL(v);const id=u.searchParams.get('product'),offerId=u.searchParams.get('offer');if(u.origin==='https://ultra-sneakers.pages.dev'&&u.pathname==='/'&&offerId){onOpenOffer(offerId);return;}if(u.origin==='https://ultra-sneakers.pages.dev'&&u.pathname==='/'&&id){onOpenProduct(id);return;}}catch{}Linking.openURL(v);}}>{v}</Text>:v)}</Text>}
         <View style={cs.timestamp}><Text style={cs.timeText}>{chatTime(m.created_at)}</Text>{own&&<Icon name="checkmark" size={13} color={COLORS.red}/>}</View>
        </View>
       </View>
      </View>}
     </React.Fragment>)}
    </ScrollView>
   </View>
   {!!error&&<View style={cs.alert}><Icon name="alert-circle-outline" size={19} color={COLORS.red}/><Text accessibilityLiveRegion="polite" style={{flex:1,color:COLORS.red,fontSize:13}}>{error}</Text><ChatButton icon="close" label="Dismiss error" onPress={()=>E('')}/></View>}
   {blocked&&<Text style={cs.blocked}>Messaging is unavailable for this account.</Text>}
   {share?<View style={cs.share}><View style={cs.shareHeader}><Text style={cs.headerTitle}>My information</Text><ChatButton icon="close" label="Cancel" onPress={()=>H(false)}/></View><ScrollView keyboardShouldPersistTaps="handled">{fields.map(k=><CheckoutField key={k} label={k} value={info[k]??(k==='Email'?session.user.email||'':'')} onChange={v=>F(old=>({...old,[k]:v}))}/>)}<Action label="Send information" disabled={disabled} onPress={()=>send(null,'Customer information:\n'+fields.map(k=>k+': '+(info[k]??(k==='Email'?session.user.email||'':''))).join('\n'))}/></ScrollView></View>:<View style={cs.composer}>
    {!!context&&<View style={{padding:10,borderWidth:1,borderColor:'#adc3de66',borderRadius:12,marginBottom:7,flexDirection:'row',alignItems:'center',gap:9}}><View style={{flex:1}}><Text style={{color:COLORS.red,fontWeight:'800'}}>REQUEST #{context.id.slice(0,8).toUpperCase()}</Text><Text numberOfLines={2} style={{color:COLORS.text}}>{[context.brand,context.model,context.color].filter(Boolean).join(' ')||'Product request'} · attached to next message</Text></View><ChatButton icon="close" label="Remove request reference" onPress={onContextSent} disabled={busy}/></View>}
    {menu&&<View style={cs.attachments}>{[['images-outline','Photos & videos',()=>pick('image/*,video/*')],['camera-outline','Camera',()=>pick('image/*',true)],['mic-outline','Voice',startVoice],['person-circle-outline','My information',()=>{J(false);H(true);}]].map(([icon,label,fn],i)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={(i<3&&Platform.OS!=='web')||(i===2&&(!!pending||micBusy||disabled))} onPress={fn} style={cs.attachmentOption}><View style={cs.attachmentIcon}><Icon name={icon} size={23} color={COLORS.red}/></View><Text style={cs.attachmentLabel}>{label}</Text></Pressable>)}</View>}
    {pending&&<View style={cs.pending}>{pending.type.startsWith('audio/')&&preview?<VoiceMessage uri={preview}/>:<>{pending.type.startsWith('image/')&&preview?<Image source={{uri:preview}} style={cs.pendingPhoto} resizeMode="cover"/>:<View style={cs.pendingPhoto}><Icon name="film-outline" size={23} color={COLORS.red}/></View>}<View style={{flex:1,minWidth:0,gap:3}}><Text style={cs.mediaLabel} numberOfLines={1}>{pending.name}</Text><Text style={cs.timeText}>{(pending.size/1024/1024).toFixed(1)} MB · Ready to send</Text></View></>}<ChatButton icon="close" label="Remove attachment" onPress={()=>A(null)} disabled={busy}/></View>}
    {recording?<View style={cs.recordRow}><View style={cs.recordDot}/><View style={{flex:1}}><Text style={cs.mediaLabel}>Recording voice message</Text><Text style={cs.timeText}>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')} / 2:00</Text></View><ChatButton icon="close" label="Cancel recording" onPress={()=>finishVoice(true)}/><ChatButton icon="stop" label="Stop and preview recording" primary onPress={()=>finishVoice()}/></View>:
    <View style={cs.composerRow}><ChatButton icon={menu?'close':'add'} label="Attachments" onPress={()=>J(!menu)} disabled={disabled||micBusy}/><View style={cs.inputWrap}>{Platform.OS==='web'?React.createElement('textarea',{'aria-label':'Message',placeholder:'Message…',value:body,onChange:e=>B(e.target.value),disabled:disabled,maxLength:12000,rows:1,style:{display:'block',boxSizing:'border-box',background:'transparent',border:0,outline:'none',resize:'none',width:'100%',minWidth:0,minHeight:44,maxHeight:100,fontFamily:'inherit',fontSize:16,lineHeight:'20px',padding:'12px 0',color:COLORS.text,appearance:'none',WebkitAppearance:'none',overflowY:'auto'}}):<TextInput accessibilityLabel="Message" placeholder="Message…" placeholderTextColor={COLORS.muted} style={cs.input} value={body} onChangeText={B} multiline maxLength={12000} editable={!disabled}/>}</View>{busy||micBusy?<View style={cs.sending}><ActivityIndicator color={COLORS.red}/></View>:canSend?<ChatButton icon="send" label={pending?'Send attachment':'Send message'} primary onPress={()=>send(pending)} disabled={disabled}/>:<ChatButton icon="mic" label="Record voice message" onPress={startVoice} disabled={disabled}/>}</View>}

   </View>}
  </>}
  {viewer&&<Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={()=>showViewer(null)}><SafeAreaView style={cs.viewer}><View style={cs.viewerHeader}><ChatButton icon="close" label="Close viewer" dark onPress={()=>showViewer(null)}/><Text style={cs.viewerTitle}>{viewer.attachment_type==='image'?'Photo':'Video'}</Text>{viewer.attachment_type==='image'?<ChatButton icon="download-outline" label="Download image" dark onPress={()=>download(viewer)}/>:<View style={{width:44}}/>}</View><View style={cs.viewerContent}>{!urls[viewer.id]?<Text style={{color:'white'}}>Attachment unavailable</Text>:viewer.attachment_type==='image'?<Image source={{uri:urls[viewer.id]}} style={{width:'100%',height:'100%'}} resizeMode="contain" onError={()=>mediaError(viewer)}/>:Platform.OS==='web'?React.createElement('video',{src:urls[viewer.id],controls:true,autoPlay:true,playsInline:true,controlsList:'nodownload',style:{width:'100%',maxHeight:'100%',objectFit:'contain'}}):<Action label="Play video" onPress={()=>Linking.openURL(urls[viewer.id])}/>}</View></SafeAreaView></Modal>}
 </KeyboardAvoidingView>;
}
const cs=StyleSheet.create({
 screen:{...(Platform.OS==='web'?{backgroundImage:CRYSTAL_BACKGROUND}:{}),position:'absolute',top:0,bottom:0,left:0,right:0,zIndex:100,backgroundColor:COLORS.bg},
 header:{...crystalWeb,flexDirection:'row',alignItems:'center',gap:11,paddingHorizontal:12,paddingVertical:12,backgroundColor:'rgba(184,213,250,.13)',borderBottomWidth:1,borderBottomColor:COLORS.line},
 iconButton:{...crystalSurface,width:44,height:44,borderRadius:22,backgroundColor:'rgba(184,213,250,.09)',alignItems:'center',justifyContent:'center'},
 primaryButton:{backgroundColor:COLORS.action,borderColor:'rgba(255,183,206,.48)'},darkButton:{backgroundColor:'rgba(13,25,44,.74)'},
 headerTitle:{fontSize:17,fontWeight:'700',color:COLORS.text},headerSubtitle:{fontSize:13,color:COLORS.muted},
 privacyIcon:{...crystalSurface,width:38,height:38,borderRadius:19,backgroundColor:COLORS.tint,alignItems:'center',justifyContent:'center'},
 conversation:{flex:1,minHeight:0,backgroundColor:'transparent',overflow:'hidden'},
 guestCard:{...crystalSurface,padding:26,borderRadius:27,gap:14,alignItems:'center',maxWidth:420,width:'100%',alignSelf:'center'},
 messages:{paddingHorizontal:14,paddingTop:18,paddingBottom:18,gap:4,width:'100%',maxWidth:680,alignSelf:'center'},
 privatePill:{...crystalSurface,alignSelf:'center',flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:13,paddingVertical:7,borderRadius:18,marginBottom:12},
 privateText:{fontSize:12,fontWeight:'500',color:COLORS.muted},
 date:{alignSelf:'center',textAlign:'center',fontSize:12,fontWeight:'600',color:COLORS.muted,backgroundColor:'rgba(184,213,250,.13)',paddingHorizontal:14,paddingVertical:5,borderRadius:14,marginTop:14,marginBottom:8},
 messageLine:{flexDirection:'row',alignItems:'flex-end',gap:7,marginBottom:4},
 ownLine:{justifyContent:'flex-end'},
 messageGroup:{maxWidth:'84%',minWidth:0,alignItems:'flex-start',gap:2},
 bubble:{...crystalWeb,paddingHorizontal:14,paddingVertical:9,borderRadius:21,borderWidth:1,maxWidth:'100%',gap:5},
 incoming:{backgroundColor:'rgba(184,213,250,.15)',borderColor:'rgba(211,233,255,.28)',borderBottomLeftRadius:7},
 outgoing:{backgroundColor:'rgba(207,74,119,.35)',borderColor:'rgba(255,187,209,.38)',borderBottomRightRadius:7},
 messageText:{fontSize:16,lineHeight:23,color:COLORS.text,flexShrink:1},
 link:{color:'#b4d7ff',textDecorationLine:'underline'},
 timestamp:{alignSelf:'flex-end',flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:2},
 timeText:{fontSize:11,color:COLORS.muted,fontWeight:'500'},
 orderCard:{...crystalSurface,alignSelf:'center',width:'92%',maxWidth:420,padding:16,borderColor:'rgba(255,157,180,.42)',borderRadius:23,gap:8},orderLabel:{flexDirection:'row',alignItems:'center',gap:6},orderKicker:{fontSize:12,color:COLORS.red,fontWeight:'700'},
 mediaBubble:{padding:6,paddingHorizontal:6,paddingVertical:6},
 mediaFrame:{overflow:'hidden',borderRadius:14,backgroundColor:COLORS.media,position:'relative'},
 expandOverlay:{position:'absolute',right:8,bottom:8,width:32,height:32,borderRadius:12,backgroundColor:'#171922b8',alignItems:'center',justifyContent:'center'},
 playOverlay:{position:'absolute',left:'50%',top:'50%',marginLeft:-24,marginTop:-24,width:48,height:48,borderRadius:24,backgroundColor:'#171922b8',alignItems:'center',justifyContent:'center'},
 download:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,padding:10,minHeight:40},
 downloadLabel:{fontSize:13,fontWeight:'700',color:COLORS.red},
 mediaUnavailable:{flexDirection:'row',alignItems:'center',gap:8,padding:9,maxWidth:245},
 mediaLabel:{fontSize:13,fontWeight:'600',color:COLORS.muted,flexShrink:1},
 voice:{flexDirection:'row',alignItems:'center',gap:8,width:218,maxWidth:'100%',padding:6},
 progressTrack:{backgroundColor:COLORS.line,height:4,borderRadius:4,overflow:'hidden'},
 progressFill:{backgroundColor:COLORS.action,height:'100%',borderRadius:4},
 alert:{backgroundColor:COLORS.tint,flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:12,borderTopWidth:1,borderColor:COLORS.line},
 blocked:{padding:12,backgroundColor:COLORS.tint,color:COLORS.red},
 composer:{...crystalWeb,backgroundColor:'rgba(184,213,250,.08)',borderTopWidth:1,borderColor:COLORS.line,paddingHorizontal:10,paddingVertical:10,gap:10},
 composerRow:{...crystalSurface,flexDirection:'row',alignItems:'flex-end',gap:5,maxWidth:680,width:'100%',alignSelf:'center',borderRadius:30,padding:4},
 inputWrap:{flex:1,minWidth:0,flexDirection:'row',alignItems:'flex-end',borderRadius:25,backgroundColor:'transparent',minHeight:44,paddingHorizontal:9,overflow:'hidden'},
 input:{flex:1,fontSize:16,lineHeight:20,color:COLORS.text,paddingVertical:12,maxHeight:105,minWidth:0},
 recordRow:{flexDirection:'row',alignItems:'center',gap:10,maxWidth:680,width:'100%',alignSelf:'center',padding:8,backgroundColor:COLORS.tint,borderRadius:18},recordDot:{width:10,height:10,borderRadius:5,backgroundColor:COLORS.action},
 sending:{width:44,height:44,alignItems:'center',justifyContent:'center'},
 attachments:{...crystalSurface,flexDirection:'row',alignItems:'center',justifyContent:'space-around',gap:8,paddingVertical:8,paddingHorizontal:8,borderRadius:22,maxWidth:680,width:'100%',alignSelf:'center'},
 attachmentOption:{alignItems:'center',flex:1,gap:7,paddingVertical:5},
 attachmentIcon:{...crystalSurface,width:46,height:46,borderRadius:18,backgroundColor:COLORS.tint,alignItems:'center',justifyContent:'center'},
 attachmentLabel:{fontSize:12,fontWeight:'600',color:COLORS.muted,textAlign:'center'},
 pending:{...crystalSurface,flexDirection:'row',alignItems:'center',gap:9,padding:9,borderRadius:18,maxWidth:680,width:'100%',alignSelf:'center'},
 pendingPhoto:{width:45,height:45,borderRadius:9,backgroundColor:COLORS.tint,alignItems:'center',justifyContent:'center'},
 share:{...crystalSurface,padding:14,maxHeight:320,gap:8},shareHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
 viewer:{flex:1,backgroundColor:'#101015'},viewerHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',padding:10},viewerTitle:{fontSize:15,fontWeight:'700',color:'white'},viewerContent:{flex:1,minHeight:0,alignItems:'center',justifyContent:'center'}
});
async function saveCustomerContact(userId,profile){
 const {name,phone}=contactValues(profile);if(!validContact(name,phone))throw Error('Enter your full name and a valid phone number.');
 const result=await db.auth.getUser();if(result.error)throw result.error;const user=result.data.user;
 if(user?.id!==userId)throw Error('Your session changed. Sign in again.');
 const {error}=await db.rpc('save_my_customer_contact',{p_full_name:name,p_phone:phone,p_source:checkoutSource});if(error)throw error;
 const merged={...user.user_metadata?.store_profile,...profile,'Full name':name,'Phone number':phone};
 const saved=await db.auth.updateUser({data:{store_profile:merged}});if(saved.error)throw saved.error;
 return merged;
}
function CompleteCustomerProfile({session,signOut,authBusy}){
 const initial=contactValues(session.user.user_metadata?.store_profile);
 const [name,N]=useState(initial.name),[phone,P]=useState(initial.phone),[saving,B]=useState(false),[message,M]=useState('');
 const lock=useRef(false);
 async function save(){if(lock.current||!validContact(name.trim(),phone.trim()))return;lock.current=true;B(true);M('');try{await saveCustomerContact(session.user.id,{'Full name':name.trim(),'Phone number':phone.trim()});}catch(e){M(e.message||'Unable to save your profile. Please try again.');}finally{lock.current=false;B(false);}}
 return <SafeAreaView style={s.safe} edges={Platform.OS==='web'?['top']:['top','bottom']}><StatusBar style="light"/><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView contentContainerStyle={[s.page,{flexGrow:1,justifyContent:'center',maxWidth:480,paddingBottom:32}]} keyboardShouldPersistTaps="handled"><View style={{alignItems:'center',gap:10,marginBottom:10}}><BrandMark size={74}/><Text style={s.wordmark}>ULTRA <Text style={s.red}>SNEAKERS</Text></Text></View><View style={s.summary}><Text style={s.h1}>Welcome to Ultra Sneakers</Text><Text style={s.muted}>Complete your profile to get started.</Text><CheckoutField label="Full name" value={name} onChange={N} placeholder="First and last name" maxLength={120} autoComplete="name" disabled={saving}/><CheckoutField label="Phone number" value={phone} onChange={P} placeholder="+1 (555) 123-4567" keyboardType="phone-pad" maxLength={40} autoComplete="tel" disabled={saving}/>{!!message&&<Text accessibilityRole="alert" style={s.notice}>{message}</Text>}<Action label={saving?'Saving…':'Save and continue'} icon="checkmark-circle-outline" disabled={saving||!validContact(name.trim(),phone.trim())} onPress={save}/><Action secondary label={authBusy?'Signing out…':'Sign out'} disabled={saving||authBusy} onPress={signOut}/></View></ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
function CustomerTierBadge({userId}){
 const [tier,T]=useState(null);
 useEffect(()=>{let active=true,running=false;
  T(null);
  async function refresh(){if(!active||running||!userId)return;running=true;try{const {data,error}=await db.rpc('get_my_customer_tier');if(active&&!error&&customerTier(data))T(data);}catch{}finally{running=false;}}
  const visible=()=>Platform.OS!=='web'?AppState.currentState==='active':typeof document==='undefined'||document.visibilityState==='visible';
  const tick=()=>{if(visible())refresh();};
  refresh();const timer=setInterval(tick,30000);const sub=AppState.addEventListener('change',state=>{if(state==='active')refresh();});
  if(Platform.OS==='web'&&typeof document!=='undefined')document.addEventListener('visibilitychange',tick);
  return()=>{active=false;clearInterval(timer);sub.remove();if(Platform.OS==='web'&&typeof document!=='undefined')document.removeEventListener('visibilitychange',tick);};
 },[userId]);
 const style=customerTier(tier);if(!style)return null;
 return <View accessible accessibilityLabel={style.label+' member'} style={[s.membershipBadge,{borderColor:style.color,backgroundColor:style.background}]}><Icon name={style.icon} size={17} color={style.color}/><Text style={[s.membershipBadgeLabel,{color:style.color}]}>{style.label} Member</Text></View>;
}
function AccountRecoveryHelp({kind,back}){
 const [name,N]=useState(''),[phone,P]=useState(''),[mail,E]=useState(''),[busy,B]=useState(false),[notice,M]=useState(''),[done,D]=useState(false);
 const lock=useRef(false);
 const valid=validContact(name.trim(),phone.trim())&&(!mail.trim()||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail.trim())&&mail.trim().length<=254);
 async function submit(){if(!valid||lock.current)return;lock.current=true;B(true);M('');try{const {data,error}=await db.rpc('submit_account_recovery_request',{p_full_name:name.trim(),p_phone:phone.trim(),p_contact_email:mail.trim(),p_kind:kind});if(error||data!==true)throw Error('Unable to submit right now. Please try again later.');D(true);}catch(e){M(e.message||'Please try again.');}finally{B(false);lock.current=false;}}
 return <View style={{gap:8}}>{done?<><Text style={s.h2}>Request received</Text><Text style={s.muted}>Our support team will review your request and may contact you to verify your identity. We cannot disclose account information until verification is complete.</Text><Action secondary label="Back to sign in" onPress={back}/></>:<><Text style={s.muted}>Enter your name and a phone number where we can reach you. Add an alternate email if available. Never share a password or verification code.</Text><CheckoutField label="Full name" value={name} onChange={N} maxLength={120} autoComplete="name" disabled={busy}/><CheckoutField label="Phone number" value={phone} onChange={P} maxLength={40} keyboardType="phone-pad" autoComplete="tel" disabled={busy}/><CheckoutField label="Contact email (optional)" value={mail} onChange={E} maxLength={254} keyboardType="email-address" autoCapitalize="none" disabled={busy}/>{!!notice&&<Text style={s.notice}>{notice}</Text>}<Action label={busy?'Submitting…':'Request account help'} disabled={busy||!valid} onPress={submit}/><Action secondary label="Back to sign in" disabled={busy} onPress={back}/></>}</View>;
}
function PasswordRecoveryScreen({ready,authorized,session,cancel,finish}){
 const [password,P]=useState(''),[confirm,C]=useState(''),[busy,B]=useState(false),[notice,N]=useState('');
 const lock=useRef(false);
 const canSave=!!authorized&&!!session&&password.length>=8&&password===confirm;
 async function save(){if(lock.current||!canSave)return;lock.current=true;B(true);N('');try{const {data,error}=await db.auth.getUser();if(error||data.user?.id!==session.user.id)throw Error('Recovery session expired. Request a new link.');const result=await db.auth.updateUser({password});if(result.error)throw result.error;P('');C('');await finish();}catch(e){N(e.message||'Unable to change password.');}finally{B(false);lock.current=false;}}
 return <SafeAreaView style={s.safe} edges={Platform.OS==='web'?['top']:['top','bottom']}><StatusBar style="light"/><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView contentContainerStyle={[s.page,{flexGrow:1,justifyContent:'center',maxWidth:480,paddingBottom:32}]} keyboardShouldPersistTaps="handled"><View style={{alignItems:'center',gap:10,marginBottom:10}}><BrandMark size={74}/><Text style={s.wordmark}>ULTRA <Text style={s.red}>SNEAKERS</Text></Text></View><View style={s.summary}><Text style={s.h1}>Reset your password</Text>{!ready?<ActivityIndicator color={COLORS.red}/>:!authorized||!session?<><Text style={s.notice}>This recovery link is invalid or expired. Request a new link.</Text><Action label="Request another link" onPress={cancel}/></>:<><Text style={s.muted}>Choose a new password with at least 8 characters.</Text><TextInput accessibilityLabel="New password" style={s.input} placeholder="New password" secureTextEntry autoComplete="new-password" value={password} onChangeText={P} editable={!busy}/><TextInput accessibilityLabel="Confirm password" style={s.input} placeholder="Confirm password" secureTextEntry autoComplete="new-password" value={confirm} onChangeText={C} editable={!busy}/>{!!notice&&<Text style={s.notice}>{notice}</Text>}<Action label={busy?'Updating…':'Update password'} disabled={busy||!canSave} onPress={save}/><Action secondary label="Cancel" disabled={busy} onPress={cancel}/></>}</View></ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
function AccountCenter({session,orders,orderLoading,orderError,signOut,authBusy,openSupport,openRequests,checkoutConfig,initialOrders=false,initialWallet=false,orderFocus=null,onPullScope,summaryRefreshRef,onReceived}){
 const [page,P]=useState(orderFocus?'orders':initialWallet?'payment':initialOrders?'orders':''),[filter,F]=useState('All orders'),[query,Q]=useState(orderFocus?.number||''),[busy,B]=useState(false),[notice,N]=useState(''),[mail,E]=useState(''),[password,W]=useState('');
 useEffect(()=>{if(orderFocus){P('orders');F('All orders');Q(orderFocus.number||'');}},[orderFocus]);
 useEffect(()=>{onPullScope?.(!busy&&(!page||page==='orders'));return()=>onPullScope?.(false);},[page,busy,onPullScope]);
 const [profile,S]=useState(()=>session.user.user_metadata?.store_profile||{});
 const [draftProfile,DP]=useState(profile),[addressList,AL]=useState(()=>savedAddresses(session.user.user_metadata)),[draftAddress,DA]=useState(()=>addressOnly({})),[editingAddress,EA]=useState(false);
 function editAddress(){DA(addressOnly({}));EA(true);N('');}
 async function saveAddress(a){if(!completeAddress(a)){N('Confirm a complete address and ZIP code.');return;}B(true);N('');try{
  const {next,merged}=await persistDefaultAddress(a);
  AL(next);S(merged);EA(false);N('Default shipping address saved.');
 }catch(e){N(e.message||'Unable to save address.');}finally{B(false);}}

 const [avatar,U]=useState(()=>session.user.user_metadata?.store_avatar||null);
 async function saveAvatar(value){B(true);N('');try{const {error}=await db.auth.updateUser({data:{store_avatar:value}});if(error)throw error;U(value);N(value?'Profile photo saved.':'Profile photo removed.');}catch(e){N(e.message);}finally{B(false);}}
 function chooseAvatar(){if(busy)return;if(Platform.OS!=='web'){N('Photo selection is currently available in the web app.');return;}const input=document.createElement('input');input.type='file';input.accept='image/*';input.onchange=async()=>{const file=input.files?.[0];if(!file)return;if(file.size>20*1024*1024){N('Choose a photo under 20 MB.');return;}B(true);N('');let url;try{url=globalThis.URL.createObjectURL(file);const img=await new Promise((resolve,reject)=>{const i=document.createElement('img');i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Unable to open this photo. Try JPG or PNG.'));i.src=url;});const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const size=Math.min(img.naturalWidth,img.naturalHeight);canvas.getContext('2d').drawImage(img,(img.naturalWidth-size)/2,(img.naturalHeight-size)/2,size,size,0,0,128,128);let value=canvas.toDataURL('image/jpeg',0.65);if(value.length>18000)value=canvas.toDataURL('image/jpeg',0.4);if(value.length>18000)throw Error('Photo too complex. Choose another image.');await saveAvatar(value);}catch(e){N(e.message);B(false);}finally{if(url)globalThis.URL.revokeObjectURL(url);}};input.click();}
 const avatarView=(size)=><Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" disabled={busy} onPress={chooseAvatar} style={{width:size,height:size,alignItems:'center',justifyContent:'center'}}>{avatar?<Image source={{uri:avatar}} style={{width:size,height:size,borderRadius:size/2}}/>:<Icon name="person-circle-outline" size={size} color={COLORS.red}/>}<View style={{position:'absolute',right:0,bottom:0,backgroundColor:COLORS.action,borderRadius:14,padding:5}}><Icon name="camera" color="white" size={15}/></View></Pressable>;
 const fields=['Full name','Username','Phone number','Street address','Apartment / Unit','City','State','ZIP code','Country'];
 const menu=[['person-outline','Personal information','profile'],['location-outline','Shipping address','address'],['card-outline','Payment methods','payment'],['shield-checkmark-outline','Account security','security'],['headset-outline','Customer support','support'],['document-text-outline','Terms & Conditions','terms'],['lock-closed-outline','Privacy Policy','privacy']];
 async function save(){B(true);N('');try{const user=await db.auth.getUser();if(user.error)throw user.error;const merged={...user.data.user.user_metadata?.store_profile,...Object.fromEntries(fields.slice(0,3).map(k=>[k,String(draftProfile[k]||'').trim()]))};const saved=await saveCustomerContact(session.user.id,merged);S(saved);DP(saved);N('Information saved.');}catch(e){N(e.message);}finally{B(false);}}
 async function security(kind){B(true);N('');try{if(kind==='password'&&password.length<8)throw Error('Use at least 8 characters.');if(kind==='email'&&!mail.trim())throw Error('Enter your new email.');const {error}=await db.auth.updateUser(kind==='email'?{email:mail.trim()}:{password});if(error)throw error;N(kind==='email'?'Check your email to confirm the change.':'Password updated.');W('');}catch(e){N(e.message);}finally{B(false);}}
 function go(p){N('');EA(false);if(p!=='orders')Q('');if(p==='profile')DP(profile);if(p==='support')openSupport();else P(p);}
 const tabs=['All orders','Processing','Shipped','Delivered','Returns'];
 const visible=orders.filter(o=>{const status=String(o.status).toLowerCase();return (filter==='All orders'||(filter==='Processing'?['pending','processing','confirmed','paid','preparing'].includes(status):filter==='Returns'?/return|refund/.test(status):filter==='Shipped'?['shipped','out_for_delivery'].includes(status):status===filter.toLowerCase()))&&String(o.order_number).toLowerCase().includes(query.toLowerCase());});
 return <View style={{gap:12}}>{page?<><Pressable onPress={()=>go('')}><Text style={s.red}>‹ Back to account</Text></Pressable><Text style={s.h1}>{page==='orders'?'Your orders':menu.find(x=>x[2]===page)?.[1]}</Text></>:<><View style={s.summary}><View style={{flexDirection:'row',alignItems:'center',gap:12}}>{avatarView(72)}<View style={{flex:1}}><Text style={s.h2}>{profile['Full name']||profile.Username||'My Profile'}</Text><CustomerTierBadge key={session.user.id} userId={session.user.id}/><Text style={s.small}>{session.user.email}</Text><Pressable onPress={()=>go('profile')}><Text style={s.red}>Edit profile ›</Text></Pressable></View><Pressable onPress={()=>go('security')}><Icon name="settings-outline" size={26}/></Pressable></View></View><SpecialRequestsSummary db={db} session={session} onOpen={openRequests} refreshRef={summaryRefreshRef}/><View style={s.summary}><View style={s.sectionRow}><Text style={s.h2}>My orders</Text><Pressable onPress={()=>{F('All orders');go('orders');}}><Text style={s.red}>View all ›</Text></Pressable></View><View style={{flexDirection:'row',justifyContent:'space-between'}}>{tabs.slice(1).map((t,i)=><Pressable key={t} onPress={()=>{F(t);go('orders');}} style={{alignItems:'center',gap:6,flex:1}}><Icon name={['cube-outline','car-outline','checkmark-circle-outline','return-up-back-outline'][i]} size={25}/><Text style={s.small}>{t}</Text></Pressable>)}</View></View><View style={s.summary}>{menu.map(([icon,label,p])=><Pressable key={p} onPress={()=>go(p)} style={{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:14,borderBottomWidth:1,borderColor:COLORS.line}}><Icon name={icon} size={23}/><Text style={{flex:1,color:COLORS.text,fontSize:16}}>{label}</Text><Icon name="chevron-forward" size={18}/></Pressable>)}</View><Action secondary label={authBusy?'Signing out…':'Sign out'} disabled={authBusy} onPress={signOut}/></>}
 {page==='profile'&&<><View style={s.summary}><View style={{alignItems:'center',gap:10,padding:12}}>{avatarView(100)}<CustomerTierBadge key={session.user.id} userId={session.user.id}/><Action secondary label="Change profile photo" disabled={busy} onPress={chooseAvatar}/>{!!avatar&&<Action secondary label="Remove photo" disabled={busy} onPress={()=>saveAvatar(null)}/>}</View><Text style={s.h2}>Saved information</Text>{fields.slice(0,3).map(k=><View key={k} style={{gap:4}}><Text style={s.small}>{k}</Text><Text style={s.label}>{profile[k]||'Not provided'}</Text></View>)}</View><View style={s.summary}><Text style={s.h2}>Edit personal information</Text>{fields.slice(0,3).map(k=><CheckoutField key={k} label={k} value={draftProfile[k]||''} onChange={v=>DP(old=>({...old,[k]:v}))} disabled={busy}/>)}<Action label="Save changes" disabled={busy} onPress={save}/></View></>}
 {page==='address'&&<><View style={s.summary}><View style={s.sectionRow}><Text style={s.h2}>Saved shipping address</Text><Icon name="location-outline" color={COLORS.red}/></View>{addressList.length?<><Text style={{color:COLORS.green,fontSize:13,fontWeight:'700'}}>DEFAULT ADDRESS</Text><AddressCard address={addressList[0]}/></>:<Text style={s.muted}>No shipping address saved yet.</Text>}</View>{addressList.length>1&&<View style={s.summary}><Text style={s.h2}>Other saved addresses</Text>{addressList.slice(1).map((a,i)=><View key={i} style={{gap:7}}><AddressCard address={a}/><Action secondary label="Use as default" disabled={busy} onPress={()=>saveAddress(a)}/></View>)}</View>}<View style={s.summary}>{!editingAddress?<Action secondary label={addressList.length?'Change / add address':'Add shipping address'} icon="add-circle-outline" disabled={busy} onPress={editAddress}/>:<><Text style={s.h2}>New shipping address</Text><AddressEditor address={draftAddress} onChange={(k,v)=>DA(old=>({...old,[k]:v}))} onSelect={a=>DA(addressOnly(a))} disabled={busy} token={session.access_token}/><Action label="Confirm and save address" icon="checkmark-circle-outline" disabled={busy||!completeAddress(draftAddress)} onPress={()=>saveAddress(draftAddress)}/><Action secondary label="Cancel" disabled={busy} onPress={()=>EA(false)}/></>}</View></>}

 {page==='security'&&<View style={s.summary}><Text style={s.label}>Current email: {session.user.email}</Text><CheckoutField label="New email" value={mail} onChange={E} keyboardType="email-address" autoCapitalize="none"/><Action label="Change email" disabled={busy} onPress={()=>security('email')}/><Text style={s.label}>New password</Text><TextInput style={s.input} secureTextEntry value={password} onChangeText={W} placeholder="At least 8 characters"/><Action label="Change password" disabled={busy} onPress={()=>security('password')}/></View>}
 {page==='payment'&&<><WalletPanel/><View style={s.summary}><Text style={s.h2}>Other payment methods</Text><Text style={s.muted}>Apple Pay and Google Pay are offered on supported devices at checkout.</Text></View></>}
 {['terms','privacy'].includes(page)&&<View style={s.summary}><StorePolicyContent kind={page}/><Action label="Contact support" secondary onPress={openSupport}/></View>}
 {page==='orders'&&<>{initialOrders&&<Text style={s.notice}>Check your order status below. Stripe confirmation can take a moment; refresh the page if necessary.</Text>}<TextInput style={s.input} placeholder="Search order number" value={query} onChangeText={Q}/><ScrollView horizontal showsHorizontalScrollIndicator={false}>{tabs.map(t=><Pressable key={t} onPress={()=>F(t)} style={{padding:12,borderBottomWidth:2,borderColor:filter===t?COLORS.red:'transparent'}}><Text style={{color:filter===t?COLORS.red:COLORS.muted,fontWeight:'700'}}>{t}</Text></Pressable>)}</ScrollView>{orderLoading?<ActivityIndicator/>:orderError?<Text style={s.notice}>{orderError}</Text>:!visible.length?<Text style={s.muted}>No orders found.</Text>:visible.map(o=><View key={o.id} style={s.summary}><Text style={s.h2}>{o.order_number}</Text><Text style={s.price}>{CASH(o.total_cents)}</Text><Text style={s.label}>{String(o.status).replaceAll('_',' ')} · {o.payment_status}</Text>{o.status==='pending'&&o.payment_status==='unpaid'&&stripeMethod(o.payment_method)&&(Platform.OS==='web'&&!o.payment_reference?.startsWith('cs_')?<DirectOrderPay order={o}/>:<StripePay orderId={o.id}/>)}{o.tracking_number&&<Text style={s.muted}>{o.shipping_carrier||'Tracking'}: {o.tracking_number}</Text>}{o.estimated_delivery_at&&<Text style={s.muted}>Estimated delivery: {new Date(o.estimated_delivery_at).toLocaleDateString()}</Text>}<ReceiptConfirmation db={db} order={o} onReceived={onReceived}/><DeliveredReviews db={db} order={o} fullName={profile['Full name']}/></View>)}</>}
 {!!notice&&<Text style={s.notice}>{notice}</Text>}</View>;
}

const ProductCard=memo(function ProductCard({p,w,isFavorite,onFavorite,onOpen,priority}){
  const hasStock=p.has_stock,hasPre=p.has_preorder;
  return <View style={[s.productCard,{width:w}]}>
   <Pressable accessibilityRole="button" accessibilityLabel={'View '+p.name} onPress={()=>onOpen(p)} style={s.productPhotoWrap}><ProductImage uri={firstImage(p)} style={s.productPhoto} cardPriority={priority}/></Pressable>
   <Pressable accessibilityRole="button" accessibilityLabel={isFavorite?'Remove from favorites':'Add to favorites'} style={s.heart} onPress={()=>onFavorite(p.id)}><Icon name={isFavorite?'heart':'heart-outline'} color={isFavorite?COLORS.red:COLORS.text}/></Pressable>
   <Pressable onPress={()=>onOpen(p)} style={s.productText}><Text style={s.brandLabel} numberOfLines={1}>{p.brand||sectionNames[editorKind(p)]}</Text><Text style={s.productName} numberOfLines={2}>{p.name}</Text><Text style={s.price}>{CASH(p.price_cents)}</Text><View style={s.productMeta}><View style={[s.stockDot,{backgroundColor:hasStock?COLORS.green:hasPre?COLORS.amber:COLORS.muted}]}/><Text style={[s.availability,{color:hasStock?COLORS.green:hasPre?COLORS.amber:COLORS.muted}]}>{hasStock?'In stock':hasPre?'Pre-order':'Unavailable'}</Text></View>{p.shipping_included&&<View style={s.productMeta}><Icon name="car-outline" size={14} color={COLORS.muted}/><Text style={s.shippingText}>Shipping included</Text></View>}</Pressable>
  </View>;
 });

function Store(){
 const safeInsets=useSafeAreaInsets();
 const [visualSearchOpen,setVisualSearchOpen]=useState(false);
 const [storeNotificationsOpen,setStoreNotificationsOpen]=useState(false);
 const [supportOpen,setSupportOpen]=useState(false),[supportContext,setSupportContext]=useState(null),[specialFocus,setSpecialFocus]=useState('');
 const [specialMode,setSpecialMode]=useState('new'),[specialBack,setSpecialBack]=useState('home');
 const [colorRequestOpen,setColorRequestOpen]=useState(false),[pendingColorProduct,setPendingColorProduct]=useState('');
 const [orderFocus,setOrderFocus]=useState(null);
 const [heroBanner,setHeroBanner]=useState(null);
 const heroRefreshRef=useRef(null),advertisementRefreshRef=useRef(null),ordersRefreshRef=useRef(null),summaryRefreshRef=useRef(null),specialRefreshRef=useRef(null),pullRunRef=useRef(false);
 const [accountPullAllowed,setAccountPullAllowed]=useState(false),[specialPullAllowed,setSpecialPullAllowed]=useState(false);
 useEffect(()=>{if(!db)return;let live=true,running=null;function load(){if(!live)return Promise.resolve();if(running)return running;running=(async()=>{try{const {data,error}=await db.from('advertisements').select('id,title,description,media_url,button_text,button_url').eq('active',true).eq('sort_order',2147483000).order('updated_at',{ascending:false}).limit(1);if(live&&!error)setHeroBanner(data?.[0]||null);}catch{}})().finally(()=>{running=null;});return running;}heroRefreshRef.current=load;load();const timer=setInterval(load,15000);return()=>{live=false;clearInterval(timer);if(heroRefreshRef.current===load)heroRefreshRef.current=null;};},[]);
 let heroConfig=null;try{if(heroBanner){const v=JSON.parse(heroBanner.description||'{}');heroConfig={subtitle:typeof v.subtitle==='string'?v.subtitle:'ULTRA COLLECTION',color:['#ffe7eb','#dbeafe','#dcfce7','#ffffff','#fef3c7'].includes(v.color)?v.color:'#ffe7eb'};}}catch{}
 function heroNavigate(url){
  if(url){try{
   const u=new globalThis.URL(url,'https://ultra-sneakers.pages.dev');
   if(u.origin==='https://ultra-sneakers.pages.dev'&&u.pathname==='/'){
    const offerId=u.searchParams.get('offer');if(offerId){openSharedOffer(offerId);return;}
    clearCatalogFilters();navigate('shop');
    const id=u.searchParams.get('product');
    if(id){setRequestedProduct(id);return;}
    setSearch(u.searchParams.get('q')||'');return;
   }
   if(['https:','http:'].includes(u.protocol)){Linking.openURL(u.href).catch(()=>{});return;}
  }catch{}}
  clearCatalogFilters();navigate('shop');
 }

 const {width}=useWindowDimensions();
 const [stripeReturn]=useState(()=>{try{return Platform.OS==='web'&&['success','cancel'].includes(new globalThis.URL(window.location.href).searchParams.get('stripe_return'));}catch{return false;}});
 const [walletReturn]=useState(()=>{try{return Platform.OS==='web'&&new globalThis.URL(window.location.href).searchParams.has('wallet_return');}catch{return false;}});
 const [tab,setTab]=useState(stripeReturn||walletReturn||authReturn?'account':'home'),[products,setProducts]=useState([]),[busy,setBusy]=useState(true),[catalogReady,setCatalogReady]=useState(false),[error,setError]=useState('');
 const [catalogVersion,setCatalogVersion]=useState(0),[detailRequest,setDetailRequest]=useState(0),[cartRequest,setCartRequest]=useState(0);
 const [detailResult,setDetailResult]=useState(null),[cartResult,setCartResult]=useState(null);
 const [search,setSearch]=useState(''),[brand,setBrand]=useState(''),[model,setModel]=useState(''),[category,setCategory]=useState('all'),[sort,setSort]=useState('featured'),[favorites,setFavorites]=useState([]),[cart,setCart]=useState([]),[hydrated,setHydrated]=useState(false);
 const [visibleLimit,setVisibleLimit]=useState(24);
 useEffect(()=>setVisibleLimit(24),[tab,brand,model,search,category,sort]);
 const [directPurchase,setDirectPurchase]=useState(null);
 const [requestedProduct,setRequestedProduct]=useState(''),[storeLinkNotice,setStoreLinkNotice]=useState('');
 const [sharedOfferId,setSharedOfferId]=useState(''),[pendingSharedOffer,setPendingSharedOffer]=useState('');
 const [bagFilter,setBagFilter]=useState('all'),[quantityLine,setQuantityLine]=useState(null),[bagSummaryOpen,setBagSummaryOpen]=useState(false);
 const [requestedSizeGroup,setRequestedSizeGroup]=useState('');
 const [selectedPhotoUrl,setSelectedPhotoUrl]=useState(''),[photoReferenceConfirmed,setPhotoReferenceConfirmed]=useState(false),[manualColorOnly,setManualColorOnly]=useState(false),[photoExplicitConfirmed,setPhotoExplicitConfirmed]=useState(false),[colorExpanded,setColorExpanded]=useState(false),[sizeExpanded,setSizeExpanded]=useState(false);
 const [selectedProduct,setSelectedProduct]=useState(null),[photo,setPhoto]=useState(0),[gender,setGender]=useState(''),[color,setColor]=useState(''),[variantId,setVariantId]=useState(''),[fulfillment,setFulfillment]=useState('stock'),[quantity,setQuantity]=useState(1),[detailMsg,setDetailMsg]=useState('');
 const [session,setSession]=useState(null),[authReady,setAuthReady]=useState(!db),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[register,setRegister]=useState(false),[authBusy,setAuthBusy]=useState(false),[authMsg,setAuthMsg]=useState(authReturn==='expired'?'This email link is invalid or expired. Sign in with your email and password.':'');
 const profileRequired=!!session?.user&&!hasContact(session.user);
 useEffect(()=>{if(pendingSharedOffer&&authReady&&session?.user?.id&&!profileRequired){setSharedOfferId(pendingSharedOffer);setPendingSharedOffer('');navigate('shared');}},[pendingSharedOffer,session?.user?.id,profileRequired,authReady]);
 const [recoveryOpen,setRecoveryOpen]=useState(authReturn==='recovery'||!!observedRecoveryUser),[recoveryUser,setRecoveryUser]=useState(observedRecoveryUser),[resetSent,setResetSent]=useState(false);
 const [authMode,setAuthMode]=useState('password'),[otpStage,setOtpStage]=useState(false),[otpCode,setOtpCode]=useState(''),[otpMail,setOtpMail]=useState(''),[resendAt,setResendAt]=useState(0),[authClock,setAuthClock]=useState(Date.now());
 useEffect(()=>{if(!otpStage)return;const t=setInterval(()=>setAuthClock(Date.now()),1000);return()=>clearInterval(t);},[otpStage]);
 const [orders,setOrders]=useState([]),[orderLoading,setOrderLoading]=useState(false),[orderError,setOrderError]=useState('');
 const [checkoutConfig,setCheckoutConfig]=useState(null),[configBusy,setConfigBusy]=useState(!!db),[configError,setConfigError]=useState('');
 const loadSequence=useRef(0),configSequence=useRef(0),mounted=useRef(true),scroll=useRef(null);
 const checkoutRedirect=useRef(false),navigationLock=useRef(false),currentUserRef=useRef(null);
 const productMap=useMemo(()=>new Map(products.map(p=>[p.id,p])),[products]);

 useEffect(()=>{
  if(Platform.OS!=='web'||typeof window==='undefined')return;
  try{const u=new globalThis.URL(window.location.href);if(u.searchParams.has('stripe_return')||u.searchParams.has('wallet_return')){for(const key of ['stripe_return','wallet_return','payment_intent','payment_intent_client_secret','setup_intent','setup_intent_client_secret','redirect_status'])u.searchParams.delete(key);window.history.replaceState(null,'',u.href);}else if(u.searchParams.has('product')||u.searchParams.has('q')||u.searchParams.has('offer'))heroNavigate(u.href);}catch{}
 },[]);
 useEffect(()=>{
  if(!requestedProduct||busy)return;
  if(!catalogReady){if(error)setStoreLinkNotice('Unable to load the advertised product. Refresh the collection to try again.');return;}
  const p=productMap.get(requestedProduct);
  setRequestedProduct('');
  if(!p){setStoreLinkNotice('This advertised product is no longer available. Explore the current collection.');return;}
  setStoreLinkNotice('');openProduct(p);
 },[requestedProduct,busy,catalogReady,productMap,error]);

 const brands=useMemo(()=>categoryOptions(['Nike','Adidas','Louis Vuitton','Alo Yoga','lululemon',...products.map(p=>p.brand).sort((a,b)=>String(a||'').localeCompare(String(b||'')))]),[products]);
 const models=useMemo(()=>brand?categoryOptions(products.filter(p=>categoryKey(p.brand)===brand).map(productModel).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))):[],[products,brand]);
 const chosenBrand=brands.find(b=>b.key===brand)?.label||'';
 const chosenModel=models.find(m=>m.key===model)?.label||'';
 useEffect(()=>{if(brand&&!brands.some(b=>b.key===brand)){setBrand('');setModel('');}else if(model&&!models.some(m=>m.key===model))setModel('');},[brand,model,brands,models]);
 function selectBrand(key){setBrand(key);setModel('');setSearch('');setCategory('all');}
 function clearCatalogFilters(){setBrand('');setModel('');setSearch('');setCategory('all');setSort('featured');}
 const catalog=useMemo(()=>{
  const matches=products.filter(p=>{
   const matching=category==='all'||(storefrontSections.includes(category)?inStorefrontSection(p,category):matchesAvailability(p,category));
   return matching&&(!brand||categoryKey(p.brand)===brand)&&(!model||categoryKey(productModel(p))===model)&&[p.name,p.brand,p.model,p.category,p.product_type].some(x=>String(x||'').toLowerCase().includes(search.trim().toLowerCase()));
  });
  return sort==='low'?matches.sort((a,b)=>a.price_cents-b.price_cents):sort==='high'?matches.sort((a,b)=>b.price_cents-a.price_cents):matches;
 },[products,brand,model,search,category,sort]);
 const heroProduct=products.find(firstImage);
 const count=cart.reduce((n,l)=>n+l.quantity,0);
 const detail=productMap.get(selectedProduct);
 const detailCurrent=detailResult?.id===selectedProduct&&detailResult?.version===catalogVersion&&detailResult?.attempt===detailRequest;
 const detailReady=detailCurrent&&detailResult.status==='ready';
 const detailError=detailCurrent&&detailResult.status==='error'?detailResult.message:'';
 const options=detailReady?detailResult.rows:emptyVariants;
 const cartKeyForLookup=useMemo(()=>cartVariantKey(cart),[cart]);
 const cartCurrent=cartResult?.key===cartKeyForLookup&&cartResult?.version===catalogVersion&&cartResult?.attempt===cartRequest;
 const cartReady=cart.length===0||cartCurrent&&cartResult.status==='ready';
 const cartError=cartCurrent&&cartResult.status==='error'?cartResult.message:'';
 const variantMap=useMemo(()=>new Map((cartReady?cartResult?.rows||[]:[]).map(v=>[v.id,v])),[cartReady,cartResult]);

 const selectedPhotoMatch=useMemo(()=>selectedPhotoUrl?photoMatch(detail,options,selectedPhotoUrl):null,[selectedPhotoUrl,detail,options]);
 const eligibleOptions=useMemo(()=>photoEligibleVariants(options,selectedPhotoMatch),[options,selectedPhotoMatch]);
 const genderOptions=useMemo(()=>unique(eligibleOptions.map(v=>v.gender)),[eligibleOptions]);
 const colorOptions=useMemo(()=>unique(eligibleOptions.filter(v=>!gender||v.gender===gender).map(v=>v.color)),[eligibleOptions,gender]);
 const detailKind=editorKind(detail);
 const sizeOptions=useMemo(()=>(selectedPhotoUrl&&colorOptions.length&&!color?[]:eligibleOptions.filter(v=>(!gender||v.gender===gender)&&(!color||v.color===color))).sort((a,b)=>sizeSort(a.size_label,b.size_label,detailKind)),[selectedPhotoUrl,colorOptions.length,color,eligibleOptions,gender,detailKind]);
 const chosen=sizeOptions.find(v=>v.id===variantId);
 const detailImages=useMemo(()=>catalogPhotos(detail,options),[detail,options]);
 const selectedImageIndex=detailImages.indexOf(selectedPhotoUrl);
 const galleryPhotoIndex=selectedImageIndex>=0?selectedImageIndex:boundedPhotoIndex(photo,detailImages.length);
 const viewedPhotoUrl=detailImages[galleryPhotoIndex];
 const allColorOptions=useMemo(()=>unique(options.filter(v=>!gender||v.gender===gender).map(v=>v.color)),[options,gender]);
 const dropdownColors=unique([color,...allColorOptions].filter(c=>allColorOptions.includes(c)));
 const photoReady=(manualColorOnly||!viewedPhotoUrl||selectedPhotoUrl===viewedPhotoUrl)&&canBuyPhoto(selectedPhotoMatch,chosen,photoReferenceConfirmed);
 const shoeDetail=isShoeProduct(detail),sizeGroupReady=!shoeDetail||sizeGroupValid(requestedSizeGroup);
 const photoSelectionFields={...(selectedPhotoUrl?{selectedPhotoUrl,photoReferenceConfirmed}:{}),...(shoeDetail&&sizeGroupValid(requestedSizeGroup)?{requestedSizeGroup}:{})};
 const displayedSize=chosen?formatRequestedSize(chosen.size_label,shoeDetail?requestedSizeGroup:null).replace(/^Size /,''):(shoeDetail&&requestedSizeGroup?sizeGroupLabel(requestedSizeGroup)+' · Choose size':'Choose a size');
 const cartRows=useMemo(()=>cart.map(l=>({ ...l,p:productMap.get(l.productId),v:variantMap.get(l.variantId) })),[cart,productMap,variantMap]);
 const groupReady=l=>!isShoeProduct(l.p)||sizeGroupValid(l.requestedSizeGroup);
 const validRow=l=>groupReady(l)&&!!l.p&&!!l.v&&l.v.product_id===l.productId&&(l.kind==='preorder'?l.v.allow_preorder&&skuUnits(cart.filter(r=>r.selected!==false),l.variantId,l.kind)<=99:l.quantity<=l.v.stock&&skuUnits(cart.filter(r=>r.selected!==false),l.variantId,l.kind)<=l.v.stock);
 const selectedCart=useMemo(()=>cart.filter(l=>l.selected!==false),[cart]);
 const checkoutCart=useMemo(()=>directPurchase?[directPurchase]:selectedCart,[directPurchase,selectedCart]);
 const selectedRows=cartRows.filter(l=>l.selected!==false),otherRows=cartRows.filter(l=>l.selected===false);
 const shipsFree=l=>l.p?.shipping_included===true;
 const freeRows=cartRows.filter(shipsFree),stockRows=cartRows.filter(l=>l.kind==='stock'),preorderRows=cartRows.filter(l=>l.kind==='preorder');
 const units=rows=>rows.reduce((n,l)=>n+l.quantity,0);
 const selectedCount=units(selectedRows),subtotal=selectedRows.reduce((n,l)=>n+(l.p?l.p.price_cents*l.quantity:0),0);
 const allSelected=cart.length>0&&otherRows.length===0;
 const bagFilters=[['all','All',count],['selected','Selected',selectedCount],['unselected','Unselected',units(otherRows)],['shipping','Free shipping',units(freeRows)],['stock','In stock',units(stockRows)],['preorder','Pre-order',units(preorderRows)]];
 const visibleBagRows=bagFilter==='selected'?selectedRows:bagFilter==='unselected'?otherRows:bagFilter==='shipping'?freeRows:bagFilter==='stock'?stockRows:bagFilter==='preorder'?preorderRows:cartRows;
 const visibleSelected=visibleBagRows.filter(l=>l.selected!==false),visibleOther=visibleBagRows.filter(l=>l.selected===false);
 const quantityRow=cartRows.find(l=>l.id===quantityLine);
 const quantityLimit=quantityRow?.p?available(quantityRow.v,quantityRow.kind,skuUnits(cart,quantityRow.variantId,quantityRow.kind,quantityRow.id)):0;
 const canCheckout=hydrated&&catalogReady&&cartReady&&!busy&&!error&&authReady&&selectedCount>0&&selectedCount<=100&&selectedRows.length<=50&&selectedRows.every(validRow);
 const bagCurrency=checkoutConfig?.currency||'USD';
 const bagMoney=n=>checkoutMoney(n,bagCurrency);

 async function loadCheckoutConfig(){
  if(!db){setConfigBusy(false);setConfigError('Store connection is not configured.');return;}
  const run=++configSequence.current;
  setConfigBusy(true);setConfigError('');
  try{
   const {data,error}=await db.rpc('get_customer_checkout_config');
   if(error)throw error;
   if(!data||typeof data.checkout_enabled!=='boolean'||typeof data.maintenance_mode!=='boolean'||!Array.isArray(data.payment_methods))throw new Error('Invalid store checkout configuration.');
   if(mounted.current&&run===configSequence.current)setCheckoutConfig(data);
  }catch(e){if(mounted.current&&run===configSequence.current){setCheckoutConfig(null);setConfigError(checkoutError(e));}}
  finally{if(mounted.current&&run===configSequence.current)setConfigBusy(false);}
 }
 async function loadCatalog(){
  if(!db){setBusy(false);setError('Store connection is not configured.');return;}
  const run=++loadSequence.current;
  setBusy(true);setError('');
  try{
   const p=await getCatalog(db);
   if(!mounted.current||run!==loadSequence.current)return;
   setProducts(p);setCatalogVersion(v=>v+1);setCatalogReady(true);return p;
  }catch(e){if(mounted.current&&run===loadSequence.current)setError(e.message||'Unable to load the catalog.');}
  finally{if(mounted.current&&run===loadSequence.current)setBusy(false);}
 }
 useEffect(()=>{
  if(!db||!catalogReady||!selectedProduct)return;
  let keep=true;const id=selectedProduct,version=catalogVersion,attempt=detailRequest;
  setDetailResult({id,version,attempt,status:'loading',rows:[]});
  getProductVariants(db,id).then(rows=>{
   if(!keep||!mounted.current)return;
   const valid=rows.filter(v=>v.product_id===id);
   setDetailResult({id,version,attempt,status:'ready',rows:valid});
  }).catch(e=>{if(keep&&mounted.current)setDetailResult({id,version,attempt,status:'error',rows:[],message:e.message||'Unable to load sizes.'});});
  return()=>{keep=false;};
 },[selectedProduct,catalogVersion,detailRequest,catalogReady]);
 useEffect(()=>{
  if(!detailReady||!detail)return;
  const nextUri=manualColorOnly?'':(viewedPhotoUrl||'');
  const changed=nextUri!==selectedPhotoUrl;
  if(changed){setSelectedPhotoUrl(nextUri);setPhotoExplicitConfirmed(false);}
  applyGalleryChoice(nextUri,changed);
 },[detailReady,detailResult,detail?.id,viewedPhotoUrl,selectedPhotoUrl,manualColorOnly]);
 useEffect(()=>{
  if(!db||!hydrated||!catalogReady)return;
  let keep=true;const key=cartKeyForLookup,version=catalogVersion,attempt=cartRequest;
  if(!key){setCartResult({key,version,attempt,status:'ready',rows:[]});return;}
  setCartResult({key,version,attempt,status:'loading',rows:[]});
  getCartVariants(db,key).then(rows=>{if(keep&&mounted.current)setCartResult({key,version,attempt,status:'ready',rows});}).catch(e=>{if(keep&&mounted.current)setCartResult({key,version,attempt,status:'error',rows:[],message:e.message||'Unable to check cart availability.'});});
  return()=>{keep=false;};
 },[cartKeyForLookup,catalogVersion,cartRequest,catalogReady,hydrated]);
 useEffect(()=>{
  mounted.current=true;let keep=true;
  Promise.all([AsyncStorage.getItem(STORAGE),AsyncStorage.getItem(FAVS)]).then(([a,b])=>{
   if(!keep)return;
   try{const rows=JSON.parse(a||'[]');if(Array.isArray(rows))setCart(rows.filter(x=>x&&typeof x.productId==='string'&&typeof x.variantId==='string'&&['stock','preorder'].includes(x.kind)&&Number.isSafeInteger(x.quantity)&&x.quantity>0));}catch{}
   try{const rows=JSON.parse(b||'[]');if(Array.isArray(rows))setFavorites(rows.filter(x=>typeof x==='string'));}catch{}
  }).catch(()=>{}).finally(()=>{if(keep)setHydrated(true);});
  loadCatalog();loadCheckoutConfig();
  return()=>{keep=false;mounted.current=false;loadSequence.current++;configSequence.current++;};
 },[]);
 useEffect(()=>{if(hydrated)AsyncStorage.setItem(STORAGE,JSON.stringify(cart)).catch(()=>{});},[cart,hydrated]);
 useEffect(()=>{if(hydrated)AsyncStorage.setItem(FAVS,JSON.stringify(favorites)).catch(()=>{});},[favorites,hydrated]);
 useEffect(()=>{
  if(!db)return;
  let keep=true;
  db.auth.getSession().then(({data,error})=>{if(keep){currentUserRef.current=data?.session?.user?.id||null;setSession(data?.session||null);if(observedRecoveryUser&&observedRecoveryUser===data?.session?.user?.id){setRecoveryOpen(true);setRecoveryUser(observedRecoveryUser);setTab('account');}if(error)setAuthMsg(error.message);setAuthReady(true);}}).catch(e=>{if(keep){setAuthReady(true);setAuthMsg(e.message);}});
  const {data:{subscription}}=db.auth.onAuthStateChange((event,next)=>{if(keep){currentUserRef.current=next?.user?.id||null;setSession(next);setAuthReady(true);if(event==='PASSWORD_RECOVERY'&&next?.user?.id){setRecoveryOpen(true);setRecoveryUser(next.user.id);setTab('account');}else if(event==='SIGNED_OUT'){setRecoveryUser(null);}}});
  // On the web Supabase already manages token refresh and tab visibility.
  if(Platform.OS==='web'){
   const onVisible=()=>{if(document.visibilityState==='visible'){loadCheckoutConfig();}};
   if(typeof document!=='undefined')document.addEventListener('visibilitychange',onVisible);
   return()=>{keep=false;subscription.unsubscribe();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',onVisible);};
  }
  if(AppState.currentState==='active')db.auth.startAutoRefresh();
  const listener=AppState.addEventListener('change',state=>{if(state==='active'){db.auth.startAutoRefresh();loadCheckoutConfig();}else db.auth.stopAutoRefresh();});
  return()=>{keep=false;subscription.unsubscribe();listener.remove();db.auth.stopAutoRefresh();};
 },[]);
 useEffect(()=>{
  let keep=true;setOrders([]);setOrderError('');
  if(!db||!session?.user?.id||tab!=='account'){setOrderLoading(false);return;}
  let timer, attempts=0,running=null;
  const refreshOrders=()=>{
   if(!keep)return Promise.resolve();if(running)return running;clearTimeout(timer);setOrderLoading(true);
   running=(async()=>{
   try{
    const fields='id,order_number,created_at,status,payment_status,payment_method,payment_reference,total_cents,shipping_carrier,tracking_number,estimated_delivery_at,delivered_at,customer_received_at';
    const ownOrders=()=>db.from('orders').select(fields).eq('customer_id',session.user.id).eq('is_test',false);
    const {data,error}=await ownOrders().order('created_at',{ascending:false}).limit(50);
    let results=data||[];
    if(!error&&orderFocus?.id&&!results.some(o=>o.id===orderFocus.id)){
      const {data:target,error:targetError}=await ownOrders().eq('id',orderFocus.id).maybeSingle();
      if(targetError)throw targetError;
      if(target)results=[target,...results];
    }
    if(keep){if(error)setOrderError(error.message);else{setOrderError('');setOrders(results);}}
   }catch(e){if(keep)setOrderError(e.message);}
   })().finally(()=>{running=null;if(keep){setOrderLoading(false);if(stripeReturn&&attempts++<10)timer=setTimeout(refreshOrders,3000);}});return running;
  };
  ordersRefreshRef.current=refreshOrders;refreshOrders();
  return()=>{keep=false;clearTimeout(timer);if(ordersRefreshRef.current===refreshOrders)ordersRefreshRef.current=null;};
 },[session?.user?.id,tab,stripeReturn,orderFocus?.id]);
 useEffect(()=>{
  if(tab==='checkout')loadCheckoutConfig();
 },[tab]);
 useEffect(()=>{
  if(tab==='account'&&session?.user?.id&&!profileRequired&&checkoutRedirect.current){if(directPurchase||canCheckout)navigate('checkout');else navigate('bag');}
 },[tab,session?.user?.id,profileRequired,directPurchase,canCheckout]);
 function navigate(next,preserveCheckoutIntent=false){
  if(navigationLock.current)return;
  setRequestedProduct('');setStoreLinkNotice('');
  if(!preserveCheckoutIntent){checkoutRedirect.current=false;if(next!=='checkout')setDirectPurchase(null);}
  if(next==='home')clearCatalogFilters();
  if(next!=='account')setOrderFocus(null);
  setColorRequestOpen(false);setSelectedProduct(null);setTab(next);scroll.current?.scrollTo({y:0,animated:false});
 }
 function openCheckout(){
  if((!directPurchase&&!canCheckout)||navigationLock.current)return;
  if(!session?.user?.id){checkoutRedirect.current=true;navigate('account',true);return;}
  navigate('checkout');
 }
 function buyNow(){
  if(navigationLock.current||!detail||!chosen||!photoReady||!sizeGroupReady||chosen.product_id!==detail.id||!detailReady||!hydrated||!catalogReady||!authReady||busy||error||!Number.isSafeInteger(quantity)||quantity<1||quantity>available(chosen,fulfillment))return;
  // An independent order draft: never add, select, remove, or change existing cart lines.
  setDirectPurchase({id:cartKey(chosen.id,fulfillment,selectedPhotoUrl,shoeDetail?requestedSizeGroup:''),productId:detail.id,variantId:chosen.id,kind:fulfillment,quantity,productName:detail.name,gender:chosen.gender,color:chosen.color,sizeLabel:chosen.size_label,origin:tab,...photoSelectionFields});
  if(!session?.user?.id){checkoutRedirect.current=true;navigate('account',true);}else navigate('checkout');
 }
 function openSharedOffer(id){
  if(navigationLock.current||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(String(id)))return;
  if(session?.user?.id&&!profileRequired){setSharedOfferId(id);setPendingSharedOffer('');navigate('shared');}
  else{setPendingSharedOffer(id);navigate('account');}
 }
 function buySharedOffer(offer){
  const v=offer?.variant;if(navigationLock.current||!session?.user?.id||!v||v.product_id!==offer.id||(!v.allow_preorder&&v.stock<1)||(isShoeProduct(offer)&&!sizeGroupValid(offer.requestedSizeGroup)))return;
  const kind=v.allow_preorder?'preorder':'stock';setDirectPurchase({id:cartKey(v.id,kind,'',offer.requestedSizeGroup),requestedSizeGroup:offer.requestedSizeGroup,productId:offer.id,variantId:v.id,kind,quantity:1,productName:offer.name,gender:v.gender,color:v.color,sizeLabel:v.size_label,origin:'shared',sharedOffer:true,offerId:offer.offer_id});navigate('checkout');
 }
 function buyPrivateOffer(offer){
  const v=offer?.variant;if(navigationLock.current||!session?.user?.id||!v||v.product_id!==offer.id||(!v.allow_preorder&&v.stock<1)||(isShoeProduct(offer)&&!sizeGroupValid(offer.requestedSizeGroup)))return;
  const kind=v.allow_preorder?'preorder':'stock';setDirectPurchase({id:cartKey(v.id,kind,'',offer.requestedSizeGroup),requestedSizeGroup:offer.requestedSizeGroup,productId:offer.id,variantId:v.id,kind,quantity:1,productName:offer.name,gender:v.gender,color:v.color,sizeLabel:v.size_label,origin:'special',privateOffer:true});navigate('checkout');
 }
 function backFromCheckout(){
  if(!directPurchase){navigate('bag');return;}
  if(navigationLock.current)return;
  const line=directPurchase;checkoutRedirect.current=false;setDirectPurchase(null);
  if(line.sharedOffer){setSharedOfferId(line.offerId);navigate('shared');return;}
  if(line.privateOffer){setSpecialMode('list');setSpecialBack('account');navigate('special');return;}
  setTab(line.origin==='checkout'?'shop':line.origin);setRequestedSizeGroup(line.requestedSizeGroup||'');setManualColorOnly(!line.selectedPhotoUrl);setColorExpanded(false);setSizeExpanded(false);setPhotoExplicitConfirmed(false);setPhoto(0);setSelectedPhotoUrl(line.selectedPhotoUrl||'');setPhotoReferenceConfirmed(line.photoReferenceConfirmed===true);setSelectedProduct(line.productId);setDetailRequest(v=>v+1);setVariantId(line.variantId);setGender(line.gender||'');setColor(line.color||'');setQuantity(line.quantity);setFulfillment(line.kind);setDetailMsg('');scroll.current?.scrollTo({y:0,animated:false});
 }
 function setCheckoutNavigationBusy(value){navigationLock.current=value;}
 async function finishCheckout(uid){
  if(!mounted.current||currentUserRef.current!==uid)return false;
  if(directPurchase)return true; // Buy Now is independent; keep the saved cart untouched.
  // Keep every line that was not included in the confirmed order.
  const purchased=new Set(selectedCart.map(l=>l.id));
  const remaining=cart.filter(l=>!purchased.has(l.id));
  setCart(remaining);
  try{await AsyncStorage.setItem(STORAGE,JSON.stringify(remaining));return true;}
  catch{return false;}
 }
 const openProduct=useCallback(p=>{
  setSelectedProduct(p.id);setRequestedSizeGroup('');setPhoto(0);setSelectedPhotoUrl(catalogPhotos(p)[0]||'');setManualColorOnly(false);setPhotoExplicitConfirmed(false);setColorExpanded(false);setSizeExpanded(false);setPhotoReferenceConfirmed(false);setGender('');setColor('');setVariantId('');setQuantity(1);setFulfillment('stock');setDetailMsg('');setDetailRequest(v=>v+1);scroll.current?.scrollTo({y:0,animated:false});
 },[]);
 useEffect(()=>{if(!session?.user?.id||!pendingColorProduct||!catalogReady)return;const p=productMap.get(pendingColorProduct);setPendingColorProduct('');if(p){navigate('shop');openProduct(p);setColorRequestOpen(true);}},[session?.user?.id,pendingColorProduct,catalogReady,productMap,openProduct]);
 function applyGalleryChoice(uri,changed=false,preferredColor){
  if(!detailReady)return;
  const prior={gender,color:preferredColor??color,variantId,referenceConfirmed:photoReferenceConfirmed};
  const next=gallerySelection(detail,options,uri,prior,changed&&preferredColor===undefined);
  setGender(next.gender);setColor(next.color);setVariantId(next.variantId);setPhotoReferenceConfirmed(changed?false:next.referenceConfirmed);
  if(next.variantId!==variantId||changed){setQuantity(1);setDetailMsg('');if(!next.variantId)setFulfillment('stock');}
 }
 function browsePhoto(next,preferredColor){
  const nextIndex=boundedPhotoIndex(typeof next==='function'?next(galleryPhotoIndex):next,detailImages.length);
  const uri=detailImages[nextIndex]||'';
  if(uri===selectedPhotoUrl&&!manualColorOnly&&preferredColor===undefined){setPhoto(nextIndex);return;}
  const changed=uri!==selectedPhotoUrl||manualColorOnly;
  setPhoto(nextIndex);setSelectedPhotoUrl(uri);setManualColorOnly(false);if(changed){setPhotoExplicitConfirmed(false);setPhotoReferenceConfirmed(false);setDetailMsg('');}
  if(detailReady)applyGalleryChoice(uri,changed,preferredColor);
  else {setGender('');setColor('');setVariantId('');setQuantity(1);}
 }
 function choosePhoto(){
  if(!detailReady||!viewedPhotoUrl)return;
  browsePhoto(galleryPhotoIndex);setPhotoExplicitConfirmed(true);
 }
 function changeGender(g){
  setGender(g);setColorExpanded(false);setSizeExpanded(false);
  const cs=unique(eligibleOptions.filter(v=>v.gender===g).map(v=>v.color));
  setColor(selectedPhotoUrl?(selectedPhotoMatch?.kind==='linked'&&cs.length===1?cs[0]:cs.includes(color)?color:''):(cs.includes(color)?color:cs[0]||''));
  setPhotoReferenceConfirmed(false);setVariantId('');setQuantity(1);setDetailMsg('');
 }
 function changeColor(c){
  setColorExpanded(false);
  if(c===color)return;
  const uri=photoForColor(detail,options,c,viewedPhotoUrl,gender);
  if(uri){browsePhoto(detailImages.indexOf(uri),c);return;}
  if(selectedPhotoMatch?.kind==='reference'){setColor(c);setPhotoReferenceConfirmed(false);setVariantId('');setQuantity(1);setDetailMsg('');return;}
  // A legacy/manual color without a catalog image must not attach a photo of
  // a different color. Selecting another gallery image resumes auto mode.
  setManualColorOnly(true);setPhotoExplicitConfirmed(false);setSelectedPhotoUrl('');setColor(c);setPhotoReferenceConfirmed(false);setVariantId('');setQuantity(1);setDetailMsg('');
 }
 function chooseSizeGroup(group){setRequestedSizeGroup(group);setDetailMsg('');if(chosen)setSizeExpanded(false);}
 function chooseVariant(v){setVariantId(v.id);setFulfillment(v.stock>0?'stock':'preorder');setQuantity(1);setDetailMsg('');if(!shoeDetail||sizeGroupValid(requestedSizeGroup))setSizeExpanded(false);}
 function requestPhotoVersion(){setSpecialFocus('');setSpecialMode('new');setSpecialBack(tab==='shop'?'shop':'home');navigate('special');}
 const favorite=useCallback(id=>setFavorites(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]),[]);
 function available(v,kind,existing=0){if(!v)return 0;if(kind==='preorder')return v.allow_preorder?Math.max(0,99-existing):0;return Math.max(0,Math.min(99,Number(v.stock)||0)-existing);}
 function addToCart(){
  if(!detail||!chosen||!photoReady||!sizeGroupReady||chosen.product_id!==detail.id||!catalogReady||!detailReady||busy||error||!hydrated)return setDetailMsg('Select an available size and confirm your photo first.');
  const key=cartKey(chosen.id,fulfillment,selectedPhotoUrl,shoeDetail?requestedSizeGroup:''),existing=skuUnits(cart,chosen.id,fulfillment);
  if(quantity>available(chosen,fulfillment,existing))return setDetailMsg('This quantity is not available. Select a smaller quantity.');
  setCart(rows=>{const old=rows.find(l=>l.id===key);return old?rows.map(l=>l.id===key?{...l,quantity:l.quantity+quantity,selected:true}:l):[...rows,{id:key,productId:detail.id,variantId:chosen.id,kind:fulfillment,quantity,selected:true,...photoSelectionFields}];});
  setDetailMsg('Added to your cart.');
 }
 function toggleBagLine(id){setCart(old=>old.map(l=>l.id===id?{...l,selected:l.selected===false}:l));}
 function toggleAllBag(){setCart(old=>{const select=old.some(l=>l.selected===false);return old.map(l=>({...l,selected:select}));});}
 function removeBagLine(id){setCart(old=>old.filter(l=>l.id!==id));if(quantityLine===id)setQuantityLine(null);}
 function setBagQuantity(l,value){
  if(!l||!l.p||!Number.isSafeInteger(value)||value<1||value>available(l.v,l.kind,skuUnits(cart,l.variantId,l.kind,l.id)))return;
  setCart(old=>old.map(x=>x.id===l.id?{...x,quantity:value}:x));setQuantityLine(null);
 }
 function bagCheck(checked,onPress,label,mixed=false){
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked:mixed?'mixed':checked}} onPress={onPress} style={s.bagCheckHit}><View style={[s.bagCheck,(checked||mixed)&&s.bagCheckOn]}>{(checked||mixed)&&<Icon name={mixed?'remove':'checkmark'} size={16} color="white"/>}</View></Pressable>;
 }
 function setBagSizeGroup(line,group){
  if(!sizeGroupValid(group)||!line.p)return;
  const newKey=cartKey(line.variantId,line.kind,line.selectedPhotoUrl,group);
  setCart(old=>{const original=old.find(x=>x.id===line.id);if(!original)return old;const other=old.find(x=>x.id===newKey&&x.id!==original.id);
   if(other)return old.filter(x=>x.id!==original.id).map(x=>x.id===newKey?{...x,quantity:x.quantity+original.quantity,selected:x.selected!==false||original.selected!==false}:x);
   return old.map(x=>x.id===original.id?{...x,id:newKey,requestedSizeGroup:group}:x);
  });
 }
 function renderBagLine(l){
  const checked=l.selected!==false;
  return <View key={l.id} style={[s.bagItem,checked&&s.bagItemSelected]}>
   <View style={s.bagItemMain}>
    {bagCheck(checked,()=>toggleBagLine(l.id),'Select '+(l.p?.name||'item'))}
    <Pressable accessibilityRole="button" accessibilityLabel={'View '+(l.p?.name||'product')} disabled={!l.p} onPress={()=>openProduct(l.p)}><ProductImage uri={safePhotoUrl(l.selectedPhotoUrl)?l.selectedPhotoUrl:firstImage(l.p)} style={s.bagPhoto} preview/></Pressable>
    <View style={s.bagItemInfo}>
     <View style={s.bagItemTop}><View style={{flex:1,gap:0}}><Text style={s.brandLabel}>{l.p?.brand||'ULTRA SNEAKERS'}</Text><Text numberOfLines={2} style={s.productName}>{l.p?.name||(catalogReady?'Product unavailable':'Loading product…')}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={'Remove '+(l.p?.name||'item')} onPress={()=>removeBagLine(l.id)} style={s.bagRemove}><Icon name="trash-outline" color={COLORS.muted} size={20}/></Pressable></View>
     <Text style={s.small}>{l.v?[l.requestedSizeGroup?null:l.v.gender,l.v.color,formatRequestedSize(l.v.size_label,l.requestedSizeGroup),l.selectedPhotoUrl?'Photo selected':null].filter(Boolean).join(' · '):cartReady?'Variant unavailable':'Checking size and color…'}</Text>
     <View style={s.bagBadges}>{shipsFree(l)&&<View style={s.bagFreeTag}><Icon name="checkmark" size={13} color={COLORS.green}/><Text style={s.bagFreeText}>Free shipping</Text></View>}<Text style={[s.bagStatus,{color:l.kind==='preorder'?COLORS.amber:COLORS.green}]}>{l.kind==='preorder'?'Pre-order':'In stock'}</Text></View>
     <View style={s.sectionRow}><View style={{flexShrink:1}}><Text style={s.bagLinePrice}>{l.p?bagMoney(l.p.price_cents*l.quantity):'—'}</Text>{l.quantity>1&&l.p&&<Text style={s.small}>{bagMoney(l.p.price_cents)} each</Text>}</View>
      <Pressable accessibilityRole="button" accessibilityLabel={'Change quantity for '+(l.p?.name||'item')+', '+l.quantity} onPress={()=>setQuantityLine(l.id)} disabled={!catalogReady||!cartReady||busy||!l.p||available(l.v,l.kind)<1} style={[s.bagQuantity,(!catalogReady||!cartReady||busy||!l.p||available(l.v,l.kind)<1)&&s.disabled]}><Text style={s.label}>{l.quantity}</Text><Icon name="chevron-down" size={16} color={COLORS.muted}/></Pressable></View>
    </View>
   </View>
   {l.kind==='preorder'&&!!l.v?.preorder_delivery_days&&<View style={s.bagEta}><Icon name="time-outline" size={16} color={COLORS.amber}/><Text style={s.small}>Estimated pre-order lead time: {l.v.preorder_delivery_days} days</Text></View>}
   {!groupReady(l)&&<View style={{gap:5,marginTop:4}}><Text style={s.small}>Identify the US shoe size</Text><View style={s.chips}>{shoeSizeGroups.map(([key,label])=><Chip key={key} label={label} active={false} onPress={()=>setBagSizeGroup(l,key)}/>)}</View></View>}{catalogReady&&cartReady&&!busy&&groupReady(l)&&!validRow(l)&&<Text style={s.notice}>Availability changed. Adjust quantity or remove this item.</Text>}
  </View>;
 }
 function emailSendError(e){
  if(e?.status===429||e?.code==='over_email_send_rate_limit'||e?.code==='over_request_rate_limit')return 'Email sending is temporarily limited. Please wait before requesting another email. Your account still requires verification.';
  if(e?.code==='email_not_confirmed')return 'Your email is not verified yet. Use the newest confirmation email.';
  return e?.message||'Unable to complete authentication. Please try again later.';
 }
 function startEmailCooldown(){setResendAt(Date.now()+60000);setAuthClock(Date.now());}
 function openSignupConfirmation(mail,message,sent=false){
  setRegister(false);setAuthMode('confirm');setOtpMail(mail);setOtpCode('');setOtpStage(true);setPassword('');setAuthMsg(message);
  if(sent)startEmailCooldown();else setResendAt(0);
 }
 async function sendEmailCode(){
  if(!db||authBusy||authMode!=='confirm'||!otpStage||Date.now()<resendAt)return;
  const mail=otpMail.trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)){setAuthMsg('Enter a valid email address.');return;}
  setAuthBusy(true);setAuthMsg('');
  try{
   const redirect=Platform.OS==='web'&&typeof window!=='undefined'?{emailRedirectTo:window.location.origin+'/'}:{};
   const {error}=await db.auth.resend({type:'signup',email:mail,options:redirect});
   if(error)throw error;
   setOtpMail(mail);setOtpCode('');setOtpStage(true);startEmailCooldown();
   setAuthMsg('Check your inbox and spam folder for the newest confirmation email.');
  }catch(e){startEmailCooldown();setAuthMsg(emailSendError(e));}finally{setAuthBusy(false);}
 }
 async function verifyEmailCode(){
  if(!db||authBusy||!otpStage)return;
  if(!/^\d{6,10}$/.test(otpCode.trim())){setAuthMsg('Enter the verification code from your email.');return;}
  setAuthBusy(true);setAuthMsg('');
  try{
   const {error}=await db.auth.verifyOtp({email:otpMail,token:otpCode.trim(),type:'email'});if(error)throw error;
   setOtpStage(false);setOtpCode('');setOtpMail('');setPassword('');setAuthMode('password');setAuthMsg('');
  }catch(e){setAuthMsg(e?.status===429?emailSendError(e):'Invalid or expired code. Use the newest email or request another code.');}finally{setAuthBusy(false);}
 }
 function switchAuth(mode){setResetSent(false);setAuthMode(mode);setOtpStage(false);setOtpCode('');setOtpMail('');setResendAt(0);setAuthMsg('');setPassword('');setRegister(false);}
 async function sendPasswordReset(){if(authBusy||!db||resetSent)return;const mail=email.trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)){setAuthMsg('Enter a valid email address.');return;}setAuthBusy(true);setAuthMsg('');try{await db.auth.resetPasswordForEmail(mail,{redirectTo:'https://ultra-sneakers.pages.dev/'});}catch{}finally{setResetSent(true);setAuthBusy(false);}}
 async function cancelRecovery(){if(session){try{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;}catch(e){setAuthMsg('Sign out and retry the recovery link.');return;}}setRecoveryUser(null);setRecoveryOpen(false);setSession(null);setTab('account');switchAuth('reset');}
 async function finishRecovery(){const {error}=await db.auth.signOut({scope:'global'});if(error)throw Error('Password updated. Please sign out and sign in again.');setRecoveryUser(null);setRecoveryOpen(false);setSession(null);setTab('account');switchAuth('password');setAuthMsg('Password updated. Sign in with your new password.');}
 async function authenticate(){
  if(!db||authBusy)return;
  const mail=email.trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)||!password){setAuthMsg('Enter a valid email and password.');return;}
  if(register&&checkoutConfig?.customer_registration_enabled!==true){setAuthMsg('Customer registration is not available right now.');return;}
  if(register&&password.length<8){setAuthMsg('Use a password with at least 8 characters.');return;}
  setAuthBusy(true);setAuthMsg('');
  try{
   const response=register?await db.auth.signUp({email:mail,password,...(Platform.OS==='web'&&typeof window!=='undefined'?{options:{emailRedirectTo:window.location.origin+'/'}}:{})}):await db.auth.signInWithPassword({email:mail,password});
   if(response.error)throw response.error;
   setPassword('');
   if(register&&!response.data.session)openSignupConfirmation(mail,'Check your inbox and spam folder for the newest confirmation email. Do not create another account.',true);else if(response.data.session){setRegister(false);setAuthMode('password');}
  }catch(e){
   if(e?.code==='email_not_confirmed'||(!register&&/email not confirmed/i.test(e?.message||'')))openSignupConfirmation(mail,'Your email has not been verified. Use your latest confirmation email or request another.');
   else setAuthMsg(emailSendError(e));
  }
  finally{setAuthBusy(false);}
 }
 async function signOut(){setAuthBusy(true);setAuthMsg('');try{const {error}=await db.auth.signOut();if(error)throw error;currentUserRef.current=null;checkoutRedirect.current=false;setDirectPurchase(null);setSession(null);setOrders([]);switchAuth('password');}catch(e){setAuthMsg(e.message);}finally{setAuthBusy(false);}}
 function productGrid(rows){
  const columns=width>=800?3:2,w=(Math.min(width,1024)-32-10*(columns-1))/columns;
  return <><View style={s.grid}>{rows.slice(0,visibleLimit).map((p,i)=><ProductCard key={p.id} p={p} w={w} isFavorite={favorites.includes(p.id)} onOpen={openProduct} onFavorite={favorite} priority={i<columns}/>)}</View>{rows.length>visibleLimit&&<Action secondary label={'Show more products · '+(rows.length-visibleLimit)+' remaining'} onPress={()=>setVisibleLimit(n=>n+24)}/>}</>;
 }
 function counter(value,onMinus,onPlus,canPlus,canMinus=true){return <View style={s.counter}><Pressable accessibilityRole="button" accessibilityLabel="Decrease quantity" onPress={onMinus} disabled={!canMinus} style={[s.counterButton,!canMinus&&s.disabled]}><Icon name="remove" size={19}/></Pressable><Text style={s.counterText}>{value}</Text><Pressable accessibilityRole="button" accessibilityLabel="Increase quantity" onPress={onPlus} disabled={!canPlus} style={[s.counterButton,!canPlus&&s.disabled]}><Icon name="add" size={19}/></Pressable></View>;}
 const heading=detail?'Product details':({home:'Discover',shop:'Shop sneakers',favorites:'Favorites',bag:'Shopping cart',checkout:'Checkout',account:'My account'}[tab]);
 const cartDock=cartFooterLayout({tab,hasDetail:!!detail,hydrated,cartLines:cart.length,width,platform:Platform.OS,bottomInset:safeInsets.bottom});
 const catalogPull=['home','shop','favorites','bag'].includes(tab);
 const safePullScreen=catalogPull||(tab==='account'&&!!session&&accountPullAllowed)||(tab==='special'&&!!session&&specialPullAllowed);
 const webPullEnabled=!!db&&safePullScreen&&!supportOpen&&!storeNotificationsOpen&&!visualSearchOpen&&!quantityLine&&!authBusy&&!navigationLock.current&&(tab==='account'?!orderLoading:!busy);
 async function refreshCurrentView(){
  if(!webPullEnabled||pullRunRef.current||navigationLock.current)return;
  pullRunRef.current=true;
  try{
   if(tab==='account'){await Promise.all([ordersRefreshRef.current?.(),summaryRefreshRef.current?.()]);}
   else if(tab==='special'){await Promise.all([loadCatalog(),specialRefreshRef.current?.()]);}
   else if(catalogPull){
    const jobs=[loadCatalog()];
    if(tab==='home'&&!detail){jobs.push(heroRefreshRef.current?.(),advertisementRefreshRef.current?.());}
    if(tab==='bag'&&!configBusy)jobs.push(loadCheckoutConfig());
    await Promise.all(jobs);
   }
  }finally{pullRunRef.current=false;}
 }
 if(recoveryOpen)return <PasswordRecoveryScreen ready={authReady} authorized={!!recoveryUser&&recoveryUser===session?.user?.id} session={session} cancel={cancelRecovery} finish={finishRecovery}/>;
 if(profileRequired)return <CompleteCustomerProfile key={session.user.id} session={session} signOut={signOut} authBusy={authBusy}/>;
 return <SafeAreaView style={[s.safe,cartDock.viewportStyle]} edges={Platform.OS==='web'?['top']:['top','bottom']}><StatusBar style="light"/><View pointerEvents="none" style={StyleSheet.absoluteFill}>{Platform.OS!=='web'&&<><View style={{position:'absolute',width:540,height:540,borderRadius:270,top:-320,left:-150,backgroundColor:'#29496d',opacity:.55}}/><View style={{position:'absolute',width:450,height:450,borderRadius:225,right:-260,top:230,backgroundColor:'#472741',opacity:.48}}/></>}</View>
 <View style={[s.header,width<440&&{paddingHorizontal:width<360?8:10}]}><Pressable accessibilityRole="button" accessibilityLabel="Ultra Sneakers home" style={[s.brandLockup,width<440&&{flex:1,minWidth:0,gap:width<360?4:6}]} onPress={()=>navigate('home')}><BrandMark size={width<360?30:width<440?37:44}/><View style={{minWidth:0,flexShrink:1}}><Text numberOfLines={1} style={[s.wordmark,width<440&&{fontSize:width<360?13:16,letterSpacing:-.45}]}>ULTRA <Text style={s.red}>SNEAKERS</Text></Text><Text numberOfLines={1} style={[s.logoSub,width<440&&{letterSpacing:.6,fontSize:7}]}>SNEAKERS & CLOTHING</Text></View></Pressable><View style={{flexDirection:'row',alignItems:'center',gap:width<440?4:6,flexShrink:0}}><CustomerNotificationBell db={db} userId={session?.user?.id} chatOpen={supportOpen} onOpen={()=>setSupportOpen(true)} renderIcon={()=> <Icon name="chatbubble-ellipses-outline" size={25} color={COLORS.text}/>} /><CustomerStoreNotifications key={session?.user?.id||'guest'} db={db} userId={session?.user?.id} renderIcon={(name,size)=><Icon name={name} size={size} color={COLORS.text}/>} onOpenChange={setStoreNotificationsOpen} onSignIn={()=>{if(navigationLock.current)return false;navigate('account');}} onOpenOrder={(id,number)=>{if(navigationLock.current)return false;setOrderFocus({id,number});navigate('account');}} onOpenRequest={id=>{if(navigationLock.current)return false;setSpecialFocus(id);setSpecialMode('list');setSpecialBack('account');navigate('special');}}/><Pressable accessibilityRole="button" accessibilityLabel={'Shopping cart, '+count+' items'} style={s.headerBag} onPress={()=>navigate('bag')}><GlassNavIcon name="cart"/>{count>0&&<View style={s.countBadge}><Text style={s.countBadgeText}>{count>99?'99+':count}</Text></View>}</Pressable></View></View>
 <KeyboardAvoidingView style={[{flex:1},cartDock.docked&&s.cartScrollArea]} behavior={Platform.OS==='ios'?'padding':undefined}>
 <ScrollView key={tab==='special'?'special-request-scroll':'store-scroll'} ref={scroll} keyboardShouldPersistTaps="handled" refreshControl={Platform.OS==='web'?undefined:<RefreshControl refreshing={tab==='checkout'?configBusy:busy} onRefresh={tab==='checkout'?loadCheckoutConfig:loadCatalog} tintColor={COLORS.red}/>} contentContainerStyle={[s.page,cartDock.docked&&s.cartPage]}>
 {detail?<><Pressable onPress={()=>{setSelectedProduct(null);scroll.current?.scrollTo({y:0,animated:false});}} style={s.back}><Icon name="chevron-back" size={20}/><Text style={s.muted}>Back to {tab==='favorites'?'favorites':'collection'}</Text></Pressable>
 <View style={s.detailPhotoWrap}><ProductGallery key={detail.id} images={detailImages} photo={galleryPhotoIndex} setPhoto={browsePhoto} name={detail.name}/><Pressable accessibilityRole="button" accessibilityLabel="Toggle favorite" style={s.heart} onPress={()=>favorite(detail.id)}><Icon name={favorites.includes(detail.id)?'heart':'heart-outline'} color={favorites.includes(detail.id)?COLORS.red:COLORS.text}/></Pressable></View>
 {detailImages.length>1&&<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.thumbnails}>{detailImages.map((uri,i)=><Pressable accessibilityRole="button" accessibilityLabel={'View photo '+(i+1)} accessibilityState={{selected:i===galleryPhotoIndex}} key={uri+i} onPress={()=>browsePhoto(i)} style={[s.thumbnail,i===galleryPhotoIndex&&s.chipActive]}><ProductImage uri={uri} style={s.thumbImage} preview/></Pressable>)}</ScrollView>}
 {!!viewedPhotoUrl&&<View style={s.photoChoiceCompact} accessibilityLabel="Current photo selection"><ProductImage uri={viewedPhotoUrl} style={s.photoChoiceCompactImage}/><View style={{flex:1,minWidth:0,gap:2}}><Text style={s.photoChoiceCaption} numberOfLines={1}>{manualColorOnly?'Photo preview':photoExplicitConfirmed?'Photo confirmed':'Selected photo'} · {galleryPhotoIndex+1}/{detailImages.length}</Text><Text style={[s.photoChoiceColor,{color:manualColorOnly||selectedPhotoMatch?.kind==='reference'||selectedPhotoMatch?.kind==='invalid'?COLORS.amber:COLORS.text}]} numberOfLines={2}>{manualColorOnly?'Color only — no matching photo':!detailReady?(detail?.photo_color_map?.[viewedPhotoUrl]||'Checking photo color…'):selectedPhotoMatch?.kind==='linked'?(selectedPhotoMatch.colors.length===1?selectedPhotoMatch.colors[0]:color||'Choose linked color'):selectedPhotoMatch?.kind==='reference'?'Choose and confirm color below':'Photo unavailable for ordering'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={photoExplicitConfirmed?'Photo confirmed':'Confirm displayed photo'} disabled={!detailReady||photoExplicitConfirmed&&!manualColorOnly||selectedPhotoMatch?.kind==='invalid'&&!manualColorOnly} onPress={choosePhoto} style={[s.photoChoiceMiniButton,photoExplicitConfirmed&&{borderColor:COLORS.green}]}><Icon name={photoExplicitConfirmed?'checkmark-circle-outline':manualColorOnly?'camera-outline':'checkmark'} color={photoExplicitConfirmed?COLORS.green:COLORS.red} size={17}/><Text style={s.photoChoiceMiniText}>{photoExplicitConfirmed?'Confirmed':'Confirm'}</Text></Pressable></View>}
 {videoURLs(detail).length>0&&<View style={s.summary}><Text style={s.h2}>Product videos</Text>{videoURLs(detail).map(uri=><ProductVideo key={uri} uri={uri}/>)}</View>}
 <Text style={s.small}>{[detail.brand||'ULTRA SNEAKERS',detail.category].filter(Boolean).join(' · ')}</Text><Text style={s.detailTitle}>{detail.name}</Text><Text style={s.detailPrice}>{CASH(detail.price_cents)}</Text><View style={s.shippingPanel}><Icon name="car-outline" size={21} color={COLORS.green}/><Text style={[s.muted,{flex:1}]}>{detail.shipping_included?'Shipping included in product price':'Shipping calculated at checkout'}</Text></View>
 {genderOptions.length>0&&<><Text style={s.label}>Category</Text><View style={s.chips}>{genderOptions.map(g=><Chip key={g} label={g} active={gender===g} onPress={()=>changeGender(g)}/>)}</View></>}
 {dropdownColors.length>0&&<View style={s.detailAccordion}><Pressable accessibilityRole="button" accessibilityLabel={'Color: '+(color||'Choose a color')} accessibilityState={{expanded:colorExpanded}} onPress={()=>{setColorExpanded(v=>!v);setSizeExpanded(false);}} style={s.detailAccordionHead}><Text style={s.label}>Color</Text><View style={s.detailAccordionValue}><Text style={[s.detailAccordionText,!color&&s.muted]} numberOfLines={2}>{color||'Choose a color'}</Text><Icon name={colorExpanded?'chevron-up':'chevron-down'} size={20} color={COLORS.muted}/></View></Pressable>{colorExpanded&&<View style={s.detailAccordionBody}><View style={s.chips}>{dropdownColors.map(c=><Chip key={c} label={c} active={color===c} onPress={()=>{if(c===color)setColorExpanded(false);else changeColor(c);}}/>)}</View></View>}</View>}
 {selectedPhotoUrl&&selectedPhotoMatch?.kind==='reference'&&<View style={s.photoChoicePanel}><Text style={s.small}>This photo has no verified color link. The selected color controls fulfillment; the image will be attached as a reference for the store. If you are unsure, open a special request and upload a screenshot of this photo.</Text><Action secondary label={photoReferenceConfirmed?'Photo and color confirmed':'Confirm photo and color'} disabled={photoReferenceConfirmed||(colorOptions.length>0&&!color)} icon="checkmark-circle-outline" onPress={()=>setPhotoReferenceConfirmed(true)}/><Pressable accessibilityRole="button" onPress={requestPhotoVersion}><Text style={s.red}>Open special request ›</Text></Pressable></View>}
 {selectedPhotoUrl&&selectedPhotoMatch?.kind==='invalid'&&<Action secondary label="Open special request" onPress={requestPhotoVersion}/>}
 <View style={s.detailAccordion}>
 <View style={[s.detailAccordionHead,s.detailSizeRow]}>
 <Pressable accessibilityRole="button" accessibilityLabel={(shoeDetail?'Shoe Size: ':'Size: ')+displayedSize+' — '+(sizeExpanded?'Hide size options':'Select size')} accessibilityState={{expanded:sizeExpanded,disabled:!detailReady||!sizeOptions.length}} disabled={!detailReady||!sizeOptions.length} onPress={()=>{setSizeExpanded(v=>!v);setColorExpanded(false);}} style={({pressed})=>[s.detailSizeToggle,pressed&&{opacity:.76}]}>
 <Text style={s.label}>{shoeDetail?'Shoe Size':'Size'}</Text>
 <View style={[s.detailSizePill,sizeExpanded&&s.detailSizeToggleOpen,(!detailReady||!sizeOptions.length)&&s.detailSizeToggleUnavailable]}><Text numberOfLines={2} style={[s.detailSizePillText,(!detailReady||!sizeOptions.length)&&{color:COLORS.muted}]}>{!detailReady?(detailError?'Unavailable':'Loading…'):!sizeOptions.length?(selectedPhotoUrl&&colorOptions.length&&!color?'Choose color':'No sizes'):chosen?displayedSize:requestedSizeGroup&&shoeDetail?sizeGroupLabel(requestedSizeGroup)+' · Select size':'Select size'}</Text><Icon name={sizeExpanded?'chevron-up':'chevron-down'} size={16} color={!detailReady||!sizeOptions.length?COLORS.muted:COLORS.red}/></View>
 </Pressable><SizeGuide key={detail.id} product={detail} gender={shoeDetail&&['men','women'].includes(requestedSizeGroup)?requestedSizeGroup:gender} selectedSize={chosen?.size_label} availableSizes={sizeOptions.map(v=>v.size_label)}/></View>
 {sizeExpanded&&<View style={s.detailAccordionBody}>{shoeDetail&&<View style={{gap:6,marginBottom:10}}><Text style={s.small}>US size type</Text><View style={s.chips}>{shoeSizeGroups.map(([key,label])=><Chip key={key} label={label} active={requestedSizeGroup===key} onPress={()=>chooseSizeGroup(key)}/>)}</View><Text style={s.small}>Choose the size you want us to supply. Numbers are not converted between size types.</Text></View>}<View style={s.chips}>{sizeOptions.map(v=><Chip key={v.id} label={v.size_label||'One size'} active={variantId===v.id} disabled={!(v.stock>0||v.allow_preorder)} onPress={()=>chooseVariant(v)}/>)}</View></View>}
 </View>
 {shoeDetail&&chosen&&!sizeGroupReady&&!sizeExpanded&&<Text style={s.notice}>Choose Men, Women or Kids in Shoe Size before adding this item.</Text>}
 <Pressable accessibilityRole="button" accessibilityLabel="Request Your Own Color" onPress={()=>setColorRequestOpen(true)} style={[s.detailAccordion,{flexDirection:'row',alignItems:'center',gap:9,padding:10}]}><View style={{padding:7,borderRadius:10,backgroundColor:'#ff9db41c'}}><Icon name="camera-outline" size={21} color={COLORS.red}/></View><View style={{flex:1,minWidth:0}}><Text style={{color:COLORS.text,fontWeight:'800',fontSize:13}}>Request Your Own Color</Text><Text style={s.small}>Send us a reference photo</Text></View><Icon name="chevron-forward" size={19} color={COLORS.red}/></Pressable>
 {!detailReady&&!detailError&&<View style={s.sectionRow}><ActivityIndicator color={COLORS.red}/><Text style={s.muted}>Loading available sizes and colors…</Text></View>}
 {!!detailError&&<View style={s.summary}><Text style={s.notice}>{detailError}</Text><Action secondary label="Retry sizes" onPress={()=>setDetailRequest(v=>v+1)}/></View>}
 {detailReady&&!sizeOptions.length&&<Text style={s.muted}>{selectedPhotoUrl&&colorOptions.length>0&&!color?'Choose a color to see available sizes.':'No variants available for this selection.'}</Text>}
 {chosen&&<><Text style={s.label}>Availability</Text><View style={s.chips}>{chosen.stock>0&&<Chip label="In stock" active={fulfillment==='stock'} onPress={()=>{setFulfillment('stock');setQuantity(1);setDetailMsg('');}}/>}{chosen.allow_preorder&&<Chip label="Pre-order" active={fulfillment==='preorder'} onPress={()=>{setFulfillment('preorder');setQuantity(1);setDetailMsg('');}}/>}</View>{fulfillment==='preorder'&&<Text style={s.muted}>Estimated pre-order lead time: {chosen.preorder_delivery_days||'—'} days.</Text>}<Text style={s.label}>Quantity</Text>{counter(quantity,()=>{setQuantity(n=>Math.max(1,n-1));setDetailMsg('');},()=>{setQuantity(n=>n+1);setDetailMsg('');},quantity<available(chosen,fulfillment),quantity>1)}</>}
 <View style={s.sectionRow}><Text style={s.label}>Item subtotal</Text><Text style={s.detailPrice}>{CASH(detail.price_cents*quantity)}</Text></View>
 <View style={{flexDirection:'row',gap:10}}><View style={{flex:1,minWidth:0}}><Action secondary label="Add to Cart" icon="cart-outline" disabled={!chosen||!photoReady||!sizeGroupReady||!detailReady||!catalogReady||busy||!!error||!hydrated||quantity>available(chosen,fulfillment,skuUnits(cart,chosen?.id,fulfillment))} onPress={addToCart}/></View><View style={{flex:1,minWidth:0}}><Action label="Buy Now" icon="flash-outline" disabled={!chosen||!photoReady||!sizeGroupReady||!detailReady||!catalogReady||!!error||!hydrated||!authReady||busy||quantity>available(chosen,fulfillment)} onPress={buyNow}/></View></View>
 {!!detailMsg&&<Text style={[s.notice,detailMsg.startsWith('Added')&&{color:COLORS.green}]}>{detailMsg}</Text>}
 {detailMsg.startsWith('Added')&&<Action secondary label="View shopping cart" onPress={()=>navigate('bag')}/>}
 <ProductReviews key={detail.id} db={db} productId={detail.id}/>
 </>:<>
 {(tab==='home'||tab==='shop')&&<>
 <View style={s.search}><Icon name="search-outline" size={22} color={COLORS.muted}/><TextInput accessibilityLabel="Search products" style={s.searchInput} placeholder="Search products, brands..." placeholderTextColor={COLORS.muted} value={search} onChangeText={setSearch} autoCorrect={false}/>{!!search&&<Pressable onPress={()=>setSearch('')} accessibilityRole="button" accessibilityLabel="Clear search"><Icon name="close-circle" color={COLORS.muted}/></Pressable>}{Platform.OS==='web'&&<Pressable accessibilityRole="button" accessibilityLabel="Search by photo" disabled={!catalogReady||busy} onPress={()=>setVisualSearchOpen(true)} style={{padding:9,borderRadius:12,borderWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.solid,opacity:(!catalogReady||busy)?0.5:1}}><Icon name="camera" size={23} color={COLORS.red}/></Pressable>}</View>
 {!!storeLinkNotice&&<Text accessibilityLiveRegion="polite" style={s.notice}>{storeLinkNotice}</Text>}
 {tab==='home'&&!search.trim()&&!brand&&category==='all'&&<StoreAdvertisements onNavigate={heroNavigate} refreshRef={advertisementRefreshRef}/>}
 {tab==='home'&&!search.trim()&&!brand&&category==='all'&&<View style={[s.hero,heroConfig&&{backgroundColor:heroConfig.color+'26'}]}><View style={s.heroCopy}><Pressable disabled={!heroBanner?.button_url} accessibilityRole={heroBanner?.button_url?'link':undefined} onPress={()=>heroNavigate(heroBanner?.button_url)}><Text style={s.heroKicker}>{heroConfig?.subtitle||'ULTRA COLLECTION'}</Text><Text style={s.heroTitle}>{heroBanner?.title||'Step into\nyour style.'}</Text></Pressable><Pressable accessibilityRole="button" onPress={()=>heroNavigate(heroBanner?.button_url)} style={s.heroAction}><Text style={s.heroActionText}>{heroBanner?.button_text||'Shop sneakers'}</Text><Icon name="arrow-forward-outline" color="white" size={17}/></Pressable></View>{(heroBanner?.media_url||heroProduct)&&<Pressable accessibilityRole="button" accessibilityLabel='Explore collection' onPress={()=>heroBanner?heroNavigate(heroBanner.button_url):openProduct(heroProduct)} style={s.heroImageWrap}><ProductImage uri={heroBanner?.media_url||firstImage(heroProduct)} style={s.heroPhoto}/></Pressable>}</View>}
 <CategoryStrip category={category} onChange={setCategory}/>
 <View style={s.classification}><View style={s.filterHeading}><Icon name="pricetag-outline" size={18} color={COLORS.red}/><Text style={s.filterTitle}>Shop by brand</Text></View><View style={s.brandGrid}><BrandTile compact={width<500} label="All brands" active={!brand} onPress={()=>selectBrand('')}/>{brands.map(b=><BrandTile compact={width<500} key={b.key} brandKey={b.key} label={b.label} active={brand===b.key} onPress={()=>selectBrand(b.key)}/>)}</View>{!!brand&&models.length>0&&<><Text style={s.filterTitle}>{chosenBrand} models</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.brandChips}><Chip label="All models" active={!model} onPress={()=>setModel('')}/>{models.map(m=><Chip key={m.key} label={m.label} active={model===m.key} onPress={()=>setModel(m.key)}/>)}</ScrollView></>}</View>
 <View style={s.sectionRow}><View style={{flex:1,gap:2}}><Text style={s.h2}>{chosenModel||chosenBrand||(storefrontSections.includes(category)?'Shop '+storefrontSectionNames[category].toLowerCase():tab==='home'?'Discover products':'Shop collection')}</Text><Text style={s.small}>{catalog.length} {catalog.length===1?'product':'products'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={'Sort: '+(sort==='featured'?'Featured':sort==='low'?'Price low to high':'Price high to low')} onPress={()=>setSort(v=>v==='featured'?'low':v==='low'?'high':'featured')} style={s.sortButton}><Icon name="swap-vertical-outline" size={18} color={COLORS.text}/><Text style={s.sortText}>{sort==='featured'?'Sort':sort==='low'?'Price ↑':'Price ↓'}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Refresh collection" disabled={busy} onPress={loadCatalog} style={s.refreshIcon}>{busy?<ActivityIndicator size="small" color={COLORS.red}/>:<Icon name="refresh-outline" size={20} color={COLORS.muted}/>}</Pressable></View>
 {busy&&!catalogReady?<ActivityIndicator color={COLORS.red} size="large"/>:error&&!catalogReady?<Empty icon="cloud-offline-outline" title="Unable to load catalog" description={error} button="Try again" onPress={loadCatalog}/>:catalog.length?productGrid(catalog):<Empty icon="search-outline" title="No products found" description={chosenBrand&&!models.length?'No '+chosenBrand+' sneakers are available yet.':'Try another search or check back when new sneakers become available.'} button="Reset filters" onPress={clearCatalogFilters}/>}
 {!!error&&catalogReady&&<Text style={s.notice}>Refresh failed. Showing last loaded catalog.</Text>}
 <SpecialRequestCard onPress={()=>{setSpecialFocus('');setSpecialMode('new');setSpecialBack(tab==='shop'?'shop':'home');navigate('special');}}/>
 </>}
 {tab==='shared'&&<SharedOfferScreen key={(session?.user?.id||'guest')+'-'+sharedOfferId} db={db} session={session} offerId={sharedOfferId} onBack={()=>navigate('home')} onSignIn={()=>{setPendingSharedOffer(sharedOfferId);navigate('account');}} onBuy={buySharedOffer}/>}
 {tab==='special'&&<SpecialRequests onPullScope={setSpecialPullAllowed} refreshRef={specialRefreshRef} key={(session?.user?.id||'guest')+'-'+specialMode} initialMode={specialMode} focusId={specialFocus} backLabel={specialBack==='account'?'Back to account':'Back to store'} db={db} session={session} products={products} onBack={()=>navigate(specialBack)} onSignIn={()=>navigate('account')} onProduct={p=>{navigate('shop');openProduct(p);}} onBuyPrivate={buyPrivateOffer} onSupport={r=>{setSupportContext(r);setSupportOpen(true);}}/>}
 {tab==='favorites'&&<><Text style={s.h1}>{heading}</Text>{products.filter(p=>favorites.includes(p.id)).length?productGrid(products.filter(p=>favorites.includes(p.id))):<Empty icon="heart-outline" title="Save your favorites" description="Tap the heart on any product to add it here." button="Explore collection" onPress={()=>navigate('shop')}/>}</>}
 {tab==='bag'&&<><View style={s.bagTitleRow}><View style={{flex:1}}><Text style={s.h1}>Shopping cart <Text style={s.red}>({count})</Text></Text><Text style={s.muted}>{selectedCount} of {count} items selected</Text></View><Pressable accessibilityRole="button" onPress={()=>navigate('shop')} style={s.bagShopLink}><Icon name="bag-outline" size={17} color={COLORS.red}/><Text style={s.bagShopText}>Shop</Text></Pressable></View>
 {!hydrated?<ActivityIndicator color={COLORS.red}/>:!cart.length?<Empty icon="cart-outline" title="Your cart is empty" description="Choose a product and size to get started." button="Shop sneakers" onPress={()=>navigate('shop')}/>:<>
 <View style={s.bagToolbar}><View style={s.bagSelectAll}>{bagCheck(allSelected,toggleAllBag,'Select all items',selectedCount>0&&!allSelected)}<Text style={s.label}>Select all</Text></View><Text style={s.small}>{selectedCount} selected</Text></View>
 <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bagFilters}>{bagFilters.map(([key,label,n])=><Pressable key={key} onPress={()=>setBagFilter(key)} accessibilityRole="button" accessibilityState={{selected:bagFilter===key}} style={[s.bagFilter,bagFilter===key&&s.bagFilterActive]}><Text style={[s.bagFilterText,bagFilter===key&&s.bagFilterTextActive]}>{label} ({n})</Text></Pressable>)}</ScrollView>
 {!!freeRows.length&&<View style={s.bagShippingNotice}><Icon name="car-outline" color={COLORS.green} size={21}/><Text style={s.bagFreeText}>Shipping included on {units(freeRows)} {units(freeRows)===1?'item':'items'} in your cart</Text></View>}
 {(!catalogReady||busy||!cartReady&&!cartError)&&<Text style={s.notice}>Refreshing product information…</Text>}{!!cartError&&<View style={s.summary}><Text style={s.notice}>{cartError}</Text><Action secondary label="Retry cart availability" onPress={()=>setCartRequest(v=>v+1)}/></View>}
 {visibleSelected.length>0&&<><Text style={s.bagGroupTitle}>Ready for checkout · {units(visibleSelected)}</Text>{visibleSelected.map(renderBagLine)}</>}
 {visibleOther.length>0&&<><Text style={s.bagGroupTitle}>Saved in your cart · {units(visibleOther)}</Text>{visibleOther.map(renderBagLine)}</>}
 {!visibleBagRows.length&&<Empty icon="filter-outline" title="No items in this filter" description="Choose another filter to see your items." button="Show all items" onPress={()=>setBagFilter('all')}/>}
 {selectedRows.some(l=>!groupReady(l))&&<Text style={s.notice}>Choose Men, Women or Kids for each selected shoe before checkout.</Text>}{selectedRows.some(l=>groupReady(l)&&!validRow(l))&&catalogReady&&cartReady&&!busy&&<Text style={s.notice}>Review the availability of selected items before checkout.</Text>}
 {(selectedCount>100||selectedRows.length>50)&&<Text style={s.notice}>Select a maximum of 100 units across 50 item lines per order.</Text>}
 </>}</>}
 {tab==='checkout'&&(session?<CheckoutScreen key={session.user.id} session={session} cart={checkoutCart} directPurchase={directPurchase} config={checkoutConfig} configBusy={configBusy} configError={configError} refreshConfig={loadCheckoutConfig} goBack={backFromCheckout} goOrders={()=>navigate('account')} onPlaced={finishCheckout} onSubmitBusy={setCheckoutNavigationBusy}/>:<Empty icon="person-outline" title="Sign in to continue" description="You need your Ultra Sneakers account to review and submit an order." button="Sign in" onPress={openCheckout}/>)}
 {tab==='account'&&<><Text style={s.h1}>{heading}</Text>{pendingSharedOffer&&!session&&<View style={s.summary}><Text style={s.h2}>You have a shared product offer</Text><Text style={s.muted}>Sign in or create your account to open the offer. You will return to the link automatically.</Text></View>}{directPurchase&&!session&&<View style={s.summary}><Text style={s.h2}>Continue your purchase</Text><Text style={s.muted}>{directPurchase.productName} · {directPurchase.sizeLabel?formatRequestedSize(directPurchase.sizeLabel,directPurchase.requestedSizeGroup)+' · ':''}{directPurchase.quantity} item(s)</Text><Text style={s.small}>Sign in to go directly to checkout. Your shopping cart stays unchanged.</Text><Action secondary label="Back to product" onPress={backFromCheckout}/></View>}{!authReady?<ActivityIndicator color={COLORS.red}/>:session?<AccountCenter onPullScope={setAccountPullAllowed} summaryRefreshRef={summaryRefreshRef} onReceived={()=>ordersRefreshRef.current?.()} key={session.user.id} session={session} orders={orders} orderLoading={orderLoading} orderError={orderError} signOut={signOut} authBusy={authBusy} openSupport={()=>setSupportOpen(true)} openRequests={()=>{setSpecialFocus('');setSpecialMode('list');setSpecialBack('account');navigate('special');}} checkoutConfig={checkoutConfig} initialOrders={stripeReturn} initialWallet={walletReturn} orderFocus={orderFocus}/>:<View style={s.summary}><View style={{flexDirection:'row',alignItems:'center',gap:10}}><Icon name="shield-checkmark-outline" size={26} color={COLORS.red}/><Text style={s.h2}>{authMode==='confirm'?'Verify your email':authMode==='reset'?'Forgot password?':authMode==='help_email'?'Forgot email?':authMode==='help_password'?'Account recovery help':register?'Create your account':'Welcome back'}</Text></View>
 {authMode==='help_email'||authMode==='help_password'?<AccountRecoveryHelp key={authMode} kind={authMode==='help_email'?'email':'password'} back={()=>switchAuth('password')}/>:authMode==='reset'?<><Text style={s.muted}>Enter the email used for your account. If it is eligible, we will send a secure password reset link.</Text><CheckoutField label="Email address" value={email} onChange={setEmail} keyboardType="email-address" autoCapitalize="none" disabled={authBusy||resetSent}/>{resetSent?<Text style={s.notice}>If a matching account is eligible, check your inbox and spam. If no link arrives, request account help below.</Text>:<Action label={authBusy?'Requesting…':'Send reset link'} disabled={authBusy} onPress={sendPasswordReset}/>}<Action secondary label="I need help recovering my account" disabled={authBusy} onPress={()=>switchAuth('help_password')}/><Action secondary label="Back to sign in" disabled={authBusy} onPress={()=>switchAuth('password')}/></>:authMode==='confirm'&&otpStage&&!register?<><Text style={s.label}>Check your email</Text><Text style={s.muted}>Email: {otpMail}. Open the newest secure link or enter the verification code if included. Check your spam folder.</Text><TextInput accessibilityLabel="Verification code" style={s.input} placeholder="Verification code" keyboardType="number-pad" autoComplete="one-time-code" value={otpCode} onChangeText={v=>setOtpCode(v.replace(/[^0-9]/g,'').slice(0,10))} maxLength={10} editable={!authBusy}/><Action label={authBusy?'Verifying…':'Verify and sign in'} icon="shield-checkmark-outline" disabled={authBusy||otpCode.length<6} onPress={verifyEmailCode}/><Action secondary label={authClock<resendAt?'Resend in '+Math.ceil((resendAt-authClock)/1000)+'s':'Resend email'} disabled={authBusy||authClock<resendAt} onPress={sendEmailCode}/><Pressable onPress={()=>switchAuth('password')} disabled={authBusy}><Text style={s.accountSwitch}>Back to sign in</Text></Pressable></>:<><Text style={s.label}>Email</Text><TextInput style={s.input} placeholder="Email address" placeholderTextColor={COLORS.muted} autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail}/><Text style={s.label}>Password</Text><TextInput style={s.input} placeholder="Password" secureTextEntry placeholderTextColor={COLORS.muted} autoCapitalize="none" autoComplete={register?'new-password':'current-password'} value={password} onChangeText={setPassword}/><Action label={authBusy?'Please wait…':register?'Create account':'Sign in'} disabled={authBusy||!configured||(register&&checkoutConfig?.customer_registration_enabled!==true)} onPress={authenticate}/></>}
 {authMode==='password'&&!register&&<View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8}}><Pressable accessibilityRole="button" disabled={authBusy} onPress={()=>switchAuth('reset')}><Text style={s.accountSwitch}>Forgot password?</Text></Pressable><Pressable accessibilityRole="button" disabled={authBusy} onPress={()=>switchAuth('help_email')}><Text style={s.accountSwitch}>Forgot email?</Text></Pressable></View>}{authMode!=='password'?null:(register||checkoutConfig?.customer_registration_enabled===true)?<Pressable disabled={authBusy} onPress={()=>{switchAuth('password');setRegister(!register);}}><Text style={s.accountSwitch}>{register?'Already a member? Sign in':'New here? Create an account'}</Text></Pressable>:<Text style={s.small}>{configBusy?'Loading registration settings…':'New account registration is currently unavailable.'}</Text>}</View>}{!session&&<View style={s.summary}><StorePolicyLinks context={register?'register':'browse'}/></View>}{!!authMsg&&<Text style={s.notice}>{authMsg}</Text>}</>}
 </>}
 </ScrollView>{Platform.OS==='web'&&<WebPullRefresh scrollRef={scroll} scrollKey={tab==='special'?'special-request-scroll':'store-scroll'} scopeKey={tab+':'+(selectedProduct||'')} enabled={webPullEnabled} onRefresh={refreshCurrentView}/>}</KeyboardAvoidingView>
 {visualSearchOpen&&<VisualSearch products={products} refreshCatalog={loadCatalog} renderIcon={(name,size)=><Icon name={name} size={size} color={COLORS.text}/>} onClose={()=>setVisualSearchOpen(false)} onProduct={p=>{setVisualSearchOpen(false);clearCatalogFilters();navigate('shop');openProduct(p);}} onRequest={()=>{setVisualSearchOpen(false);setSpecialFocus('');setSpecialMode('new');setSpecialBack(tab==='shop'?'shop':'home');navigate('special');}}/>}
 {cartDock.docked&&<View style={s.bagFooter}><View style={[s.bagFooterInner,cartDock.compact&&s.bagFooterInnerCompact]}>
 {bagSummaryOpen&&<View style={s.bagBreakdown}><MoneyRow label="Selected products" value={subtotal} currency={bagCurrency}/><Text style={s.small}>{selectedCount>0&&selectedRows.every(shipsFree)?'Shipping included on every selected item.':'Shipping calculated during checkout.'} Taxes and any eligible discount will be confirmed at checkout.</Text>{!!checkoutConfig&&!checkoutConfig.checkout_enabled&&<Text style={s.warning}>Order submission is not open yet. You can still review your selection.</Text>}</View>}
 <View style={[s.bagFooterRow,cartDock.compact&&s.bagFooterRowCompact,cartDock.wrap&&s.bagFooterRowWrap]}>{bagCheck(allSelected,toggleAllBag,'Select all items',selectedCount>0&&!allSelected)}<Pressable accessibilityRole="button" accessibilityLabel="Toggle price breakdown" accessibilityState={{expanded:bagSummaryOpen}} onPress={()=>setBagSummaryOpen(v=>!v)} style={s.bagFooterTotal}><Text style={[s.small,cartDock.compact&&s.bagFooterLabelCompact]}>Subtotal · {selectedCount} selected</Text><View style={{flexDirection:'row',alignItems:'center',gap:4}}><Text style={[s.bagFooterPrice,cartDock.compact&&s.bagFooterPriceCompact]}>{catalogReady?bagMoney(subtotal):'—'}</Text><Icon name={bagSummaryOpen?'chevron-down':'chevron-up'} color={COLORS.muted} size={16}/></View></Pressable>
 <Pressable accessibilityRole="button" disabled={!canCheckout} accessibilityState={{disabled:!canCheckout}} onPress={openCheckout} style={[s.bagCheckout,cartDock.compact&&s.bagCheckoutCompact,cartDock.wrap&&s.bagCheckoutWrap,!canCheckout&&s.disabled]}><Text style={[s.bagCheckoutText,cartDock.compact&&s.bagCheckoutTextCompact]}>Checkout ({selectedCount})</Text><Icon name="lock-closed-outline" size={17} color="white"/></Pressable></View>
 </View></View>}
 <Modal transparent visible={!!quantityRow&&!detail&&tab==='bag'} animationType="fade" onRequestClose={()=>setQuantityLine(null)}><View style={s.bagModalOverlay}><Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close quantity picker" onPress={()=>setQuantityLine(null)}/><View style={s.bagModal}><View style={s.sectionRow}><Text style={s.h2}>Select quantity</Text><Pressable accessibilityRole="button" accessibilityLabel="Close quantity picker" onPress={()=>setQuantityLine(null)} style={s.bagRemove}><Icon name="close" size={24}/></Pressable></View><Text style={s.muted}>{quantityRow?.p?.name||''}</Text><ScrollView style={{maxHeight:300}} contentContainerStyle={{gap:6,paddingVertical:4}}>{Array.from({length:quantityLimit},(_,i)=>i+1).map(n=><Pressable key={n} accessibilityRole="radio" accessibilityState={{checked:quantityRow?.quantity===n}} onPress={()=>setBagQuantity(quantityRow,n)} style={[s.bagQuantityOption,quantityRow?.quantity===n&&s.bagFilterActive]}><Text style={s.label}>{n}</Text>{quantityRow?.quantity===n&&<Icon name="checkmark-circle" color={COLORS.red}/>}</Pressable>)}</ScrollView></View></View></Modal>
 <View pointerEvents="box-none" style={[s.nav,cartDock.docked&&s.navDocked,cartDock.navSafeStyle]}>{[['home','home','Home'],['shop','grid','Shop'],['favorites','heart','Favorites'],['bag','cart','Cart'],['account','person','Account']].map(([value,icon,label])=><Pressable key={value} accessibilityRole="tab" accessibilityState={{selected:tab===value||(tab==='checkout'&&value==='bag')}} onPress={()=>navigate(value)} style={({pressed})=>[s.navButton,(tab===value||(tab==='checkout'&&value==='bag'))&&s.navButtonActive,pressed&&{transform:[{scale:.94}]}]}><View style={[s.navIcon, (tab===value||(tab==='checkout'&&value==='bag'))&&s.navIconActive]}><GlassNavIcon name={icon} avatar={session?.user?.user_metadata?.store_avatar}/>{value==='bag'&&count>0&&<View style={s.navBadge}><Text style={s.countBadgeText}>{count>99?'99+':count}</Text></View>}</View><Text style={[s.navLabel,(tab===value||(tab==='checkout'&&value==='bag'))&&s.red]}>{label}</Text></Pressable>)}</View>
 {colorRequestOpen&&detail?<ColorRequest key={detail.id+':'+(session?.user?.id||'guest')} db={db} product={detail} variants={options} ready={detailReady} session={session} initialGender={gender} initialSize={chosen?.size_label} initialSizeGroup={requestedSizeGroup} renderIcon={(name,size)=><Icon name={name} size={size} color={COLORS.text}/>} onClose={()=>setColorRequestOpen(false)} onSignIn={()=>{setPendingColorProduct(detail.id);setColorRequestOpen(false);navigate('account');}} onSent={()=>{setColorRequestOpen(false);setSupportContext(null);setSupportOpen(true);}}/>:null}
 {supportOpen?<CustomerSupport key={session?.user?.id||'guest'} session={session} context={supportContext} onContextSent={()=>setSupportContext(null)} onOpenRequest={id=>{setSupportOpen(false);setSupportContext(null);setSpecialFocus(id);setSpecialMode('list');setSpecialBack('account');navigate('special');}} onOpenProduct={id=>{setSupportOpen(false);setSupportContext(null);heroNavigate('https://ultra-sneakers.pages.dev/?product='+encodeURIComponent(id));}} onOpenOffer={id=>{setSupportOpen(false);setSupportContext(null);openSharedOffer(id);}} onOpenOrder={(id,number)=>{setSupportOpen(false);setSupportContext(null);setOrderFocus({id,number});navigate('account');}} close={()=>{setSupportOpen(false);setSupportContext(null);}} signIn={()=>{setSupportOpen(false);setSupportContext(null);navigate('account');}}/>:null}
 </SafeAreaView>;
}
export default function App(){return <SafeAreaProvider><Store/></SafeAreaProvider>;}

const s=StyleSheet.create({
 photoChoicePanel:{...crystalSurface,borderRadius:12,borderColor:COLORS.line,borderWidth:1,padding:10,gap:8,backgroundColor:COLORS.card},
 photoChoiceCompact:{...crystalSurface,flexDirection:'row',alignItems:'center',gap:8,borderRadius:13,borderColor:COLORS.line,borderWidth:1,padding:7,backgroundColor:COLORS.card},
 photoChoiceCompactImage:{width:52,height:45,borderRadius:7,backgroundColor:COLORS.media,flexShrink:0},
 photoChoiceCaption:{fontSize:10,color:COLORS.muted,fontWeight:'700'},
 photoChoiceColor:{fontSize:13,color:COLORS.text,fontWeight:'800'},
 photoChoiceMiniButton:{flexDirection:'row',alignItems:'center',gap:3,paddingHorizontal:7,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.solid,flexShrink:0},
 photoChoiceMiniText:{fontSize:10,fontWeight:'800',color:COLORS.text},
 detailAccordion:{...crystalSurface,borderRadius:12,borderWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.card,overflow:'hidden'},
 detailAccordionHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:9,paddingHorizontal:12,minHeight:47},
 detailAccordionValue:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:8,flex:1,minWidth:0},
 detailAccordionText:{fontSize:13,color:COLORS.red,fontWeight:'800',textAlign:'right',flexShrink:1},
 detailAccordionBody:{padding:10,paddingTop:0},
 detailSizeRow:{gap:8,paddingHorizontal:10,minHeight:48},
 detailSizeToggle:{flex:1,flexDirection:'row',alignItems:'center',gap:7,minHeight:44,minWidth:0},
 detailSizePill:{flex:1,minWidth:0,minHeight:30,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4,paddingVertical:5,paddingHorizontal:8,borderRadius:9,borderWidth:1,borderColor:'rgba(255,157,180,.42)',backgroundColor:'rgba(236,91,137,.15)'},
 detailSizePillText:{flexShrink:1,color:COLORS.red,fontSize:13,fontWeight:'800',textAlign:'center'},
 detailSizeToggleOpen:{borderColor:'rgba(255,157,180,.70)',backgroundColor:'rgba(236,91,137,.25)'},
 detailSizeToggleUnavailable:{borderColor:COLORS.line,backgroundColor:COLORS.card},
 photoChoicePreview:{flexDirection:'row',alignItems:'center',gap:9},
 photoChoiceThumbnail:{width:62,height:58,borderRadius:7,backgroundColor:COLORS.media,flexShrink:0},
 bagTitleRow:{flexDirection:'row',alignItems:'center',gap:8},
 bagShopLink:{flexDirection:'row',alignItems:'center',gap:6,padding:10},
 bagShopText:{fontSize:14,fontWeight:'700',color:COLORS.red},
 bagToolbar:{...crystalSurface,flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:COLORS.card,borderRadius:12,paddingHorizontal:10,borderWidth:1,borderColor:COLORS.line},
 bagSelectAll:{flexDirection:'row',alignItems:'center',gap:5},
 bagCheckHit:{width:36,height:44,alignItems:'center',justifyContent:'center'},
 bagCheck:{width:22,height:22,borderRadius:11,borderWidth:1.5,borderColor:'#a5a6af',backgroundColor:COLORS.card,alignItems:'center',justifyContent:'center'},
 bagCheckOn:{backgroundColor:COLORS.action,borderColor:COLORS.red},
 bagFilters:{gap:7,paddingVertical:2},
 bagFilter:{paddingHorizontal:12,paddingVertical:8,borderRadius:20,borderWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.card},
 bagFilterActive:{backgroundColor:COLORS.tint,borderColor:COLORS.red},
 bagFilterText:{fontSize:13,fontWeight:'600',color:COLORS.muted},
 bagFilterTextActive:{color:COLORS.red,fontWeight:'800'},
 bagShippingNotice:{flexDirection:'row',alignItems:'center',gap:8,backgroundColor:'rgba(65,163,114,.16)',borderRadius:10,padding:11},
 bagGroupTitle:{fontSize:14,fontWeight:'800',color:COLORS.muted,marginTop:4},
 bagItem:{...crystalSurface,backgroundColor:COLORS.card,borderRadius:8,borderWidth:1,borderColor:COLORS.line,paddingHorizontal:6,paddingVertical:3,gap:1},
 bagItemSelected:{borderColor:COLORS.line},
 bagItemMain:{flexDirection:'row',alignItems:'center',gap:6},
 bagPhoto:{width:78,height:74,borderRadius:6,backgroundColor:COLORS.media},
 bagItemInfo:{flex:1,gap:0,minWidth:0},
 bagItemTop:{flexDirection:'row',alignItems:'flex-start',gap:3},
 bagRemove:{padding:5,minWidth:32,minHeight:32,alignItems:'center',justifyContent:'center'},
 bagBadges:{flexDirection:'row',gap:4,flexWrap:'wrap',alignItems:'center'},
 bagFreeTag:{flexDirection:'row',alignItems:'center',gap:3,backgroundColor:'rgba(65,163,114,.16)',borderRadius:5,paddingHorizontal:5,paddingVertical:0},
 bagFreeText:{color:COLORS.green,fontSize:12,fontWeight:'700',flexShrink:1},
 bagStatus:{fontSize:12,fontWeight:'700'},
 bagLinePrice:{color:COLORS.red,fontSize:18,fontWeight:'900'},
 bagQuantity:{borderWidth:1,borderColor:COLORS.line,borderRadius:8,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:10,minHeight:36,backgroundColor:COLORS.bg},
 bagEta:{flexDirection:'row',alignItems:'center',gap:4,paddingLeft:6},
 cartScrollArea:{minHeight:0},
 cartPage:{paddingTop:10,paddingBottom:16,gap:6},
 // The cart total is a floating crystal capsule matching the navigation
 // below it, but both remain normal-flow siblings so they cannot overlap.
 bagFooter:{...crystalSurface,backgroundColor:'rgba(220,230,245,.11)',borderWidth:1,borderColor:'rgba(255,255,255,.34)',borderRadius:29,width:'96%',maxWidth:1024,alignSelf:'center',flexShrink:0,marginTop:4,...(Platform.OS==='web'?{backdropFilter:'blur(10px) saturate(150%)',WebkitBackdropFilter:'blur(10px) saturate(150%)',boxShadow:'inset 0 1px 2px rgba(255,255,255,.30), inset 0 -1px 2px rgba(255,255,255,.12), 0 5px 18px rgba(0,0,0,.25)'}:{})},
 bagFooterInner:{width:'100%',maxWidth:1024,alignSelf:'center',paddingHorizontal:12,paddingVertical:10,gap:3},
 bagFooterInnerCompact:{paddingVertical:7},
 bagFooterLabelCompact:{fontSize:11,lineHeight:14},
 bagFooterPriceCompact:{fontSize:19,lineHeight:21,flexShrink:1},
 bagFooterRow:{flexDirection:'row',alignItems:'center',gap:6},
 bagFooterRowCompact:{gap:3},
 bagFooterTotal:{flex:1,minWidth:85,gap:1},
 bagFooterPrice:{fontSize:21,lineHeight:23,fontWeight:'900',color:COLORS.red},
 bagCheckout:{flex:1.35,backgroundColor:COLORS.action,borderRadius:28,minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,paddingHorizontal:10,paddingVertical:7},
 bagCheckoutCompact:{gap:4,paddingHorizontal:6},
 bagCheckoutTextCompact:{fontSize:14},
 bagFooterRowWrap:{flexWrap:'wrap',rowGap:5},
 bagCheckoutWrap:{flexBasis:'100%',flexGrow:0,flexShrink:0,width:'100%'},
 bagCheckoutText:{fontSize:16,fontWeight:'800',color:'white'},
 bagBreakdown:{gap:8,paddingBottom:10,borderBottomWidth:1,borderColor:COLORS.line},
 bagModalOverlay:{flex:1,backgroundColor:'#0007',justifyContent:'center',alignItems:'center',padding:20},
 bagModal:{...crystalWeb,width:'100%',maxWidth:440,backgroundColor:COLORS.solid,borderRadius:18,padding:16,gap:8},
 bagQuantityOption:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:14,paddingVertical:10,borderWidth:1,borderColor:COLORS.line,borderRadius:8},

 checkoutStack:{gap:13},
 checkoutProgress:{flexDirection:'row',alignItems:'center',gap:9,paddingVertical:8},
 progressDot:{height:11,width:11,borderRadius:6,backgroundColor:COLORS.action},
 progressLine:{height:1,flex:1,backgroundColor:COLORS.line},
 checkoutLoading:{flexDirection:'row',alignItems:'center',gap:10,padding:12},
 checkoutNotice:{flexDirection:'row',gap:12,alignItems:'flex-start',padding:15,borderRadius:14,backgroundColor:'rgba(160,109,50,.22)',borderColor:'rgba(255,208,151,.32)',borderWidth:1},
 retryLink:{color:COLORS.red,fontSize:13,fontWeight:'700',paddingVertical:9},
 formField:{gap:7},
 formRow:{flexDirection:'row',gap:10},
 fieldDisabled:{opacity:.65},
 paymentOption:{flexDirection:'row',gap:11,alignItems:'center',padding:14,borderRadius:11,borderColor:COLORS.line,borderWidth:1,backgroundColor:COLORS.bg},
 paymentSelected:{borderColor:COLORS.red,backgroundColor:COLORS.tint},
 moneyValue:{fontSize:15,fontWeight:'700',color:COLORS.text},
 reviewCard:{borderColor:COLORS.line},
 reviewItem:{flexDirection:'row',alignItems:'flex-start',gap:12,paddingVertical:9,borderBottomColor:COLORS.line,borderBottomWidth:1},
 checkoutDivider:{height:1,backgroundColor:COLORS.line,marginVertical:5},
 receiptCard:{alignItems:'stretch',gap:14},
 receiptStatus:{flexDirection:'row',gap:12,backgroundColor:COLORS.bg,borderRadius:10,padding:12,justifyContent:'space-between'},
 orderNumber:{fontSize:20,fontWeight:'800',color:COLORS.text},
 safe:{flex:1,backgroundColor:COLORS.bg,...(Platform.OS==='web'?{backgroundImage:CRYSTAL_BACKGROUND}:{})},
 header:{...crystalSurface,paddingHorizontal:16,paddingVertical:10,borderBottomWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.card,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
 brandLockup:{flexDirection:'row',alignItems:'center',gap:9},
 wordmark:{color:COLORS.text,fontSize:19,fontWeight:'900',letterSpacing:-.65},red:{color:COLORS.red},
 logoSub:{color:COLORS.muted,fontSize:8,letterSpacing:1.15,marginTop:2,fontWeight:'600'},
 headerBag:{width:44,height:44,backgroundColor:COLORS.bg,borderRadius:15,alignItems:'center',justifyContent:'center',position:'relative'},
 countBadge:{position:'absolute',right:0,top:1,minWidth:18,height:18,borderRadius:9,backgroundColor:COLORS.action,alignItems:'center',justifyContent:'center',paddingHorizontal:4},
 countBadgeText:{fontSize:9,fontWeight:'800',color:'white'},
 page:{width:'100%',maxWidth:1024,alignSelf:'center',paddingHorizontal:16,paddingTop:12,paddingBottom:104,gap:13},
 membershipBadge:{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:6,borderWidth:1,borderRadius:18,paddingHorizontal:10,paddingVertical:5,marginVertical:3},
 membershipBadgeLabel:{fontWeight:'800',fontSize:12,letterSpacing:.15},
 h1:{color:COLORS.text,fontSize:26,fontWeight:'900',letterSpacing:-.7},
 h2:{color:COLORS.text,fontSize:19,fontWeight:'800',letterSpacing:-.4},
 muted:{color:COLORS.muted,fontSize:14,lineHeight:21},small:{color:COLORS.muted,fontSize:12,lineHeight:17},
 hero:{...crystalSurface,backgroundColor:'rgba(144,174,216,.18)',borderRadius:19,padding:18,minHeight:166,overflow:'hidden',flexDirection:'row',alignItems:'center',gap:10},
 heroCopy:{flex:1,zIndex:1,alignSelf:'center'},
 heroKicker:{color:COLORS.red,fontSize:10,fontWeight:'800',letterSpacing:1.15},
 heroTitle:{fontSize:30,color:COLORS.text,fontWeight:'900',lineHeight:32,marginTop:7,marginBottom:12,letterSpacing:-1.4},
 heroAction:{flexDirection:'row',gap:7,alignSelf:'flex-start',alignItems:'center',backgroundColor:COLORS.action,paddingVertical:10,paddingHorizontal:12,borderRadius:9},
 heroActionText:{color:'white',fontWeight:'800',fontSize:12},
 heroImageWrap:{width:'44%',maxWidth:260,aspectRatio:1,borderRadius:15,overflow:'hidden',backgroundColor:COLORS.media},
 heroPhoto:{width:'100%',height:'100%',backgroundColor:COLORS.media},
 action:{backgroundColor:COLORS.action,borderRadius:14,paddingVertical:14,paddingHorizontal:15,flexDirection:'row',justifyContent:'center',alignItems:'center',gap:8,marginTop:8,minHeight:45},
 actionSecondary:{backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line},
 actionLabel:{color:'white',fontWeight:'800',fontSize:14,textAlign:'center'},actionSecondaryLabel:{color:COLORS.text},disabled:{opacity:.45},
 search:{...crystalSurface,flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:13,borderRadius:12,borderWidth:1.5,borderColor:COLORS.line,backgroundColor:COLORS.card},
 searchInput:{color:COLORS.text,flex:1,minWidth:0,paddingVertical:12,fontSize:15},
 sectionRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
 categoryStrip:{flexDirection:'row',alignItems:'flex-start',gap:3},
 categoryScroller:{flex:1,minWidth:0},
 categoryRailSlot:{width:18,alignItems:'center',paddingTop:5},
 categoryRail:{...crystalSurface,width:18,height:37,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(184,213,250,.16)'},
 categoryRailEnd:{opacity:.8},
 quickCategories:{flexDirection:'row',alignItems:'flex-start',gap:4,paddingVertical:2,paddingRight:3},
 categoryButton:{flex:1,minWidth:0,alignItems:'center',gap:6},
 categoryIcon:{height:47,width:47,borderRadius:15,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line,alignItems:'center',justifyContent:'center'},
 categoryIconCompact:{height:43,width:43,borderRadius:14},
 categoryActive:{backgroundColor:COLORS.tint,borderColor:COLORS.red},
 categoryLabel:{fontSize:11,fontWeight:'700',color:COLORS.text,textAlign:'center'},
 categoryLabelCompact:{fontSize:10.5},
 classification:{...crystalSurface,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line,borderRadius:13,padding:10,gap:8},
 filterHeading:{flexDirection:'row',alignItems:'center',gap:6},
 filterTitle:{color:COLORS.text,fontWeight:'800',fontSize:13},
 brandChips:{flexDirection:'row',gap:7,paddingVertical:1},
 brandTile:{width:76,minHeight:78,flexShrink:0,alignItems:'center',justifyContent:'flex-start',gap:3,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line,borderRadius:12,paddingHorizontal:3,paddingVertical:8},
 brandGrid:{flexDirection:'row',flexWrap:'wrap',gap:7,paddingVertical:1},
 brandTileCompact:{width:'31.5%'},
 brandTileActive:{backgroundColor:COLORS.tint,borderColor:COLORS.red},
 brandLogoFrame:{height:36,width:62,alignItems:'center',justifyContent:'center',backgroundColor:'#f1f4f9',borderRadius:7},
 brandLogo:{width:60,height:36},
 brandTileLabel:{fontSize:10.5,lineHeight:13,fontWeight:'700',color:COLORS.text,textAlign:'center'},

 chips:{flexDirection:'row',flexWrap:'wrap',gap:8,paddingVertical:3},
 chip:{backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line,borderRadius:10,paddingVertical:10,paddingHorizontal:13},
 chipActive:{backgroundColor:COLORS.tint,borderColor:COLORS.red},
 chipText:{fontSize:13,fontWeight:'700',color:COLORS.muted},chipActiveText:{color:COLORS.red},
 sortButton:{flexDirection:'row',gap:5,alignItems:'center',paddingHorizontal:10,paddingVertical:9,borderRadius:10,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line},
 sortText:{fontSize:12,fontWeight:'700',color:COLORS.text},
 refreshIcon:{width:38,height:38,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line},
 grid:{flexDirection:'row',flexWrap:'wrap',gap:10},
 productCard:{borderRadius:17,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line,overflow:'hidden',position:'relative'},
 productPhotoWrap:{backgroundColor:COLORS.media},productPhoto:{width:'100%',aspectRatio:1,backgroundColor:COLORS.media},
 noImage:{alignItems:'center',justifyContent:'center',gap:6,backgroundColor:COLORS.solid},
 heart:{position:'absolute',top:8,right:8,borderRadius:20,width:36,height:36,backgroundColor:'rgba(19,34,55,.88)',alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:COLORS.line},
 productText:{padding:11,gap:5},
 brandLabel:{fontSize:11,color:COLORS.muted,fontWeight:'600'},
 productName:{color:COLORS.text,fontSize:15,fontWeight:'700',lineHeight:19},
 price:{color:COLORS.red,fontSize:22,fontWeight:'900',letterSpacing:-.45},
 productMeta:{flexDirection:'row',gap:5,alignItems:'center'},
 stockDot:{height:7,width:7,borderRadius:4},availability:{fontSize:11,fontWeight:'700'},
 shippingText:{fontSize:11,color:COLORS.muted,fontWeight:'500',flexShrink:1},
 empty:{...crystalSurface,borderRadius:15,padding:28,backgroundColor:COLORS.card,alignItems:'center',gap:12,marginTop:12,borderWidth:1,borderColor:COLORS.line},
 back:{flexDirection:'row',alignItems:'center',gap:4,alignSelf:'flex-start',paddingVertical:5},
 detailPhotoWrap:{position:'relative',backgroundColor:COLORS.media,borderRadius:16,overflow:'hidden',marginHorizontal:-12},
 detailPhoto:{width:'100%',height:300,backgroundColor:COLORS.media},
 thumbnails:{gap:8,paddingVertical:4},thumbnail:{width:65,height:65,borderWidth:1,borderColor:COLORS.line,borderRadius:9,overflow:'hidden'},
 thumbImage:{width:'100%',height:'100%'},detailTitle:{color:COLORS.text,fontSize:29,lineHeight:34,fontWeight:'900',letterSpacing:-.7},
 detailPrice:{color:COLORS.red,fontSize:25,fontWeight:'900'},
 shippingPanel:{backgroundColor:'rgba(65,163,114,.16)',padding:12,borderRadius:11,flexDirection:'row',alignItems:'center',gap:8},
 label:{fontSize:14,color:COLORS.text,fontWeight:'700',marginTop:5},
 counter:{flexDirection:'row',alignItems:'center',gap:12,alignSelf:'flex-start'},
 counterButton:{height:38,width:38,backgroundColor:COLORS.card,borderRadius:9,borderWidth:1,borderColor:COLORS.line,justifyContent:'center',alignItems:'center'},
 counterText:{color:COLORS.text,minWidth:24,textAlign:'center',fontSize:17,fontWeight:'800'},
 notice:{color:COLORS.amber,backgroundColor:'rgba(160,109,50,.22)',padding:12,borderRadius:10,fontSize:13,lineHeight:19},
 warning:{color:COLORS.amber,fontSize:12},
 cartCard:{...crystalSurface,flexDirection:'row',gap:13,backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.line,borderRadius:15,padding:13},
 cartImage:{width:100,height:100,borderRadius:10,backgroundColor:COLORS.media},
 cartInfo:{flex:1,gap:6},removeButton:{flexDirection:'row',alignItems:'center',gap:5,alignSelf:'flex-start',paddingVertical:4},
 remove:{color:COLORS.red,fontWeight:'600',fontSize:13},
 summary:{...crystalSurface,borderColor:COLORS.line,borderWidth:1,borderRadius:16,backgroundColor:COLORS.card,padding:16,gap:10},
 input:{backgroundColor:COLORS.field,color:COLORS.text,borderColor:COLORS.line,borderWidth:1,borderRadius:10,padding:13,fontSize:16},
 accountSwitch:{color:COLORS.red,fontSize:14,fontWeight:'700',paddingVertical:8,textAlign:'center'},
 nav:{position:'absolute',bottom:8,zIndex:20,flexDirection:'row',backgroundColor:'rgba(220,230,245,.11)',borderWidth:1,borderColor:'rgba(255,255,255,.34)',borderRadius:29,width:'96%',maxWidth:1024,alignSelf:'center',padding:5,...(Platform.OS==='web'?{backdropFilter:'blur(6px) saturate(150%)',WebkitBackdropFilter:'blur(6px) saturate(150%)',boxShadow:'inset 0 1px 2px rgba(255,255,255,.35), inset 0 -1px 2px rgba(255,255,255,.18), 0 4px 16px rgba(0,0,0,.15)'}:{})},
 navDocked:{position:'relative',bottom:0,marginTop:7,flexShrink:0},
 navButton:{flex:1,alignItems:'center',gap:2,paddingVertical:5,borderRadius:23,minWidth:0},
 navButtonActive:{backgroundColor:COLORS.tint},
 navIcon:{width:47,height:36,borderRadius:18,alignItems:'center',justifyContent:'center',position:'relative'},
 navIconActive:{backgroundColor:'rgba(217,235,255,.07)'},
 navBadge:{position:'absolute',right:0,top:0,minWidth:16,height:16,borderRadius:8,backgroundColor:COLORS.action,alignItems:'center',justifyContent:'center',paddingHorizontal:3},
 navLabel:{color:COLORS.muted,fontSize:11,fontWeight:'700'}
});


