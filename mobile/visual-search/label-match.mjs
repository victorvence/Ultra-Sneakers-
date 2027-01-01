import {editorKind} from '../catalog-sections.mjs';
import {familyKey} from './fingerprint.mjs';
const normal=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/([0-9])([a-z])/g,'$1 $2').replace(/([a-z])([0-9])/g,'$1 $2').replace(/[^a-z0-9]+/g,' ').trim();
const ignored=new Set(['air','retro','low','high','mid','original','sneaker','sneakers','shoe','shoes','nike','jordan','louis','vuitton','lv','the','x']);
const words=s=>normal(s).split(' ').filter(Boolean);
const contains=(text,phrase)=>!!phrase&&(' '+text+' ').includes(' '+phrase+' ');
// Use explicit model names read from a visible printed label, not color or background.
export function labelMatch(text,products,ranked=[]){
 const label=normal(text);if(!label)return null;
 const scores=[];
 for(const p of products){
  const name=normal(p.model||p.name);if(!name)continue;
  const aliases=[...new Set([name,normal(p.name)].filter(Boolean))];
  let score=0;
  for(const a of aliases){
   const tokens=words(a);if(!tokens.some(w=>!ignored.has(w))||tokens.length<2)continue;
   if(contains(label,a))score=Math.max(score,tokens.length*3+8+(a===name&&a!==normal(p.name)&&a!==normal(p.brand)?4:0));
   // Printed titles may reorder collaborator names. Require every meaningful token.
   else if(tokens.length>=4&&tokens.every(w=>contains(label,w)))score=Math.max(score,tokens.length*3+5);
  }
  if(score>0){
   const brand=normal(p.brand);if(brand&&contains(label,brand))score+=2;
   // Do not treat Air Force 1 x Louis Vuitton as a plain Air Force 1 when it is the longer matching name.
   scores.push({p,score});
  }
 }
 scores.sort((a,b)=>b.score-a.score);if(!scores.length)return null;
 const top=scores[0],group=scores.filter(r=>r.score===top.score&&familyKey(r.p)===familyKey(top.p));
 if(scores.some(r=>r.score>=top.score-1&&familyKey(r.p)!==familyKey(top.p)))return null;
 const results=group.map(({p})=>({...ranked.find(r=>r.id===p.id),id:p.id,matchedUrl:ranked.find(r=>r.id===p.id)?.matchedUrl||p.image_urls?.[0],kind:editorKind(p),family:familyKey(p),veryClose:false}));
 return {mode:'model',category:editorKind(top.p),results,refining:false};
}
