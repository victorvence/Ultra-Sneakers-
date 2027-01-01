// Bundle the pinned OCR assets with the app. No external OCR API or CDN is used.
import {mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const target=join(root,'public/admin-photo-ocr');
await mkdir(target,{recursive:true});
for(const [from,to] of [
 ['tesseract.js/dist/worker.min.js','worker.min.js'],
 ['tesseract.js-core/tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm.js'],
 ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata.gz']
]) await copyFile(join(root,'node_modules',from),join(target,to));
