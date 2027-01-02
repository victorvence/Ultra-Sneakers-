import React,{useState} from 'react';
import {Linking,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {editorKind,sectionNames} from './catalog-sections.mjs';
import {sources,footwearRows,isFootwearKind,clothingRows,normalizedAlpha,formatRange,parseWaistSize,parseBeltLength,sockRows} from './size-guide-data.mjs';

const C={bg:'#14243b',panel:'#233650',line:'rgba(211,233,255,.28)',text:'#f5f7fc',muted:'#bac9dd',pink:'#ff9db4',strong:'#ff547c',tint:'rgba(236,91,137,.18)'};
const cellText=value=>value===null||value===undefined?'—':String(value);
const cellWidth=(col)=>col.width||60;
function GuideTable({columns,rows,active,caption}){
 const width=columns.reduce((sum,col)=>sum+cellWidth(col),0);
 if(Platform.OS==='web'){
  const headingStyle={textAlign:'center',padding:'10px 6px',fontSize:12,fontWeight:800,color:C.text,background:'#33445c',whiteSpace:'nowrap',borderBottom:'1px solid '+C.line};
  const bodyStyle={padding:'9px 6px',textAlign:'center',color:C.text,fontSize:13,borderBottom:'1px solid '+C.line,whiteSpace:'nowrap'};
  return <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{flexGrow:1}} style={g.tableClip}>{React.createElement('table',{style:{borderCollapse:'collapse',width:'100%',minWidth:width},'aria-label':caption},
   React.createElement('thead',null,React.createElement('tr',null,columns.map(c=>React.createElement('th',{key:c.key,scope:'col',style:{...headingStyle,minWidth:cellWidth(c)}},c.label)))),
   React.createElement('tbody',null,rows.map((row,i)=>React.createElement('tr',{key:row.key||i,style:{backgroundColor:row.active===active&&active!=null?C.tint:i%2?'rgba(255,255,255,.045)':'transparent'}},columns.map((c,j)=>React.createElement(j===0?'th':'td',{key:c.key,...(j===0?{scope:'row'}:{}),style:{...bodyStyle,fontWeight:j===0||row.active===active&&active!=null?800:500}},cellText(row[c.key]))))))
  )}</ScrollView>;
 }
 return <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator style={g.tableClip} contentContainerStyle={{flexGrow:1}}><View style={{minWidth:width,flexGrow:1}}>
  <View accessible accessibilityLabel={columns.map(c=>c.label).join(', ')} style={[g.tableRow,g.tableHead]}>{columns.map(c=><Text key={c.key} style={[g.tableCell,g.tableHeadCell,{minWidth:cellWidth(c)}]}>{c.label}</Text>)}</View>
  {rows.map((row,i)=><View key={row.key||i} accessible accessibilityLabel={columns.map(c=>c.label+' '+cellText(row[c.key])).join(', ')} style={[g.tableRow,i%2===1&&g.tableAlt,row.active===active&&active!=null&&g.tableActive]}>{columns.map((c,j)=><Text key={c.key} style={[g.tableCell,{minWidth:cellWidth(c)},j===0&&{fontWeight:'800'}]}>{cellText(row[c.key])}</Text>)}</View>)}
 </View></ScrollView>;
}
function Segment({list,value,onChange,label}){
 return <View accessibilityLabel={label} style={g.segmentRow}>{list.map(([key,title])=><Pressable key={key} accessibilityRole="button" accessibilityState={{selected:value===key}} onPress={()=>onChange(key)} style={[g.segment,value===key&&g.segmentActive]}><Text style={[g.segmentText,value===key&&{color:C.pink}]}>{title}</Text></Pressable>)}</View>;
}
function SourceLinks({links}){
 return <View style={g.sourceBox}><Text style={g.sourceHeading}>Reference sources</Text>{links.map(([label,url])=><Pressable key={url} accessibilityRole="link" onPress={()=>Linking.openURL(url).catch(()=>{})}><Text style={g.sourceLink}>{label} ↗</Text></Pressable>)}</View>;
}
const footColumns=[{key:'us',label:'US',width:48},{key:'br',label:'BR',width:48},{key:'uk',label:'UK',width:48},{key:'eu',label:'EU',width:48},{key:'jp',label:'CM / JP',width:72},{key:'footCm',label:'Foot cm',width:70},{key:'footIn',label:'Foot in',width:68}];
function FootGuide({chartGender,setChartGender,activeSize,gender}){
 const rows=footwearRows[chartGender].map(row=>({...row,key:String(row.us),active:String(row.us),footCm:row.footCm.toFixed(1),footIn:row.footIn.toFixed(2)}));
 const women=chartGender==='women';
 return <>
  <Segment label="Footwear size scale" list={[[ 'men','Men'],['women','Women']]} value={chartGender} onChange={setChartGender}/>
  <Text style={g.caption}>Adult Nike footwear reference · {women?'US women’s':'US men’s'} scale</Text>
  {gender==='unisex'&&<Text style={g.note}>For unisex products, confirm whether the listed US size uses the men's or women's scale.</Text>}
  <Text style={g.small}>Swipe the table sideways to see every measurement. CM / JP is the printed shoe label; Foot cm and Foot in are measured foot length.</Text>
  <GuideTable caption={women?'Women’s shoe size conversions':'Men’s shoe size conversions'} columns={footColumns} rows={rows} active={activeSize}/>
  <Text style={g.small}>A dash means no Brazilian equivalent was published in this reference. Measurements are approximate and may be rounded.</Text>
  <View style={g.tip}><Text style={g.tipTitle}>How to measure your feet</Text><Text style={g.copy}>Stand on a piece of paper. Measure from the back of the heel to the tip of your longest toe on both feet, then compare the longer measurement. Check the exact brand and model before ordering.</Text></View>
  <SourceLinks links={women?[[ 'Nike women’s international chart',sources.womenFoot],['Nike Brazil women’s chart',sources.womenBrazil]]:[[ 'Nike men’s international chart',sources.menFoot],['Nike Brazil men’s chart',sources.menBrazil]]}/>
 </>;
}
function ClothingGuide({chartGender,setChartGender,mode,setMode,unit,setUnit,activeSize,available,kind}){
 const women=chartGender==='women',bottoms=mode==='bottoms';
 const rows=clothingRows(chartGender,available);
 const conversion=rows.map(row=>({...row,key:row.size,active:row.size}));
 const bodyRows=rows.map(row=>({key:row.size,size:row.size,active:row.size,chest:formatRange(row.chest,unit),waist:formatRange(row.waist,unit),hip:formatRange(row.hip,unit)}));
 const cols=women?[{key:'size',label:'Alpha'},{key:'br',label:'BR'},{key:'us',label:'US',width:70},{key:'uk',label:'UK',width:70},{key:'eu',label:'EU',width:70}]:[{key:'size',label:'US'},{key:'br',label:'BR'},{key:'uk',label:'UK • alpha',width:90},{key:'eu',label:'EU • alpha',width:90}];
 const bodyCols=[{key:'size',label:'Size',width:62},...(!bottoms?[{key:'chest',label:women?'Bust':'Chest',width:90}]:[]),{key:'waist',label:'Waist',width:90},{key:'hip',label:'Hip',width:90}];
 const waistRows=[...new Set(available)].map(parseWaistSize).filter(Boolean).map(r=>({key:r.label,active:r.label,label:r.label,waist:r.waistIn+' in / '+r.waistCm+' cm',inseam:r.inseamIn==null?'—':r.inseamIn+' in / '+r.inseamCm+' cm'}));
 return <>
  <Segment label="Clothing size scale" list={[[ 'men','Men'],['women','Women']]} value={chartGender} onChange={setChartGender}/>
  <Segment label="Garment type" list={[[ 'tops','Tops'],['bottoms','Pants / bottoms']]} value={mode} onChange={setMode}/>
  <Text style={g.caption}>International clothing labels</Text>
  <Text style={g.small}>{women?'US, UK and EU columns show numerical labels from Nike’s women’s chart.':'Standard Nike men’s US, UK and EU letter labels are the same; tailored numeric sizing depends on the brand.'} BR is the Brazilian letter label.</Text>
  <GuideTable caption="International clothing sizes" columns={cols} rows={conversion} active={activeSize}/>
  <Text style={g.small}>2XL is also written XXL; 3XL may be written XXXL. A dash indicates no verified equivalent.</Text>
  <View style={g.inline}><Text style={[g.caption,{flex:1}]}>Body measurements</Text><Segment label="Measurement units" list={[[ 'cm','cm'],['in','in']]} value={unit} onChange={setUnit}/></View>
  <GuideTable caption={'Body measurements in '+unit} columns={bodyCols} rows={bodyRows} active={activeSize}/>
  <Text style={g.small}>Measurements are body ranges, not garment dimensions; compare with the exact brand and cut.</Text>
  {(bottoms||kind==='pants')&&<View style={g.tip}><Text style={g.tipTitle}>Waist and inseam sizes</Text><Text style={g.copy}>W32 means a nominal 32-inch waist (81.3 cm). W32/L30 adds a 30-inch inseam (76.2 cm). Measure around your waist and from the crotch seam to the hem. The actual garment may differ from its label.</Text>{waistRows.length>0&&<GuideTable caption="Product waist and inseam labels" columns={[{key:'label',label:'Label',width:96},{key:'waist',label:'Waist',width:120},{key:'inseam',label:'Inseam',width:120}]} rows={waistRows} active={activeSize}/>}</View>}
  <View style={g.tip}><Text style={g.tipTitle}>How to measure</Text><Text style={g.copy}>Keep a flexible tape level around the fullest chest or bust, natural waist and widest hips without pulling it tight. Use the product-specific chart if available.</Text></View>
  <SourceLinks links={women?[[bottoms?'Nike women’s bottoms':'Nike women’s tops',bottoms?sources.womenBottoms:sources.womenTops],['Nike Brazil apparel labels',sources.apparelBrazil]]:[[bottoms?'Nike men’s bottoms':'Nike men’s tops',bottoms?sources.menBottoms:sources.menTops],['Nike UK men’s chart',sources.menUK],['Nike EU men’s chart',sources.menEU],['Nike Brazil apparel labels',sources.apparelBrazil]]}/>
 </>;
}
function AccessoriesGuide({kind,available,activeSize}){
 if(kind==='socks')return <><Text style={g.caption}>Sock size reference</Text><Text style={g.copy}>Sock labels are not universal. Match your shoe size against the brand’s sock chart; this is a Nike Brazil reference.</Text><GuideTable caption="Nike sock size reference" columns={[{key:'br',label:'Sock BR'},{key:'brShoe',label:'Shoe BR',width:84},{key:'men',label:'US Men',width:84},{key:'women',label:'US Women',width:90}]} rows={sockRows}/><SourceLinks links={[[ 'Nike Brazil sock sizing',sources.apparelBrazil]]}/></>;
 if(kind==='caps')return <><Text style={g.caption}>Cap fit</Text><Text style={g.copy}>Wrap a soft tape around your head just above your eyebrows and ears. Record the circumference in inches or centimeters. Fitted caps use a brand-specific chart; adjustable and one-size caps use the adjustment range specified by the product.</Text></>;
 if(kind==='belts'){
  const rows=[...new Set(available)].map(parseBeltLength).filter(Boolean).map(row=>({...row,key:row.label,active:row.label}));
  return <><Text style={g.caption}>Belt length</Text><Text style={g.copy}>Belt labels may use inches or centimeters. Measure a well-fitting belt from the buckle’s prong to your normal fastening hole, and compare with the maker’s method. A conversion is not a guaranteed fit.</Text>{rows.length>0&&<GuideTable caption="Available belt length labels" columns={[{key:'label',label:'Label',width:116},{key:'cm',label:'cm',width:90},{key:'in',label:'in',width:90}]} rows={rows} active={activeSize}/>}</>;
 }
 return <><Text style={g.caption}>Bag and accessory dimensions</Text><Text style={g.copy}>One Size, Mini, Small, Medium and Large are model-specific labels, not universal measurements. Compare the listed width, height and depth before ordering; contact support if the dimensions are not listed.</Text></>;
}
export default function SizeGuide({product,gender,selectedSize,availableSizes=[]}){
 const kind=editorKind(product),footwear=isFootwearKind(kind),clothing=['clothing','pants'].includes(kind);
 const [open,setOpen]=useState(false),[chartGender,setChartGender]=useState('men'),[mode,setMode]=useState('tops'),[unit,setUnit]=useState('cm');
 const available=[...new Set(availableSizes.filter(Boolean))];
 const close=()=>setOpen(false);
 const show=()=>{setChartGender(gender==='women'||(!gender&&kind==='heels')?'women':'men');setMode(kind==='pants'?'bottoms':'tops');setUnit('cm');setOpen(true);};
 const activeSize=selectedSize&&(gender==='men'||gender==='women')&&gender===chartGender?(footwear&&Number.isFinite(Number(selectedSize))?String(Number(selectedSize)):clothing?normalizedAlpha(selectedSize):selectedSize):null;
 return <>
  <Pressable accessibilityRole="button" accessibilityLabel="Size Guide" onPress={show} style={g.trigger}><View style={g.triggerPill}><Text style={g.triggerIcon}>↔</Text><Text style={g.triggerText}>Size Guide</Text></View></Pressable>
  <Modal transparent visible={open} animationType="fade" onRequestClose={close}>
   <View style={g.overlay}>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss size guide" onPress={close} style={StyleSheet.absoluteFill}/>
    <View accessibilityViewIsModal style={g.modal}>
     <View style={g.header}><View style={{flex:1,minWidth:0}}><Text style={g.eyebrow}>ULTRA SNEAKERS · FIT REFERENCE</Text><Text accessibilityRole="header" style={g.title}>Size Guide</Text><Text style={g.subtitle} numberOfLines={2}>{product?.name||sectionNames[kind]}</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Close size guide" onPress={close} style={g.close}><Text style={g.closeText}>×</Text></Pressable></View>
     <ScrollView style={{flexShrink:1}} contentContainerStyle={g.content} showsVerticalScrollIndicator>
      <View style={g.notice}><Text style={g.noticeTitle}>Check the exact product fit</Text><Text style={g.copy}>{footwear||clothing?'This is a Nike-based reference, not an exact chart for every '+(product?.brand||'brand')+' model. Size systems and fit vary by brand, product and gender.':'Accessory sizes and fit vary by brand and model.'} It does not change the size selected in your cart.</Text></View>
      {selectedSize&&<Text style={g.selected}>Selected product label: {selectedSize}</Text>}
      {!!available.length&&<Text style={g.small}>Product size labels: {available.join(', ')}</Text>}
      {footwear?<FootGuide chartGender={chartGender} setChartGender={setChartGender} activeSize={activeSize} gender={gender}/>:clothing?<ClothingGuide chartGender={chartGender} setChartGender={setChartGender} mode={mode} setMode={setMode} unit={unit} setUnit={setUnit} activeSize={activeSize} available={available} kind={kind}/>:<AccessoriesGuide kind={kind} activeSize={selectedSize} available={available}/>}
     </ScrollView>
     <Pressable accessibilityRole="button" onPress={close} style={g.done}><Text style={g.doneText}>Done</Text></Pressable>
    </View>
   </View>
  </Modal>
 </>;
}
const g=StyleSheet.create({
 trigger:{alignItems:'center',justifyContent:'center',minHeight:44,flexShrink:0},
 triggerPill:{flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:7,paddingVertical:5,borderWidth:1,borderColor:'rgba(255,157,180,.26)',borderRadius:8,backgroundColor:'rgba(236,91,137,.10)'},
 triggerIcon:{color:C.pink,fontWeight:'800',fontSize:14,lineHeight:16},triggerText:{color:C.pink,fontSize:11,fontWeight:'700'},
 overlay:{flex:1,alignItems:'center',justifyContent:'center',padding:12,backgroundColor:'rgba(3,11,24,.75)'},
 modal:{width:'100%',maxWidth:600,maxHeight:'91%',backgroundColor:C.bg,borderWidth:1,borderColor:C.line,borderRadius:22,padding:14,gap:12,...Platform.select({web:{boxShadow:'0 20px 70px rgba(0,0,0,.55)'},default:{elevation:16}})},
 header:{flexDirection:'row',alignItems:'flex-start',gap:12,paddingBottom:10,borderBottomWidth:1,borderBottomColor:C.line},
 eyebrow:{fontSize:10,fontWeight:'800',letterSpacing:1.4,color:C.pink},title:{fontSize:26,fontWeight:'900',color:C.text,marginTop:3},subtitle:{fontSize:13,color:C.muted,marginTop:2},
 close:{width:44,height:44,borderRadius:14,backgroundColor:C.panel,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line},closeText:{fontSize:28,color:C.text,lineHeight:30},
 content:{gap:12,paddingBottom:14},notice:{backgroundColor:C.tint,borderColor:'rgba(255,157,180,.40)',borderWidth:1,borderRadius:12,padding:12,gap:5},
 noticeTitle:{fontSize:14,fontWeight:'900',color:C.pink},copy:{fontSize:13,lineHeight:19,color:C.text},small:{fontSize:12,lineHeight:18,color:C.muted},
 caption:{fontSize:15,fontWeight:'800',color:C.text},selected:{fontSize:13,fontWeight:'800',color:C.pink},note:{fontSize:12,lineHeight:18,color:C.pink},
 segmentRow:{flexDirection:'row',gap:8},segment:{flex:1,minWidth:52,paddingHorizontal:9,paddingVertical:10,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:C.panel,borderWidth:1,borderColor:C.line},segmentActive:{backgroundColor:C.tint,borderColor:C.strong},segmentText:{fontSize:13,fontWeight:'800',color:C.text},
 tableClip:{borderWidth:1,borderColor:C.line,borderRadius:12,overflow:'hidden'},tableRow:{flexDirection:'row',borderBottomWidth:1,borderBottomColor:C.line},tableHead:{backgroundColor:'#33445c'},tableAlt:{backgroundColor:'rgba(255,255,255,.045)'},tableActive:{backgroundColor:C.tint},tableCell:{fontSize:13,textAlign:'center',paddingVertical:9,paddingHorizontal:5,color:C.text,flexGrow:1},tableHeadCell:{fontWeight:'800',fontSize:12},
 inline:{flexDirection:'row',gap:10,alignItems:'center'},tip:{padding:12,backgroundColor:C.panel,borderRadius:12,gap:8,borderWidth:1,borderColor:C.line},tipTitle:{fontSize:14,fontWeight:'800',color:C.text},
 sourceBox:{gap:7,paddingTop:3},sourceHeading:{fontSize:12,fontWeight:'800',color:C.muted},sourceLink:{color:C.pink,fontSize:12,textDecorationLine:'underline',paddingVertical:5},
 done:{backgroundColor:'#c91f4c',borderRadius:12,alignItems:'center',justifyContent:'center',minHeight:44},doneText:{color:'#fff',fontWeight:'900',fontSize:15}
});
