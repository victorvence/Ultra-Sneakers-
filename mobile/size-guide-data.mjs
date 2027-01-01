// Reference, not a brand-independent sizing specification.
// Footwear: Nike US/UK charts and Nike Brazil charts. CM/JP is a box label,
// not the measured foot length. BR values are only populated where a match
// is published by Nike Brazil. Measurements from different regional charts
// may be rounded differently; all displayed inches derive from displayed cm.
export const sources={
  menFoot:'https://www.nike.com/gb/size-fit/mens-footwear',
  womenFoot:'https://www.nike.com/size-fit/womens-footwear',
  menBrazil:'https://static.nike.com.br/web/prd/tabela-de-medidas/calcados-masculino.html',
  womenBrazil:'https://static.nike.com.br/web/prd/tabela-de-medidas/calcados-feminino.html',
  menTops:'https://www.nike.com/size-fit/mens_tops_alpha',
  menBottoms:'https://www.nike.com/size-fit/mens_bottoms_alpha',
  womenTops:'https://www.nike.com/size-fit/womens-tops-alpha',
  womenBottoms:'https://www.nike.com/size-fit/womens-bottoms-alpha',
  menUK:'https://www.nike.com/gb/size-fit/mens-tops-alpha',
  menEU:'https://www.nike.com/de/size-fit/herrenoberteile-buchstabengrosse',
  apparelBrazil:'https://static.nike.com.br/web/prd/tabela-de-medidas.html'
};
const round=(n,d=1)=>Number(n.toFixed(d));
export const inToCm=n=>round(Number(n)*2.54);
export const cmToIn=n=>round(Number(n)/2.54,2);
const menUK=[3,3.5,4,4.5,5,5.5,6,6,6.5,7,7.5,8,8.5,9,9.5,10,10.5,11,11.5,12,12.5,13,13.5,14,14.5,15];
const menEU=[35.5,36,36.5,37.5,38,38.5,39,40,40.5,41,42,42.5,43,44,44.5,45,45.5,46,47,47.5,48,48.5,49,49.5,50,50.5];
const menJP=[22.5,23,23.5,23.5,24,24,24.5,25,25.5,26,26.5,27,27.5,28,28.5,29,29.5,30,30.5,31,31.5,32,32.5,33,33.5,34];
const menIn=[8.5,8.6875,8.8125,9,9.1875,9.3125,9.5,9.6875,9.8125,10,10.1875,10.3125,10.5,10.6875,10.8125,11,11.1875,11.3125,11.5,11.6875,11.8125,12,12.1875,12.3125,12.5,12.6875];
const menBR=[34,34.5,35,35.5,36,37,37.5,38,39,39.5,40,40.5,41,42,42.5,43,43.5,44,45,46];
const menBRCm=[21.6,22,22.4,22.9,23.3,23.7,24.1,24.5,25,25.4,25.8,26.2,26.7,27.1,27.5,27.9,28.3,28.8,29.2,29.6];
const womenUK=[1.5,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10,10.5,11,11.5,12,12.5,13,13.5];
const womenEU=[33.5,34.5,35,35.5,36,36.5,37.5,38,38.5,39,40,40.5,41,42,42.5,43,44,44.5,45,45.5,46,47,47.5,48,48.5,49];
const womenJP=[21,21,21.5,22,22.5,23,23.5,24,24.5,25,25.5,26,26.5,27,27.5,28,28.5,29,29.5,30,30.5,31,31.5,32,32.5,33];
const womenIn=[8.1875,8.3125,8.5,8.6875,8.8125,9,9.1875,9.3125,9.5,9.6875,9.8125,10,10.1875,10.3125,10.5,10.6875,10.8125,11,11.1875,11.3125,11.5,11.6875,11.8125,12,12.1875,12.3125];
const womenBR=[33.5,34,35,35.5,36,37,37.5,38,39,39.5,40,41,41.5,42,43];
const womenBRCm=[22,22.4,22.9,23.3,23.7,24.1,24.5,25,25.4,25.8,26.2,26.7,27.1,27.5,27.9];
function footRows({uk,eu,jp,inches,br,brCm,brStart}){
  if(![eu,jp,inches].every(a=>a.length===uk.length)||br.length!==brCm.length)throw Error('Invalid size reference data');
  return uk.map((ukSize,i)=>{
    const cm=brCm[i-brStart]??inToCm(inches[i]);
    return {us:3.5+i/2,br:br[i-brStart]??null,uk:ukSize,eu:eu[i],jp:jp[i],footCm:cm,footIn:cmToIn(cm)};
  });
}
export const footwearRows={
  men:footRows({uk:menUK,eu:menEU,jp:menJP,inches:menIn,br:menBR,brCm:menBRCm,brStart:0}),
  women:footRows({uk:womenUK,eu:womenEU,jp:womenJP,inches:womenIn,br:womenBR,brCm:womenBRCm,brStart:3})
};
export function isFootwearKind(kind){return ['sneakers','slides','heels','boots'].includes(kind);}
const brAlpha={XS:'PP',S:'P',M:'M',L:'G',XL:'GG','2XL':'GGG','3XL':'GGGG'};
export function normalizedAlpha(value){const s=String(value||'').trim().toUpperCase();return /^X{2,6}L$/.test(s)?(s.length-1)+'XL':s;}
const menAlpha=['XXS','XS','S','M','L','XL','2XL','3XL','4XL'];
const womenAlpha=['XXS','XS','S','M','L','XL','2XL'];
const maleChest=[[28.1,31.5],[31.5,35],[35,37.5],[37.5,41],[41,44],[44,48.5],[48.5,53.5],[53.5,58],[58,63]];
const maleWaist=[[22.5,25.5],[25.5,29],[29,32],[32,35],[35,38],[38,43],[43,47.5],[47.5,52.5],[52.5,57]];
const maleHip=[[28.5,31.5],[31.5,35],[35,37.5],[37.5,41],[41,44],[44,47],[47,50.5],[50.5,53.5],[53.5,58.5]];
const femaleBust=[[27.5,29.5],[29.5,32.5],[32.5,35.5],[35.5,38],[38,41],[41,44.5],[44.5,48.5]];
const femaleWaist=[[21.25,23.5],[23.5,26],[26,29],[29,31.5],[31.5,34.5],[34.5,38.5],[38.5,42.5]];
const femaleHip=[[30.5,33],[33,35.5],[35.5,38.5],[38.5,41],[41,44],[44,47],[47,50]];
const femaleUS=['0','0–2','4–6','8–10','12–14','16–18','20–22'];
const femaleUK=['2','4–6','8–10','12–14','16–18','20–22','24–26'];
const femaleEU=['30','32–34','36–38','40–42','44–46','48–50','52–54'];
function apparelRows(gender,available=[]){
  const women=gender==='women';
  const alpha=women?womenAlpha:menAlpha;
  const base=alpha.map((size,i)=>({size,br:brAlpha[size]??null,us:women?femaleUS[i]:size,uk:women?femaleUK[i]:size,eu:women?femaleEU[i]:size,chest:(women?femaleBust:maleChest)[i],waist:(women?femaleWaist:maleWaist)[i],hip:(women?femaleHip:maleHip)[i]}));
  // A Brazil chart has a 3XL label, but the women's Nike US alpha chart has
  // no comparable 3XL numeric/body row. Preserve the label and leave other
  // fields blank instead of equating plus sizing 3X and 3XL.
  if(women)base.push({size:'3XL',br:'GGGG',us:null,uk:null,eu:null});
  for(const label of available.map(normalizedAlpha)){
    if(/^(XXS|XS|S|M|L|XL|[2-9]XL)$/.test(label)&&!base.some(row=>row.size===label))base.push({size:label,br:brAlpha[label]??null,us:null,uk:null,eu:null});
  }
  return base;
}
export const clothingRows=apparelRows;
export function formatRange(range,unit){
  if(!range)return '—';
  return range.map(n=>unit==='cm'?String(Math.round(n*2.54)):String(n)).join('–');
}
export function parseWaistSize(label){
  const match=String(label||'').trim().toUpperCase().match(/^W([0-9]{2})(?:\/L([0-9]{2}))?$/);
  if(!match)return null;
  return {label:String(label),waistIn:Number(match[1]),waistCm:inToCm(match[1]),inseamIn:match[2]?Number(match[2]):null,inseamCm:match[2]?inToCm(match[2]):null};
}
export function parseBeltLength(label){
  const match=String(label||'').trim().match(/^([0-9]{2,3}) (in|cm)$/i);
  if(!match)return null;
  const value=Number(match[1]),metric=match[2].toLowerCase()==='cm';
  return {label:String(label),cm:metric?value:inToCm(value),in:metric?cmToIn(value):value};
}
export const sockRows=[
 {br:'PP',brShoe:'30–33',men:'—',women:'—'},
 {br:'P',brShoe:'34–37',men:'—',women:'4–6'},
 {br:'M',brShoe:'38–41',men:'6–8',women:'6–10'},
 {br:'G',brShoe:'42–44',men:'8–12',women:'10–13'},
 {br:'GG',brShoe:'45–47',men:'12–15',women:'—'},
 {br:'XG',brShoe:'48–50',men:'15–18',women:'—'}
];
