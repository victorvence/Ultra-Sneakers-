// Visual retrieval: ImageNet features + a modest colour/structure signal.
// Never claim a generated score certifies identity or authenticity.
export const MODEL_ID='mobilenet-v2-1.0-224-gcs-v1';
export const MODEL_URL='https://storage.googleapis.com/tfjs-models/savedmodel/mobilenet_v2_1.0_224/model.json';
export const SIDE=224;
export function referencesForProduct(product){
 const urls=[...new Set((product.image_urls||[]).filter(u=>typeof u==='string'&&u.startsWith('https://')))];
 if(!urls.length)return [];
 return [...new Set([0,Math.round((urls.length-1)/3),Math.round((urls.length-1)*2/3),urls.length-1])].map(i=>urls[i]);
}
export function normalize(values){
 let sum=0;for(const v of values)sum+=v*v;
 const norm=Math.sqrt(sum)||1;return Float32Array.from(values,v=>v/norm);
}
export function quantize(values){
 let max=0;for(const v of values)max=Math.max(max,Math.abs(v));
 return Int8Array.from(values,v=>Math.max(-127,Math.min(127,Math.round(127*v/(max||1)))));
}
export function encodeVector(values,toBase64){
 const q=quantize(values);return toBase64(new Uint8Array(q.buffer));
}
export function decodeVector(encoded,fromBase64){
 const bytes=fromBase64(encoded);return normalize(Int8Array.from(bytes,v=>v>127?v-256:v));
}
export function cosine(a,b){
 if(!a||!b||a.length!==b.length||!a.length)return 0;
 let v=0;for(let i=0;i<a.length;i++)v+=a[i]*b[i];
 return Math.max(0,Math.min(1,v));
}
// Sample broad colour distribution and local luminance changes.
// Softly downweight neutral very bright backdrops and padded regions.
export function pixelSignature(rgb){
 const hist=new Float32Array(64),grid=new Float32Array(64),counts=new Uint32Array(64);
 for(let y=0;y<SIDE;y+=2)for(let x=0;x<SIDE;x+=2){
  const i=(y*SIDE+x)*3,r=rgb[i],g=rgb[i+1],b=rgb[i+2],max=Math.max(r,g,b),min=Math.min(r,g,b);
  const w=max>220&&max-min<22?.18:1;
  hist[(r>>6)*16+(g>>6)*4+(b>>6)]+=w;
  const cell=Math.min(7,Math.floor(y/28))*8+Math.min(7,Math.floor(x/28));
  grid[cell]+=.299*r+.587*g+.114*b;counts[cell]++;
 }
 for(let i=0;i<grid.length;i++)grid[i]/=counts[i]||1;
 const mean=grid.reduce((s,v)=>s+v,0)/grid.length;
 const hash=Array.from(grid,v=>v>=mean?1:0).join('');
 return {color:normalize(hist),hash};
}
export function hashMatch(a,b){
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||!a.length)return 0;
 let n=0;for(let i=0;i<a.length;i++)if(a[i]===b[i])n++;return n/a.length;
}
export function compare(a,b){
 const semantic=cosine(a.embedding,b.embedding),color=cosine(a.color,b.color),shape=hashMatch(a.hash,b.hash);
 // For matching the same reference, reward agreement of all signals.
 const total=.84*semantic+.11*color+.05*shape;
 return {score:total,semantic,color,shape,veryClose:semantic>.94&&color>.92&&shape>.90};
}
export function rankProducts(query,references,products){
 const active=new Map(products.map(p=>[p.id,p]));
 const best=new Map();
 for(const ref of references){
  if(!active.has(ref.id))continue;
  const result=compare(query,ref);
  const prior=best.get(ref.id);
  if(!prior||result.score>prior.score)best.set(ref.id,{...result,id:ref.id,matchedUrl:ref.url});
 }
 return [...best.values()].sort((a,b)=>b.score-a.score).slice(0,8);
}
