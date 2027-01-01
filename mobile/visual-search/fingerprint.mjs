import {editorKind} from '../catalog-sections.mjs';
export const N=32;
export const FAST_VERSION='photo-fingerprint-v2';
export function decodeRGB565(bytes){
 if(bytes.length!==N*N*2)throw Error('Invalid reference fingerprint');
 const result=new Float32Array(N*N*3);
 for(let i=0,j=0;i<bytes.length;i+=2,j+=3){const v=bytes[i]|bytes[i+1]<<8;result[j]=((v>>11)&31)/31;result[j+1]=((v>>5)&63)/63;result[j+2]=(v&31)/31;}
 return result;
}
export function fromRGBA(rgba){
 if(rgba.length!==N*N*4)throw Error('Invalid image fingerprint');
 const result=new Float32Array(N*N*3);
 for(let i=0,j=0;i<rgba.length;i+=4,j+=3){result[j]=rgba[i]/255;result[j+1]=rgba[i+1]/255;result[j+2]=rgba[i+2]/255;}
 return result;
}
const lum=(a,i)=>.299*a[i]+.587*a[i+1]+.114*a[i+2];
export function compareFingerprints(a,b){
 if(!a||!b||a.length!==N*N*3||b.length!==a.length)return 0;
 let diff=0,weight=0,center=0,centerCount=0,gradient=0,nGradient=0;
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const i=(y*N+x)*3,d=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
  const w=(x>=5&&x<27&&y>=6&&y<27)?1:.35;diff+=d*w;weight+=w;
  if(x>=5&&x<27&&y>=8&&y<24){center+=d;centerCount++;}
  if(x+1<N){gradient+=Math.abs((lum(a,i+3)-lum(a,i))-(lum(b,i+3)-lum(b,i)));nGradient++;}
  if(y+1<N){gradient+=Math.abs((lum(a,i+N*3)-lum(a,i))-(lum(b,i+N*3)-lum(b,i)));nGradient++;}
 }
 return Math.max(0,Math.min(1,.45*(1-diff/weight)+.35*(1-center/centerCount)+.20*(1-gradient/nGradient)));
}
export function familyKey(p){
 const brand=String(p.brand||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),name=String(p.model||p.name||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const jordan=name.match(/\b(?:air )?jordan\s*(\d{1,2})\b/);
 if(jordan)return 'air-jordan-'+jordan[1];
 if(/\bair force\s*1\b/.test(name))return 'air-force-1:'+brand;
 if(/\bdunk\b/.test(name))return 'dunk:'+brand;
 return editorKind(p)+':'+brand+':'+name;
}
export function quickRank(query,refs,products){
 const active=new Map(products.map(p=>[p.id,p])),best=new Map();
 for(const r of refs){const p=active.get(r.id);if(!p)continue;
  const score=compareFingerprints(query,r.rgb),prior=best.get(r.id);
  if(!prior||score>prior.score)best.set(r.id,{id:r.id,matchedUrl:r.url,score,kind:editorKind(p),family:familyKey(p)});
 }
 return [...best.values()].sort((a,b)=>b.score-a.score);
}
export function quickDecision(ranked,products){
 const top=ranked[0],other=ranked.find(r=>r.id!==top?.id);
 const categoryOptions=[...new Set(products.map(p=>editorKind(p)))];
 const groups={};for(const kind of categoryOptions){
  const rows=ranked.filter(r=>r.kind===kind);const high=rows[0]?.score||0;
  groups[kind]=rows.filter(r=>r.family===rows[0]?.family&&r.score>=.90&&r.score>=high-.025).slice(0,4);
 }
 if(!top)return {mode:'uncertain',category:null,results:[],groups,categoryOptions};
 const margin=top.score-(other?.score||0);
 if(top.score>=.96&&(margin>=.018||top.score>=.99)){
  // For near-identical source photos, show only the winning product or
  // duplicate images of the same model, never another unrelated family.
  const results=ranked.filter(r=>r.family===top.family&&r.kind===top.kind&&r.score>=Math.max(.96,top.score-.009)).map(r=>({...r,veryClose:true}));
  return {mode:'exact',category:top.kind,results,groups,categoryOptions};
 }
 if(top.score>=.94&&margin>=.023){
  const results=ranked.filter(r=>r.family===top.family&&r.kind===top.kind&&r.score>=top.score-.018);
  return {mode:'near',category:top.kind,results,groups,categoryOptions};
 }
 // No confident type/model: do not automatically present a mixed list.
 return {mode:'uncertain',category:null,results:[],groups,categoryOptions};
}
