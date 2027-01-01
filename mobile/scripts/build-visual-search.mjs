import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
await build({entryPoints:[join(root,'visual-search/browser-engine.mjs')],bundle:true,format:'iife',globalName:'UltraVisualSearch',platform:'browser',target:['safari15','chrome90'],minify:true,outfile:join(root,'dist/visual-search/engine-v1.js'),define:{'process.env.NODE_ENV':'"production"'}});
console.log('Visual search engine bundled separately; it is loaded only on request.');
