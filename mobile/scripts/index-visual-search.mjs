// Reproducible pre-index of already-public catalogue reference photos.
// Pass the preprocessed reference list and downloaded official graph directory.
// Browser search will still analyze new/updated product photos on demand.
import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {loadEmbeddingModel,featuresFromRGB} from '../visual-search/model.mjs';
import {MODEL_ID,encodeVector,decodeVector,rankProducts} from '../visual-search/ranking.mjs';
const [listPath,modelDir,outPath]=process.argv.slice(2);
if(!listPath||!modelDir||!outPath)throw Error('Usage: node scripts/index-visual-search.mjs refs.json official-model-dir index.json');
const meta=JSON.parse(await readFile(join(modelDir,'model.json'),'utf8'));
const weightSpecs=meta.weightsManifest.flatMap(g=>g.weights);
const weights=Buffer.concat(await Promise.all(meta.weightsManifest.flatMap(g=>g.paths).map(p=>readFile(join(modelDir,p)))));
await tf.setBackend('cpu');await tf.ready();
const handler={load:async()=>({modelTopology:meta.modelTopology,weightSpecs,weightData:weights.buffer.slice(weights.byteOffset,weights.byteOffset+weights.byteLength),format:'graph-model',generatedBy:meta.generatedBy,convertedBy:meta.convertedBy})};
const model=await loadEmbeddingModel(handler);
const list=JSON.parse(await readFile(listPath,'utf8')),index=[],features=[];
let previous=[];try{const old=JSON.parse(await readFile(outPath,'utf8'));if(old.model===MODEL_ID)previous=old.refs||[];}catch{}
const cache=new Map(previous.map(r=>[r.id+':'+r.url,r]));
const base64=bytes=>Buffer.from(bytes).toString('base64');
for(const ref of list){
 try{
  const prior=cache.get(ref.id+':'+ref.url);
  if(prior){index.push(prior);features.push({id:ref.id,url:ref.url,name:ref.name,embedding:decodeVector(prior.e,x=>Buffer.from(x,'base64')),color:decodeVector(prior.c,x=>Buffer.from(x,'base64')),hash:prior.h});continue;}
  const f=await featuresFromRGB(model,new Uint8Array(await readFile(ref.rgb)));
  index.push({id:ref.id,url:ref.url,e:encodeVector(f.embedding,base64),c:encodeVector(f.color,base64),h:f.hash});
  features.push({...f,...ref});
  console.log('Indexed',index.length,'/',list.length,ref.name);
 }catch(e){console.error('Skipped public reference:',ref.name,e.message);}
}
if(!index.length)throw Error('No usable reference photos.');
const encoded={model:MODEL_ID,refs:index};
await writeFile(outPath,JSON.stringify(encoded));
const decoded=index.map(r=>({id:r.id,url:r.url,embedding:decodeVector(r.e,x=>Buffer.from(x,'base64')),color:decodeVector(r.c,x=>Buffer.from(x,'base64')),hash:r.h}));
const products=[...new Set(list.map(r=>r.id))].map(id=>({id}));
const exact=features.filter(q=>rankProducts(q,decoded,products)[0]?.id===q.id).length;
const heldOut=features.filter(q=>rankProducts(q,decoded.filter(r=>r.url!==q.url),products)[0]?.id===q.id).length;
console.log('Exact reference top-1:',exact,'/',features.length,'different reference same-product top-1:',heldOut,'/',features.length);
if(exact<features.length*.90)console.warn('Some identical or visually nearly identical photos may correspond to multiple listings.');
