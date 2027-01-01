// Color analysis fills editable photo names, never inventory quantities.
// Map keys remain the original gallery URLs.
export const normalizeColor=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,120):'';
const words=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]+/g,' ').trim();
const aliases=[
 ['camel','Tan'],['noir','Black'],['rose pale','Baby Pink'],['rose pâle','Baby Pink'],['olive khaki','Olive Green'],['khaki','Olive Green'],['midnight navy','Navy Blue'],['midnight','Navy Blue'],['bordeaux','Burgundy'],['graphite','Dark Gray'],['ecru','Cream'],['écru','Cream'],['off white','Off White'],['baby blue','Baby Blue'],['light blue','Baby Blue'],['powder blue','Baby Blue'],
 ['navy blue','Navy Blue'],['navy','Navy Blue'],['baby pink','Baby Pink'],['light pink','Baby Pink'],
 ['olive green','Olive Green'],['olive','Olive Green'],['mint green','Mint Green'],['mint','Mint Green'],
 ['neon green','Neon Green'],['neon yellow','Neon Yellow'],['dark grey','Dark Gray'],['dark gray','Dark Gray'],
 ['light grey','Light Gray'],['light gray','Light Gray'],['burgundy','Burgundy'],['maroon','Burgundy'],
 ['lavender','Lavender'],['turquoise','Turquoise'],['teal','Turquoise'],['aqua','Turquoise'],
 ['beige','Beige'],['sand','Beige'],['cream','Cream'],['ivory','Cream'],['sail','Cream'],
 ['black','Black'],['white','White'],['grey','Gray'],['gray','Gray'],['red','Red'],['blue','Blue'],
 ['green','Green'],['yellow','Yellow'],['orange','Orange'],['pink','Pink'],['purple','Purple'],
 ['brown','Brown'],['chocolate','Brown'],['gold','Gold'],['silver','Silver'],['coral','Coral'],['peach','Peach'],
 ['tan','Tan'],['multicolor','Multicolor'],['multi color','Multicolor']
];
const aliasByLength=[...aliases].sort((a,b)=>b[0].length-a[0].length);
export function colorTokens(value){
 let s=' '+words(value)+' ',found=[];
 // Replace matched words in source order so a multiword shade is not reduced to its base color.
 while(s.trim()){
  let best=null;
  for(const [term,name] of aliasByLength){const index=s.indexOf(' '+term+' ');if(index>=0&&(!best||index<best.index))best={index,term,name};}
  if(!best)break;
  if(!found.includes(best.name))found.push(best.name);
  s=' '+s.slice(best.index+best.term.length+1);
 }
 return found;
}
export function inventoryMatch(candidate,inventory=[]){
 const exact=inventory.find(c=>words(c)===words(candidate));
 if(exact)return exact;
 const key=colorTokens(candidate).sort().join('/');
 if(!key)return null;
 const matches=inventory.filter(c=>colorTokens(c).sort().join('/')===key);
 return matches.length===1?matches[0]:null;
}
// The product's printed color is more precise than a pixel estimate. In studio
// images COLOR may be a heading on a separate line, or the colorway may appear
// after the printed model/SKU code. Accept only a recognizable color.
const patternNames=/\b(?:classic monogram|monogram eclipse|monogram|damier ebene|eclipse)\b/i;
const titleColor=value=>value.toLowerCase().replace(/(^|[\s\-/])([a-z])/g,(_,prefix,letter)=>prefix+letter.toUpperCase()).replace(/\s*\/\s*/g,' / ');
function printedColor(value,inventory){
 let label=normalizeColor(String(value||'').split(/\b(?:STYLE|SKU|MODEL|ART[.]?|COLLECTION|CODE|BARCODE|SIGNATURE|ACCESSORIES)\b|[|]|\d{4,}/i)[0]);
 label=label.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi,'').replace(/\s+[iIlL]\s+(?=(?:CLASSIC\s+)?MONOGRAM|DAMIER|ECLIPSE)/i,' / ');
 const tokens=colorTokens(label);
 if(!tokens.length||tokens.length>4)return null;
 const known=inventoryMatch(label,inventory);
 // Preserve useful names such as Noir / Classic Monogram instead of reducing
 // the whole colorway to Black; the printed pattern is part of the variant.
 if(patternNames.test(label)){
  const m=label.match(patternNames);
  const prefix=label.slice(0,m.index).replace(/[\s/]+$/g,'').trim();
  if(colorTokens(prefix).length&&prefix.length<=40){
   const pattern=m[0].toLowerCase()==='eclipse'?'Monogram Eclipse':m[0];
   const colorway=titleColor(prefix+' / '+pattern);
   return {name:inventory.find(x=>words(x)===words(label)||words(x)===words(colorway))||colorway,source:'label',confidence:'review',label};
  }
 }
 return {name:known||tokens.join(' / '),source:'label',confidence:'review',label};
}
export function labelSuggestion(text,inventory=[]){
 const lines=String(text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 let explicit=null,sku=null;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const color=line.match(/\b(?:C?OLOR(?:WAY)?|C?OLOUR(?:WAY)?)\s*[:=\-]?\s*(.*)/i);
  if(color){
   const direct=printedColor(color[1],inventory);
   if(direct)explicit=explicit||direct;
   else for(const following of lines.slice(i+1,i+4)){
    if(/^(?:COLLECTION|SIGNATURE|STYLE|MODEL|SKU|BARCODE)\b/i.test(following))continue;
    const candidate=printedColor(following,inventory);
    if(candidate){explicit=explicit||candidate;break;}
   }
  }
  // Example: M76584 | CAMEL / MONOGRAM. Require a model code AND separator,
  // so a shoe name containing a color is not mistaken for a colorway.
  const match=line.match(/^\s*[A-Z]{1,4}[- ]?\d{3,}[A-Z0-9-]*(?:\s+\d{2,4})?\s*(?:[|:]|\s+[iIlL]\s+)\s*(.{2,90})$/i);
  if(match){const candidate=printedColor(match[1],inventory);if(candidate)sku=sku||candidate;}
 }
 // A complete printed colorway wins over a shorter/ambiguous OCR reading.
 if(sku&&explicit&&patternNames.test(sku.label)&&!patternNames.test(explicit.label))return sku;
 return explicit||sku;
}
function hsv(r,g,b){
 r/=255;g/=255;b/=255;const v=Math.max(r,g,b),d=v-Math.min(r,g,b);
 let h=0;if(d){h=(v===r?(g-b)/d+(g<b?6:0):v===g?(b-r)/d+2:(r-g)/d+4)*60;}
 return [h,v?d/v:0,v];
}
function bucket(r,g,b){
 const [h,s,v]=hsv(r,g,b);
 if(v<.20)return 'Black';
 if(s<.13||s<.20&&v<.35)return v>.88?'White':v>.66?'Light Gray':v>.38?'Gray':'Dark Gray';
 if(h<16||h>=348)return v<.49?'Burgundy':v>.77&&s<.39?'Pink':'Red';
 if(h<38)return v<.53?'Brown':s<.33&&v>.76?'Beige':v<.72&&s<.57?'Tan':'Orange';
 if(h<67)return s<.34&&v>.78?'Cream':v<.65?'Olive Green':'Yellow';
 if(h<95&&v<.64&&s<.59)return 'Olive Green';
 if(h<170)return v>.70&&s<.40?'Mint Green':'Green';
 if(h<195)return 'Turquoise';
 if(h<255)return v>.72&&s<.44?'Baby Blue':v<.46?'Navy Blue':'Blue';
 if(h<291)return v>.77&&s<.45?'Lavender':'Purple';
 return v>.67?'Pink':v<.44?'Burgundy':'Purple';
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]||0;
function rgbAt(data,w,x,y){const i=(y*w+x)*4;return [data[i],data[i+1],data[i+2],data[i+3]];}
// Weight the middle of the image, and only classify pixels unlike the outer
// background. If foreground cannot be separated or there are several competing
// colors, report uncertainty rather than assigning a color to the wrong item.
export function pixelSuggestion(data,w,h,inventory=[]){
 if(!data||w<8||h<8||data.length!==w*h*4)return null;
 const edge=[];
 for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
  if(x<.07*w||x>.93*w||y<.07*h||y>.93*h){const p=rgbAt(data,w,x,y);if(p[3]>180)edge.push(p);}
 }
 const bg=edge.length?[0,1,2].map(i=>median(edge.map(p=>p[i]))):[255,255,255];
 const totals=new Map(),bgLabels=new Map();let all=0,fg=0;
 for(const p of edge){const k=bucket(...p);bgLabels.set(k,(bgLabels.get(k)||0)+1);}
 for(let y=Math.round(.18*h);y<.82*h;y++)for(let x=Math.round(.12*w);x<.88*w;x++){
  const p=rgbAt(data,w,x,y);if(p[3]<100)continue;all++;
  const [_,sat,val]=hsv(...p),diff=distance(p,bg);
  if(diff<36||(!edge.length&&p[3]<180))continue;
  const color=bucket(...p);
  const edgeShare=(bgLabels.get(color)||0)/Math.max(edge.length,1);
  if(edgeShare>.37&&diff<80)continue;
  if(sat<.18&&val>.74&&diff<90)continue;
  const weight=(sat>.22?1.20:1)*(.7+.3*(1-Math.min(1,Math.abs(x-w/2)/(w/2))));
  totals.set(color,(totals.get(color)||0)+weight);fg+=weight;
 }
 if(all<25||fg/all<.14)return null;
 const ranked=[...totals].sort((a,b)=>b[1]-a[1]);const top=ranked[0],second=ranked[1];
 if(!top||top[1]/fg<.34)return null;
 const names=[top[0]],primary=top[1]/fg;
 if(second&&second[1]/fg>=.25&&primary+second[1]/fg>=.72)names.push(second[0]);
 else if(primary<.58)return null;
 const name=inventoryMatch(names.join(' / '),inventory)||names.join(' / ');
 return {name,source:'visual',confidence:'review'};
}
// Caps in centered product photography have a crown and a brim. Sampling
// these regions separately avoids calling the marble background a product
// color, or dropping a true white/pale-pink crown as background.
function regionMedian(data,w,h,x0,y0,x1,y1){
 const pixels=[];
 for(let y=Math.round(y0*h);y<Math.round(y1*h);y++)for(let x=Math.round(x0*w);x<Math.round(x1*w);x++){
  const p=rgbAt(data,w,x,y);if(p[3]>180)pixels.push(p);
 }
 return pixels.length?[0,1,2].map(i=>median(pixels.map(p=>p[i]))):null;
}
function capShade(p){
 const [r,g,b]=p,[h,s,v]=hsv(r,g,b);
 if(v>.67&&r-g>12&&r-b>10&&h<25)return 'Baby Pink';
 if(v>.75&&s<.18&&r-b>9)return 'Off White';
 if(v<.56&&b-r>13&&b-g>7)return 'Navy Blue';
 if(v<.67&&Math.abs(r-g)<22&&g-b>15&&h>=36&&h<=80)return 'Olive Green';
 if(h>=12&&h<=42&&r-b>18&&v>.50&&v<.79)return 'Tan';
 if(v<=.50&&h>=10&&h<=42&&r>=g&&g-b>=5)return 'Brown';
 return bucket(r,g,b);
}
export function capPixelSuggestion(data,w,h,inventory=[]){
 if(!data||w<8||h<8||data.length!==w*h*4)return null;
 const crown=regionMedian(data,w,h,.53,.29,.69,.49);
 const brim=regionMedian(data,w,h,.36,.59,.60,.71);
 const background=regionMedian(data,w,h,.02,.26,.15,.42);
 if(!crown||!brim||!background)return pixelSuggestion(data,w,h,inventory);
 if(distance(crown,background)<30&&distance(brim,background)<45)return pixelSuggestion(data,w,h,inventory);
 const colors=[...new Set([capShade(crown),capShade(brim)])];
 const candidate=colors.join(' / ');
 return {name:inventoryMatch(candidate,inventory)||candidate,source:'visual',confidence:'review'};
}
export function cleanPhotoMap(images,map){
 return Object.fromEntries([...new Set(images||[])].filter(url=>typeof url==='string'&&url.startsWith('https://')&&url.length<=2048&&normalizeColor(map?.[url])).map(url=>[url,normalizeColor(map[url])]));
}
export function pendingPhotoColors(map,inventory){
 return [...new Set(Object.values(map||{}))].filter(c=>!inventory.includes(c));
}
// New/previously unpublished products need real available inventory before
// activation. Already published products retain their status when adding a
// new unavailable photo color; the storefront blocks that photo's checkout.
export function planProductActivation(requested,wasPublished,existing,loaded,variants){
 if(!requested)return {active:false,waiting:false};
 if(wasPublished)return {active:true,waiting:false};
 const ready=existing&&loaded&&variants.some(v=>Number(v.stock)>0||v.allow_preorder===true&&Number(v.preorder_delivery_days)>0);
 return {active:!!ready,waiting:!ready};
}

// A printed label may refine an earlier visual estimate. A late visual
// estimate must never replace a better printed-label reading.
export function preferredPhotoGuess(previous,next){
 if(!normalizeColor(next?.name)||!['visual','label'].includes(next?.source))return previous||null;
 if(previous?.source==='label'&&next.source==='visual')return previous;
 return {...next,name:normalizeColor(next.name)};
}
// Save from the latest completed analysis rather than a potentially stale
// render snapshot. Explicit manual choices (including clearing a color) win.
export function mergeDetectedPhotoColors(images,map,detected,manual){
 const result=cleanPhotoMap(images,map);
 for(const url of images||[]){
  if(manual.has(url))continue;
  const guess=detected.get(url);
  if(normalizeColor(guess?.name))result[url]=normalizeColor(guess.name);
 }
 return cleanPhotoMap(images,result);
}
