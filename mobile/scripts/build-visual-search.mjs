import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir,copyFile} from 'node:fs/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
const opts={bundle:true,platform:'browser',target:['safari15','chrome90'],minify:true,define:{'process.env.NODE_ENV':'"production"'}};
await build({...opts,entryPoints:[join(root,'visual-search/browser-engine.mjs')],format:'iife',globalName:'UltraVisualSearchV2',outfile:join(root,'dist/visual-search/engine-v2.js')});
await build({...opts,entryPoints:[join(root,'visual-search/semantic-worker.mjs')],format:'iife',outfile:join(root,'dist/visual-search/semantic-v2.js')});
console.log('Fast visual engine and separate optional semantic worker bundled.');

await build({...opts,entryPoints:[join(root,'visual-search/label-ocr.mjs')],format:'iife',outfile:join(root,'dist/visual-search/label-reader-v3.js')});
const ocr=join(root,'dist/visual-search/ocr-v3');await mkdir(ocr,{recursive:true});
for(const [from,to] of [['tesseract.js/dist/worker.min.js','worker.min.js'],['tesseract.js-core/tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm.js'],['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata.gz']])await copyFile(join(root,'node_modules',from),join(ocr,to));
console.log('Local label reader bundled; no external OCR requests.');
