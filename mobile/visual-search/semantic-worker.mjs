import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import {loadEmbeddingModel,featuresFromRGB} from './model.mjs';
let modelPromise;
function model(){if(!modelPromise)modelPromise=(async()=>{await tf.setBackend('cpu');await tf.ready();return loadEmbeddingModel(new URL('/visual-search/model-v2/model.json',self.location.origin).href);})().catch(e=>{modelPromise=null;throw e;});return modelPromise;}
self.addEventListener('message',async e=>{
 const {id,rgb}=e.data||{};
 try{const m=await model(),f=await featuresFromRGB(m,new Uint8Array(rgb));self.postMessage({id,features:f},[f.embedding.buffer,f.color.buffer]);}
 catch{self.postMessage({id,error:'Visual model unavailable'});}
});
