import * as tf from '@tensorflow/tfjs-core';
import * as mobilenet from '@tensorflow-models/mobilenet';
import {MODEL_URL,SIDE,normalize,pixelSignature} from './ranking.mjs';
export async function loadEmbeddingModel(modelUrl=MODEL_URL){
 // The specified Google graph matches the reference index. Inputs are RGB
 // floating values in [0,1]. Nothing is uploaded to a model service.
 return mobilenet.load({version:2,alpha:1.0,modelUrl,inputRange:[0,1]});
}
export async function featuresFromRGB(model,rgb){
 if(rgb.length!==SIDE*SIDE*3)throw Error('Invalid image pixels.');
 let out;
 try{
  out=tf.tidy(()=>model.infer(tf.tensor3d(rgb,[SIDE,SIDE,3],'int32'),true));
  const values=await out.data();
  const embedding=normalize(values);
  if(!embedding.length||!Array.from(embedding).some(v=>Math.abs(v)>0))throw Error('Unable to analyze this photo.');
  return {embedding,...pixelSignature(rgb)};
 }finally{out?.dispose();}
}
