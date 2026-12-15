// CostCode Studio offline support.
// The app page is fetched fresh when online (so updates show up) and served from the saved copy when offline.
// Helper libraries (receipt reading, PDF reading) are saved the first time they are used.
const CACHE='costcode-studio-v10';
const CORE=['./','./index.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png',
 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js','https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>Promise.all(CORE.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request; if(r.method!=='GET')return;
 const u=new URL(r.url); if(!/^https?:$/.test(u.protocol))return;
 const sameOrigin=u.origin===self.location.origin;
 if(sameOrigin&&u.pathname.startsWith('/notes-files/'))return; // receipt photos: always live, never stored
 if(r.mode==='navigate'||(sameOrigin&&/\/(index\.html)?$/.test(u.pathname))){
  e.respondWith(fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(CACHE).then(c=>c.put('./index.html',cp))}return res})
   .catch(()=>caches.match('./index.html',{ignoreSearch:true})));return}
 e.respondWith(caches.match(r,{ignoreSearch:sameOrigin}).then(hit=>hit||fetch(r).then(res=>{
  if(res&&(res.ok||res.type==='opaque')){const cp=res.clone();caches.open(CACHE).then(c=>c.put(r,cp))}return res})));
});
