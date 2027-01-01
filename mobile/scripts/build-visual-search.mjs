import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const opts={bundle:true,platform:'browser',target:['safari15','chrome90'],minify:true,define:{'process.env.NODE_ENV':'"production"'}};
await build({...opts,entryPoints:[join(root,'visual-search/browser-engine.mjs')],format:'iife',globalName:'UltraVisualSearchV2',outfile:join(root,'dist/visual-search/engine-v2.js')});
await build({...opts,entryPoints:[join(root,'visual-search/semantic-worker.mjs')],format:'iife',outfile:join(root,'dist/visual-search/semantic-v2.js')});
console.log('Fast visual engine and separate optional semantic worker bundled.');
