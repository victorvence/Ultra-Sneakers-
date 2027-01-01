import { cp, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const index = join(dist, 'index.html');
let html = await readFile(index, 'utf8');
if (!/<\/head>/i.test(html)) throw new Error('Expected an HTML head in Expo Web export.');
await cp(join(root, 'web'), dist, {recursive: true});
if (!html.includes('id="ultra-pwa-meta"')) {
  html = html.replace(/<\/head>/i, `<meta id="ultra-pwa-meta" name="theme-color" content="#101e32" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="icon" type="image/png" href="/icons/icon-192.png?v=crystal" />
<link rel="apple-touch-icon" href="/icons/icon-180.png?v=crystal" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="default" />
<script src="/pwa-register.js" defer></script>
</head>`);
}
html = html.replace(/<meta\b[^>]*name=["']viewport["'][^>]*>/i, tag => tag.includes('viewport-fit=') ? tag : tag.replace(/content=(["'])(.*?)\1/i, (_, q, value) => 'content='+q+value+', viewport-fit=cover'+q));
html = html.replace(/<\/head>/i, '<style>html{background:#101e32;color-scheme:normal;}body{background:#101e32;margin:0;}@supports (-webkit-touch-callout:none){html,body{background-image:linear-gradient(145deg,#101e32,#0c1423 56%,#1a162b);background-attachment:fixed;}}</style></head>');
// Start the database connection while the immutable Expo script is downloading.
try {
  const api = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL);
  if (api.protocol === 'https:' && !api.username && !api.password) {
    html = html.replace(/<\/head>/i, '<link rel="preconnect" href="' + api.origin + '" crossorigin />\n</head>');
  }
} catch {}
html = html.replace(/<title>.*?<\/title>/is, '<title>ULTRA SNEAKERS</title>');
await writeFile(index, html);
console.log('Ultra Sneakers PWA manifest, icons and offline notice installed.');
