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
const patternNames=/\b(?:classic monogram|monogram eclipse|multicolor monogram|monogram|damier azur|damier ebene|eclipse)\b/i;
const patternColorLine=/^\s*(?:\d{1,3}\s*CM\s*[|:]\s*)?([a-z][a-z\s-]{1,32}\s*[/+&]\s*(?:classic monogram|monogram eclipse|multicolor monogram|monogram|damier azur|damier ebene|eclipse))\s*(?:\d{1,3}\s*CM)?\s*$/i;
const titleColor=value=>value.toLowerCase().replace(/(^|[\s\-/])([a-z])/g,(_,prefix,letter)=>prefix+letter.toUpperCase()).replace(/\s*\/\s*/g,' / ');
const shadeWords=new Set([...aliases.flatMap(([term])=>words(term).split(' ')),'dark','light','deep','pale','blush','rose','baby','hot','bright','matte','metallic','medium','soft','dusty','rust','mauve','ivory','cream','logo','trim','classic','contrast','university','smoke','charcoal','taupe','natural','blackened','warm','cool']);
// Preserve the printed colorway rather than reducing distinct products to the
// same broad color family (e.g. White Logo vs White Trim, Chocolate vs Brown).
function exactPrintedColor(value){
 const label=normalizeColor(value).replace(/^[^a-z]+|[^a-z]+$/gi,'').replace(/\s*[/+&]\s*/g,' / ');
 const segments=label.split(/\s*\/\s*/);
 if(!segments.length||segments.length>4)return null;
 if(segments.some(segment=>{const terms=words(segment).split(' ').filter(Boolean);return !terms.length||terms.length>5||!colorTokens(segment).length||terms.some(term=>!shadeWords.has(term));}))return null;
 return titleColor(label);
}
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
 const exact=exactPrintedColor(label);
 // Existing inventory's exact spelling wins. Match ordinary color synonyms
 // only when no qualifier distinguishes the printed product colorway.
 const exactInventory=inventory.find(c=>words(c)===words(label)||exact&&words(c)===words(exact));
 const qualified=exact&&/\b(?:logo|trim|dark|light|deep|pale|blush|rose|chocolate|khaki|midnight|charcoal|taupe|off white)\b/.test(words(exact));
 return {name:exactInventory||(!qualified&&known)||exact||known||tokens.join(' / '),source:'label',confidence:'review',label};
}
export function labelSuggestion(text,inventory=[]){
 const lines=String(text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 let explicit=null,sku=null,standalone=null;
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
  // Many catalog cards have a compact colorway directly under the product
  // title with no COLOR heading. Accept only a strict standalone color phrase.
  // Requiring a separator avoids reading unrelated monochrome text as color.
  const patternLine=line.match(patternColorLine);
  if(!color&&!match&&patternLine&&colorTokens(patternLine[1]).length){
   const candidate=printedColor(patternLine[1],inventory);
   if(candidate&&patternNames.test(candidate.label))standalone=standalone||candidate;
  }else if(!color&&!match&&/[/+&]/.test(line)&&exactPrintedColor(line)){
   const candidate=printedColor(line,inventory);
   if(candidate)standalone=standalone||candidate;
  }
 }
 // A complete printed colorway wins over a shorter/ambiguous OCR reading.
 if(sku&&explicit&&patternNames.test(sku.label)&&!patternNames.test(explicit.label))return sku;
 // A strictly decoded standalone colorway may be more complete than a
 // garbled tiny boxed COLOR label at the bottom of a product photo.
 if(standalone&&(!explicit||!exactPrintedColor(explicit.label)&&!patternNames.test(explicit.label)||patternNames.test(standalone.label)&&!patternNames.test(explicit.label)||words(standalone.label).length>words(explicit.label).length&&colorTokens(standalone.label).every(c=>colorTokens(explicit.label).includes(c))))return standalone;
 return explicit||sku||standalone;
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
// Perceptual color helps detect light beige and pink against neutral marble:
 // their luminance is close to the background but their chroma is distinctly
 // different. Do not discard these pixels merely because they're pale.
const linear=v=>{v/=255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);};
function lab(r,g,b){
 r=linear(r);g=linear(g);b=linear(b);
 const f=x=>x>.008856?Math.cbrt(x):7.787*x+16/116;
 const x=f((.4124*r+.3576*g+.1805*b)/.95047),y=f(.2126*r+.7152*g+.0722*b),z=f((.0193*r+.1192*g+.9505*b)/1.08883);
 return [116*y-16,500*(x-y),200*(y-z)];
}
const chromaDistance=(a,b)=>Math.hypot(a[1]-b[1],a[2]-b[2]);
// Distinguish muted pink/beige/chocolate from saturated red/orange.
function productBucket(r,g,b){
 const [h,s,v]=hsv(r,g,b);
 const light=lab(r,g,b)[0];
 if(v<.23)return 'Black';
 if(s<.105)return light>87?'White':light>68?'Light Gray':light>45?'Gray':'Dark Gray';
 if((h<18||h>=335)&&s<.47){
  if(v<.43&&r-g>7&&Math.abs(g-b)<15)return 'Brown';
  if(v>.58&&r-g>10&&b>=g-10)return light>66?'Baby Pink':'Pink';
  if(v>.52&&r-g>10&&g-b>8)return 'Beige';
 }
 if(h>=12&&h<65&&s<.48){
  if(light>81)return 'Cream';
  if(light>48&&v>.53)return 'Beige';
  if(light>29&&h>20)return 'Dark Beige';
  return 'Brown';
 }
 if(h>=15&&h<45&&v<.62)return 'Brown';
 return bucket(r,g,b);
}
function colorFamily(name){
 if(['Brown','Dark Beige','Tan','Beige'].includes(name))return 'warm neutral';
 if(['Pink','Baby Pink'].includes(name))return 'pink';
 if(['Blue','Navy Blue','Baby Blue'].includes(name))return 'blue';
 if(['Purple','Lavender'].includes(name))return 'purple';
 if(['Black','Dark Gray'].includes(name))return 'dark neutral';
 if(['White','Cream','Off White','Light Gray'].includes(name))return 'light neutral';
 return name;
}
function groupShade(group){
 const rows=group.pixels;
 const p=[0,1,2].map(i=>median(rows.map(row=>row[i])));
 return productBucket(...p);
}
// Use centered connected regions, not a global histogram. The background
// model is sampled from the outer edge. Isolated labels, chrome reflections,
// stage lights and marble veining rarely form a central contiguous object.
export function pixelSuggestion(data,w,h,inventory=[]){
 if(!data||w<8||h<8||data.length!==w*h*4)return null;
 const edge=[];
 for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
  if(x<.08*w||x>.92*w||y<.055*h||y>.945*h){const p=rgbAt(data,w,x,y);if(p[3]>180)edge.push(lab(...p));}
 }
 const transparent=edge.length<Math.max(12,(w+h)*.12);
 const bg=transparent?[100,0,0]:[0,1,2].map(i=>median(edge.map(p=>p[i])));
 const mask=new Uint8Array(w*h),pixels=new Array(w*h);
 let all=0;
 for(let y=Math.round(.10*h);y<.86*h;y++)for(let x=Math.round(.13*w);x<.87*w;x++){
  const p=rgbAt(data,w,x,y);if(p[3]<130)continue;all++;
  const q=lab(...p),cd=chromaDistance(q,bg),ld=Math.abs(q[0]-bg[0]);
  // A chromatic difference can separate a light object even when brightness
  // exactly matches the background. Neutral foreground needs stronger edges.
  if(!transparent&&((cd<9&&ld<14)||Math.hypot(cd,ld)<12))continue;
  const index=y*w+x;mask[index]=1;pixels[index]={p,q,weight:(.68+.32*(1-Math.min(1,Math.abs(x-w/2)/(w/2))))*(1+Math.min(.75,cd/35))};
 }
 if(all<25)return null;
 const seen=new Uint8Array(w*h),components=[];
 for(let i=0;i<mask.length;i++)if(mask[i]&&!seen[i]){
  const queue=[i];seen[i]=1;let sx=0,sy=0;
  for(let j=0;j<queue.length;j++){
   const k=queue[j],x=k%w,y=(k/w)|0;sx+=x;sy+=y;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    if(!dx&&!dy||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
    const next=(y+dy)*w+x+dx;if(mask[next]&&!seen[next]){seen[next]=1;queue.push(next);}
   }
  }
  const cx=sx/queue.length/w,cy=sy/queue.length/h;
  if(queue.length>=Math.max(10,all*.009)&&cx>.20&&cx<.80&&cy>.115&&cy<.82)components.push(queue);
 }
 const groups=new Map();let fg=0,chosen=0;
 for(const component of components){
  if(component.length<Math.max(14,all*.018))continue;
  chosen+=component.length;
  for(const i of component){
   const {p,weight}=pixels[i],name=productBucket(...p),family=colorFamily(name);
   const group=groups.get(family)||{weight:0,pixels:[]};group.weight+=weight;group.pixels.push(p);groups.set(family,group);fg+=weight;
  }
 }
 if(chosen/all<.045||!fg)return null;
 const ranked=[...groups.entries()].sort((a,b)=>b[1].weight-a[1].weight);
 const top=ranked[0],second=ranked[1];if(!top)return null;
 const primary=top[1].weight/fg,secondary=(second?.[1].weight||0)/fg;
 if(primary<.38&&primary+secondary<.71)return null;
 const names=[groupShade(top[1])];
 // A substantial second color is useful, but don't add a tiny disconnected
 // white logo/marble reflection or a shadow as a second product color.
 if(second&&secondary>=.24&&primary+secondary>=.75){
  const accent=groupShade(second[1]);if(accent!==names[0])names.push(accent);
 }else if(primary<.52)return null;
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
// Tall centered boot photography often contains two vertical shafts. A
// matching pair of large body patches is reliable evidence of the product's
// material color even when a white toe or marble platform occupies the image.
export function bootPixelSuggestion(data,w,h,inventory=[]){
 if(!data||w<8||h<8||data.length!==w*h*4)return null;
 const left=regionMedian(data,w,h,.31,.24,.43,.50),right=regionMedian(data,w,h,.52,.18,.62,.45);
 const bg=regionMedian(data,w,h,.03,.22,.18,.43),bg2=regionMedian(data,w,h,.80,.22,.94,.43);
 const fallback=()=>pixelSuggestion(data,w,h,inventory);
 if(!left||!right||!bg||!bg2)return fallback();
 const l=lab(...left),r=lab(...right),b=lab(...bg),b2=lab(...bg2);
 const d=(a,z)=>Math.hypot(a[0]-z[0],a[1]-z[1],a[2]-z[2]);
 if(d(l,r)>25||Math.min(d(l,b),d(l,b2),d(r,b),d(r,b2))<10)return fallback();
 const body=left.map((v,i)=>(v+right[i])/2);
 const bodyName=productBucket(...body);
 const names=[bodyName];
 // A contrasting toe cap or sole is distinguished from the background only
 // when two separate inner product regions agree on that accent.
 const toe=regionMedian(data,w,h,.44,.75,.56,.83),toe2=regionMedian(data,w,h,.63,.66,.73,.74);
 if(toe&&toe2){
  const t=lab(...toe),t2=lab(...toe2);
  const trimShade=p=>{const [_,s,v]=hsv(...p);return v>.67&&s<.15?'White':productBucket(...p);};
  const accent=trimShade(toe),accent2=trimShade(toe2);
  const contrast=d(t,l),sameAccent=d(t,t2)<16;
  if(sameAccent&&contrast>((accent==='White'||accent==='Black')?12:18)&&colorFamily(accent)===colorFamily(accent2)&&colorFamily(accent)!==colorFamily(bodyName)&&
      ((accent==='Black'||accent==='Dark Gray'||accent==='White')||Math.min(d(t,b),d(t,b2))>=10))names.push(accent);
 }
 const name=inventoryMatch(names.join(' / '),inventory)||names.join(' / ');
 return {name,source:'visual',confidence:'review'};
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
